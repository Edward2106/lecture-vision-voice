"""Automatic speech recognition (faster-whisper behind a pluggable protocol) with disk caching
keyed by input audio SHA-256 + biasing parameters, optional slide-OCR `hotwords`/`initial_prompt`
term biasing, and silence interval extraction from word/segment timestamps.
"""

from __future__ import annotations

from dataclasses import asdict
import inspect
import logging
from pathlib import Path
from typing import Any, Protocol, Sequence

from pipeline.cache import DiskCache, sha256_file, stable_json_hash
from pipeline.config import ASRConfig
from pipeline.schemas import SilenceInterval, TranscriptResult, TranscriptSegment, WordTimestamp

logger = logging.getLogger(__name__)


class ASRProvider(Protocol):
    def transcribe(
        self,
        audio_path: str | Path,
        duration_s: float | None = None,
        *,
        bias_terms: Sequence[str] | None = None,
    ) -> TranscriptResult:
        ...


def build_bias_kwargs(
    transcribe_fn: Any,
    bias_terms: Sequence[str] | None,
    mechanism: str = "hotwords",
) -> dict[str, Any]:
    """Builds `faster-whisper` `transcribe()` keyword arguments (`hotwords` and/or `initial_prompt`),
    verifying parameter support via `inspect.signature` and degrading cleanly if an older build lacks `hotwords`.
    """
    cleaned = [t.strip() for t in (bias_terms or []) if t and t.strip()]
    if not cleaned:
        return {}

    try:
        sig_params = set(inspect.signature(transcribe_fn).parameters.keys())
        accepts_var_kw = any(
            p.kind == inspect.Parameter.VAR_KEYWORD
            for p in inspect.signature(transcribe_fn).parameters.values()
        )
    except (TypeError, ValueError):
        sig_params = {"hotwords", "initial_prompt"}
        accepts_var_kw = False

    supports_hotwords = "hotwords" in sig_params or accepts_var_kw
    supports_initial_prompt = "initial_prompt" in sig_params or accepts_var_kw

    joined_hotwords = ", ".join(cleaned)
    glossary_prompt = f"Technical lecture terms: {', '.join(cleaned)}."

    kwargs: dict[str, Any] = {}
    if mechanism in ("hotwords", "both"):
        if supports_hotwords:
            kwargs["hotwords"] = joined_hotwords
        elif supports_initial_prompt:
            logger.info(
                "Installed transcribe() lacks 'hotwords'; falling back to 'initial_prompt' biasing."
            )
            kwargs["initial_prompt"] = glossary_prompt

    if mechanism in ("initial_prompt", "both") and supports_initial_prompt:
        kwargs["initial_prompt"] = glossary_prompt

    return kwargs


def invoke_asr_provider(
    provider: Any,
    audio_path: str | Path,
    duration_s: float | None = None,
    *,
    bias_terms: Sequence[str] | None = None,
) -> TranscriptResult:
    """Calls `provider.transcribe(...)`, passing `bias_terms` only when the provider accepts it
    (maintaining backward compatibility with simple 2-arg test fakes).
    """
    fn = provider.transcribe
    try:
        params = inspect.signature(fn).parameters
        accepts_bias = "bias_terms" in params or any(
            p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()
        )
    except (TypeError, ValueError):
        accepts_bias = False

    if accepts_bias:
        return fn(audio_path, duration_s=duration_s, bias_terms=bias_terms)
    return fn(audio_path, duration_s=duration_s)


