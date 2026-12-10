"""Automatic speech recognition (faster-whisper behind a pluggable protocol) with disk caching
keyed by input audio SHA-256 and silence interval extraction from word/segment timestamps.
"""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path
from typing import Any, Protocol

from pipeline.cache import DiskCache, sha256_file, stable_json_hash
from pipeline.config import ASRConfig
from pipeline.schemas import SilenceInterval, TranscriptResult, TranscriptSegment, WordTimestamp


class ASRProvider(Protocol):
    def transcribe(self, audio_path: str | Path, duration_s: float | None = None) -> TranscriptResult:
        ...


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
    """Lazy-loaded `faster-whisper` ASR engine with SHA-256 disk caching."""

    def __init__(self, config: ASRConfig | None = None, cache: DiskCache | None = None) -> None:
        self.config = config or ASRConfig()
        self.cache = cache
        self._model: Any = None

    def _cache_key(self, audio_path: Path) -> str:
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

    def transcribe(self, audio_path: str | Path, duration_s: float | None = None) -> TranscriptResult:
        path = Path(audio_path)
        if not path.is_file():
            raise FileNotFoundError(f"ASR audio input not found: {path}")

        key = self._cache_key(path)
        if self.cache is not None:
            cached = self.cache.get("asr", key)
            if isinstance(cached, dict):
                return transcript_from_dict(cached)

        model = self._load_model()
        vad_params = {"min_silence_duration_ms": self.config.min_silence_duration_ms}
        raw_segments, info = model.transcribe(
            str(path),
            language=self.config.language or None,
            vad_filter=self.config.vad_filter,
            vad_parameters=vad_params if self.config.vad_filter else None,
            word_timestamps=self.config.word_timestamps,
            beam_size=5,
            temperature=0.0,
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
        result = TranscriptResult(
            language=detected_lang,
            duration_s=round(total_dur, 3),
            segments=segments,
            silences=silences,
            model_name=f"faster-whisper:{self.config.model_size}",
        )
        if self.cache is not None:
            self.cache.set("asr", key, transcript_to_dict(result))
        return result


class CachedASRWrapper:
    """Wraps any `ASRProvider` (including test fakes) with SHA-256 disk caching."""

    def __init__(self, inner: ASRProvider, cache: DiskCache, model_tag: str = "custom") -> None:
        self.inner = inner
        self.cache = cache
        self.model_tag = model_tag

    def transcribe(self, audio_path: str | Path, duration_s: float | None = None) -> TranscriptResult:
        path = Path(audio_path)
        key = stable_json_hash({"audio_sha256": sha256_file(path), "model_tag": self.model_tag})
        cached = self.cache.get("asr", key)
        if isinstance(cached, dict):
            return transcript_from_dict(cached)
        result = self.inner.transcribe(path, duration_s=duration_s)
        self.cache.set("asr", key, transcript_to_dict(result))
        return result
