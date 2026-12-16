"""TEST FIXTURE suite for Steps 1 & 2: slide-OCR domain term extraction, switchable ASR biasing
(`hotwords` and fallback `initial_prompt`, default OFF, separate cache keys), and D/HoH caption
formatting (<= 2 lines, max_chars_per_line, and max_chars_per_second reading speed cap).
"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence
import wave

from pipeline.asr import CachedASRWrapper, FasterWhisperASR, build_bias_kwargs
from pipeline.cache import DiskCache
from pipeline.config import ASRConfig, PipelineConfig, VTTConfig
from pipeline.schemas import SlideOCR, TranscriptResult, TranscriptSegment, WordTimestamp
from pipeline.terms import TermBiasConfig, extract_slide_terms, find_terms_in_segment
from pipeline.vtt import format_caption_cues, wrap_caption_lines


def _write_wav(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * 1600)
    return path


def test_slide_term_extraction_filters_stoplist_and_ranks_domain_terms() -> None:
    slides = [
        SlideOCR(
            slide_index=0,
            t=0.0,
            text="Lecture 1 Introduction: OLS and Gauss-Markov Theorem in heteroscedasticity",
        ),
        SlideOCR(
            slide_index=1,
            t=30.0,
            text="Slide Summary: MSE = 1/n sum of residuals, beta_1 slope and eigenvalues",
        ),
    ]
    cfg = TermBiasConfig(enabled=True, max_terms=10, extra_stoplist=["slope"])
    terms = extract_slide_terms(slides, cfg)

    # Generic slide chrome ("Lecture", "Introduction", "Slide", "Summary") and extra_stoplist ("slope") excluded!
    lowered = {t.lower() for t in terms}
    for banned in ("lecture", "introduction", "slide", "summary", "slope", "1"):
        assert banned not in lowered

    # Technical acronyms, hyphenated/subscripted compounds, and long technical tokens extracted!
    for expected in ("OLS", "MSE", "Gauss-Markov", "beta_1", "heteroscedasticity", "eigenvalues"):
        assert expected in terms

    matched = find_terms_in_segment(
        "Under the Gauss-Markov assumptions, ols is unbiased.",
        terms,
    )
    assert "OLS" in matched and "Gauss-Markov" in matched


def test_asr_biasing_default_off_hotwords_forwarding_and_fallback(tmp_path: Path) -> None:
    # 1. Default config MUST have biasing disabled
    default_cfg = PipelineConfig()
    assert default_cfg.asr.biasing.enabled is False

    # 2. Verify signature detection for modern faster-whisper (`hotwords` + `initial_prompt`)
    def modern_transcribe(audio: str, *, hotwords: str | None = None, initial_prompt: str | None = None):
        return [], None

    kw_hot = build_bias_kwargs(modern_transcribe, ["OLS", "Gauss-Markov"], mechanism="hotwords")
    assert kw_hot == {"hotwords": "OLS, Gauss-Markov"}

    kw_both = build_bias_kwargs(modern_transcribe, ["OLS"], mechanism="both")
    assert kw_both["hotwords"] == "OLS"
    assert "OLS" in kw_both["initial_prompt"]

    # 3. Verify graceful fallback to `initial_prompt` if an older faster-whisper lacks `hotwords`
    def legacy_transcribe(audio: str, *, initial_prompt: str | None = None):
        return [], None

    kw_fallback = build_bias_kwargs(legacy_transcribe, ["heteroscedasticity"], mechanism="hotwords")
    assert "hotwords" not in kw_fallback
    assert "heteroscedasticity" in kw_fallback["initial_prompt"]

    # 4. Verify disk cache keys differ when bias_terms change
    wav = _write_wav(tmp_path / "clip.wav")
    asr_off = FasterWhisperASR(ASRConfig())
    asr_on = FasterWhisperASR(ASRConfig(biasing=TermBiasConfig(enabled=True)))
    key_unbiased = asr_off._cache_key(wav, asr_off._effective_bias_terms(["OLS"]))
    key_biased = asr_on._cache_key(wav, asr_on._effective_bias_terms(["OLS"]))
    assert key_unbiased != key_biased

    # Also verify CachedASRWrapper passes bias_terms and caches unbiased vs biased separately
    seen_bias: list[list[str] | None] = []

    class _BiasAwareFakeASR:
        def transcribe(
            self,
            audio_path: str | Path,
            duration_s: float | None = None,
            *,
            bias_terms: Sequence[str] | None = None,
        ) -> TranscriptResult:
            seen_bias.append(list(bias_terms) if bias_terms else None)
            word = "OLS" if (bias_terms and "OLS" in bias_terms) else "oh el ess"
            return TranscriptResult(
                language="en",
                duration_s=5.0,
                segments=[TranscriptSegment(0, 0.0, 2.0, f"TEST FIXTURE {word}")],
                silences=[],
                model_name="fake",
            )

    cache = DiskCache(tmp_path / "cache", enabled=True)
    wrapped = CachedASRWrapper(_BiasAwareFakeASR(), cache)
    res_unbiased = wrapped.transcribe(wav)
    res_biased = wrapped.transcribe(wav, bias_terms=["OLS"])
    assert "oh el ess" in res_unbiased.segments[0].text
    assert "OLS" in res_biased.segments[0].text
    assert seen_bias == [None, ["OLS"]]


def test_caption_two_line_cap_chars_per_line_and_reading_speed_cps() -> None:
    # Balanced 2-line wrap with max_chars_per_line=32
    lines = wrap_caption_lines(
        "Ordinary least squares minimizes the sum of squared residuals",
        max_chars_per_line=34,
        max_lines=2,
    )
    assert len(lines) == 2
    assert all(len(ln) <= 34 for ln in lines)

    # Long segment (130+ chars) must split into multiple cues, each <= 2 lines and <= 36 chars/line
    cfg = VTTConfig(
        max_lines_per_cue=2,
        max_chars_per_line=36,
        max_chars_per_second=17.0,
        min_cue_duration_s=1.0,
        max_cue_duration_s=7.0,
        max_cue_chars=72,
    )
    # Also include a very fast 0.4s utterance ("Heteroscedasticity test", 23 chars -> needs 23/17 = 1.353s)
    # followed by silence until t=5.0s -> end time MUST extend to ~1.353s without overlapping next cue at 5.0s!
    segs = [
        TranscriptSegment(id=0, start=0.0, end=0.4, text="Heteroscedasticity test"),
        TranscriptSegment(
            id=1,
            start=5.0,
            end=13.0,
            text=(
                "Under the Gauss-Markov assumptions the ordinary least squares estimator "
                "is the best linear unbiased estimator across all linear combinations."
            ),
        ),
    ]
    cues = format_caption_cues(segs, cfg)
    assert len(cues) >= 3
    for idx, cue in enumerate(cues):
        assert 1 <= len(cue.lines) <= 2, f"Cue {cue.id} exceeded 2 lines: {cue.lines}"
        assert all(len(ln) <= 36 for ln in cue.lines), f"Line > 36 chars in {cue.lines}"
        if idx + 1 < len(cues):
            assert cue.end <= cues[idx + 1].start

    # Cue 0 had 23 chars in 0.4s (57.5 CPS) with trailing silence until 5.0s -> extended to <= 17.0 CPS!
    assert cues[0].end >= 1.35
    assert cues[0].chars_per_second <= 17.05