def compute_silences(
    segments: list[TranscriptSegment],
    total_duration_s: float,
    min_silence_s: float = 0.6,
) -> list[SilenceInterval]:
    """Computes speech-free silence intervals from word-level (when present) or segment-level spans."""
    voiced_spans: list[tuple[float, float]] = []
    for seg in segments:
        if seg.words:
            for w in seg.words:
                if w.end > w.start:
                    voiced_spans.append((max(0.0, w.start), min(total_duration_s, w.end)))
        elif seg.end > seg.start and seg.text.strip():
            voiced_spans.append((max(0.0, seg.start), min(total_duration_s, seg.end)))

    if not voiced_spans:
        if total_duration_s >= min_silence_s:
            return [SilenceInterval(start=0.0, end=round(total_duration_s, 3))]
        return []

    voiced_spans.sort(key=lambda pair: (pair[0], pair[1]))
    merged: list[list[float]] = [[voiced_spans[0][0], voiced_spans[0][1]]]
    for start, end in voiced_spans[1:]:
        if start <= merged[-1][1] + 0.02:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])

    silences: list[SilenceInterval] = []
    cursor = 0.0
    for start, end in merged:
        if start - cursor >= min_silence_s:
            silences.append(SilenceInterval(start=round(cursor, 3), end=round(start, 3)))
        cursor = max(cursor, end)
    if total_duration_s - cursor >= min_silence_s:
        silences.append(SilenceInterval(start=round(cursor, 3), end=round(total_duration_s, 3)))
    return silences


def transcript_to_dict(result: TranscriptResult) -> dict[str, Any]:
    return asdict(result)


def transcript_from_dict(data: dict[str, Any]) -> TranscriptResult:
    segments = [
        TranscriptSegment(
            id=int(s["id"]),
            start=float(s["start"]),
            end=float(s["end"]),
            text=str(s["text"]),
            words=[
                WordTimestamp(
                    word=str(w["word"]),
                    start=float(w["start"]),
                    end=float(w["end"]),
                    probability=float(w.get("probability", 1.0)),
                )
                for w in s.get("words", [])
            ],
        )
        for s in data.get("segments", [])
    ]
    silences = [
        SilenceInterval(start=float(iv["start"]), end=float(iv["end"]))
        for iv in data.get("silences", [])
    ]
    return TranscriptResult(
        language=str(data["language"]),
        duration_s=float(data["duration_s"]),
        segments=segments,
        silences=silences,
        model_name=str(data.get("model_name", "faster-whisper:small")),
    )


class FasterWhisperASR:
    """Lazy-loaded `faster-whisper` ASR engine with SHA-256 disk caching and optional term biasing."""

    def __init__(self, config: ASRConfig | None = None, cache: DiskCache | None = None) -> None:
        self.config = config or ASRConfig()
        self.cache = cache
        self._model: Any = None

    def _effective_bias_terms(self, bias_terms: Sequence[str] | None) -> list[str]:
        if not self.config.biasing.enabled or not bias_terms:
            return []
        max_t = max(0, self.config.biasing.max_terms)
        return [t.strip() for t in bias_terms if t and t.strip()][:max_t]

    def _cache_key(self, audio_path: Path, effective_terms: list[str]) -> str:
        file_hash = sha256_file(audio_path)
        return stable_json_hash(
            {
                "audio_sha256": file_hash,
                "model_size": self.config.model_size,
                "language": self.config.language,
                "vad_filter": self.config.vad_filter,
                "min_silence_duration_ms": self.config.min_silence_duration_ms,
                "word_timestamps": self.config.word_timestamps,
                "min_gap_silence_s": self.config.min_gap_silence_s,
                "bias_mechanism": self.config.biasing.mechanism if effective_terms else "none",
                "bias_terms": effective_terms,
            }
        )

    def _load_model(self) -> Any:
        if self._model is not None:
            return self._model
        try:
            from faster_whisper import WhisperModel  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "faster-whisper is not installed. Install `faster-whisper` (see pipeline/requirements.txt) "
                "or inject a custom ASRProvider in tests."
            ) from exc

        device = self.config.device
        compute_type = self.config.compute_type
        if device == "auto":
            try:
                import torch  # type: ignore[import-not-found]

                device = "cuda" if torch.cuda.is_available() else "cpu"
            except ImportError:
                device = "cpu"
        if compute_type == "auto":
            compute_type = "float16" if device == "cuda" else "int8"

        self._model = WhisperModel(self.config.model_size, device=device, compute_type=compute_type)
        return self._model

    def transcribe(
        self,
        audio_path: str | Path,
        duration_s: float | None = None,
        *,
        bias_terms: Sequence[str] | None = None,
    ) -> TranscriptResult:
        path = Path(audio_path)
        if not path.is_file():
            raise FileNotFoundError(f"ASR audio input not found: {path}")

        effective_terms = self._effective_bias_terms(bias_terms)
        key = self._cache_key(path, effective_terms)
        if self.cache is not None:
            cached = self.cache.get("asr", key)
            if isinstance(cached, dict):
                return transcript_from_dict(cached)

        model = self._load_model()
        vad_params = {"min_silence_duration_ms": self.config.min_silence_duration_ms}
        bias_kwargs = build_bias_kwargs(
            model.transcribe,
            effective_terms,
            mechanism=self.config.biasing.mechanism,
        )
        raw_segments, info = model.transcribe(
            str(path),
            language=self.config.language or None,
            vad_filter=self.config.vad_filter,
            vad_parameters=vad_params if self.config.vad_filter else None,
            word_timestamps=self.config.word_timestamps,
            beam_size=5,
            temperature=0.0,
            **bias_kwargs,
        )

        segments: list[TranscriptSegment] = []
        max_end = 0.0
        for idx, seg in enumerate(raw_segments):
            words: list[WordTimestamp] = []
            for w in getattr(seg, "words", None) or []:
                words.append(
                    WordTimestamp(
                        word=str(w.word),
                        start=round(float(w.start), 3),
                        end=round(float(w.end), 3),
                        probability=round(float(getattr(w, "probability", 1.0)), 4),
                    )
                )
            start = round(float(seg.start), 3)
            end = round(float(seg.end), 3)
            max_end = max(max_end, end)
            text = str(seg.text).strip()
            if text:
                segments.append(
                    TranscriptSegment(id=idx, start=start, end=end, text=text, words=words)
                )

        total_dur = float(duration_s) if duration_s is not None else max(
            max_end, float(getattr(info, "duration", max_end))
        )
        detected_lang = str(getattr(info, "language", None) or self.config.language or "en")
        silences = compute_silences(segments, total_dur, min_silence_s=self.config.min_gap_silence_s)
        model_label = f"faster-whisper:{self.config.model_size}"
        if effective_terms:
            model_label += f"+{self.config.biasing.mechanism}({len(effective_terms)})"
        result = TranscriptResult(
            language=detected_lang,
            duration_s=round(total_dur, 3),
            segments=segments,
            silences=silences,
            model_name=model_label,
        )
        if self.cache is not None:
            self.cache.set("asr", key, transcript_to_dict(result))
        return result

    def unload(self) -> None:
        """Releases CTranslate2 Whisper weights from GPU/CPU RAM after transcription finishes."""
        self._model = None


class CachedASRWrapper:
    """Wraps any `ASRProvider` (including test fakes) with SHA-256 disk caching."""

    def __init__(self, inner: Any, cache: DiskCache, model_tag: str = "custom") -> None:
        self.inner = inner
        self.cache = cache
        self.model_tag = model_tag

    def transcribe(
        self,
        audio_path: str | Path,
        duration_s: float | None = None,
        *,
        bias_terms: Sequence[str] | None = None,
    ) -> TranscriptResult:
        path = Path(audio_path)
        cleaned_terms = [t.strip() for t in (bias_terms or []) if t and t.strip()]
        key = stable_json_hash(
            {
                "audio_sha256": sha256_file(path),
                "model_tag": self.model_tag,
                "bias_terms": cleaned_terms,
            }
        )
        cached = self.cache.get("asr", key)
        if isinstance(cached, dict):
            return transcript_from_dict(cached)
        result = invoke_asr_provider(
            self.inner, path, duration_s=duration_s, bias_terms=cleaned_terms or None
        )
        self.cache.set("asr", key, transcript_to_dict(result))
        return result

    def unload(self) -> None:
        unload_fn = getattr(self.inner, "unload", None)
        if callable(unload_fn):
            unload_fn()
