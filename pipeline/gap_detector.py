"""Two-stage visual-gap detector:
- Stage A (also the `rules_only` evaluation baseline): configurable lexical deixis rules over ASR segments.
- Stage B (`rules_plus_llm`): LLM verifier with +-15 s transcript context and active slide OCR,
  strict JSON schema validation, single retry on malformed output, and fail-safe `"uncertain"` fallback.
"""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import re
from typing import Any, Protocol, Sequence

import yaml

from pipeline.config import GapDetectorConfig
from pipeline.schemas import (
    GapCandidate,
    ReferentType,
    SchemaValidationError,
    SlideOCR,
    TranscriptSegment,
    VerifiedGap,
    validate_verifier_json,
)

DEFAULT_PATTERNS_PATH = Path(__file__).resolve().parent / "configs" / "deixis_patterns.yaml"


class TextLLMCallable(Protocol):
    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        ...


@dataclass(frozen=True)
class CompiledDeixisPattern:
    name: str
    pattern: re.Pattern[str]
    tier: str
    default_referent: ReferentType


def load_deixis_patterns(
    patterns_file: str | Path | None = None,
    *,
    include_broad_override: bool | None = None,
) -> list[CompiledDeixisPattern]:
    path = Path(patterns_file) if patterns_file else DEFAULT_PATTERNS_PATH
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    include_broad = (
        include_broad_override
        if include_broad_override is not None
        else bool(raw.get("include_broad_deixis", True))
    )
    compiled: list[CompiledDeixisPattern] = []
    for entry in raw.get("patterns", []):
        tier = str(entry.get("tier", "explicit_visual"))
        if tier == "broad_deixis" and not include_broad:
            continue
        ref = str(entry.get("default_referent", "other"))
        if ref not in ("text", "equation", "chart", "diagram", "code", "other"):
            ref = "other"
        compiled.append(
            CompiledDeixisPattern(
                name=str(entry["name"]),
                pattern=re.compile(str(entry["regex"]), flags=re.IGNORECASE),
                tier=tier,
                default_referent=ref,  # type: ignore[arg-type]
            )
        )
    return compiled


def active_slide_ocr_at(slide_ocrs: Sequence[SlideOCR], t: float) -> SlideOCR | None:
    """Finds the active slide at time `t` (`slide.t <= t`, mirroring `activeSlideIndex` in web)."""
    best: SlideOCR | None = None
    for s in slide_ocrs:
        if s.t <= t and (best is None or s.t >= best.t):
            best = s
    if best is None and slide_ocrs:
        # If utterance occurs slightly before first sampled slide cut, fall back to slide 0 if close
        earliest = min(slide_ocrs, key=lambda item: item.t)
        if earliest.t - t <= 2.0:
            return earliest
    return best


def transcript_window_text(
    segments: Sequence[TranscriptSegment],
    center_t: float,
    half_window_s: float = 15.0,
) -> str:
    low = center_t - half_window_s
    high = center_t + half_window_s
    parts = [
        seg.text.strip()
        for seg in segments
        if seg.end >= low and seg.start <= high and seg.text.strip()
    ]
    return " ".join(parts)


def _pinpoint_match_timestamp(seg: TranscriptSegment, match_char_start: int) -> float:
    if not seg.words:
        return round(seg.start, 3)
    # Map character offset in seg.text onto word timestamps
    running = 0
    for idx, w in enumerate(seg.words):
        tok = w.word.strip()
        if not tok:
            continue
        end_char = running + len(tok)
        if match_char_start <= end_char or idx == len(seg.words) - 1:
            return round(float(w.start), 3)
        running = end_char + 1
    return round(seg.start, 3)


def detect_candidates_stage_a(
    segments: Sequence[TranscriptSegment],
    slide_ocrs: Sequence[SlideOCR],
    config: GapDetectorConfig | None = None,
    *,
    include_broad_override: bool | None = None,
) -> tuple[list[GapCandidate], dict[str, ReferentType]]:
    """Stage A lexical deixis detector. Returns `(candidates, default_referents_by_id)`."""
    cfg = config or GapDetectorConfig()
    patterns = load_deixis_patterns(
        cfg.patterns_file, include_broad_override=include_broad_override
    )

    candidates: list[GapCandidate] = []
    referents_by_id: dict[str, ReferentType] = {}
    last_t: float | None = None

    for seg in sorted(segments, key=lambda s: (s.start, s.end)):
        text = seg.text.strip()
        if not text:
            continue
        matched: list[tuple[int, CompiledDeixisPattern]] = []
        for pat in patterns:
            m = pat.pattern.search(text)
            if m is not None:
                matched.append((m.start(), pat))
        if not matched:
            continue

        # Prefer explicit_visual patterns for timestamp & referent inference
        explicit = [item for item in matched if item[1].tier == "explicit_visual"]
        chosen_char, primary_pat = min(explicit or matched, key=lambda item: item[0])
        event_t = _pinpoint_match_timestamp(seg, chosen_char)

        if last_t is not None and (event_t - last_t) < cfg.min_gap_spacing_s:
            continue

        slide = active_slide_ocr_at(slide_ocrs, event_t)
        cid = f"gap_{len(candidates) + 1:04d}"
        context = transcript_window_text(segments, event_t, half_window_s=cfg.context_window_s)
        candidates.append(
            GapCandidate(
                id=cid,
                t=event_t,
                utterance=text,
                matched_patterns=[pat.name for _, pat in matched],
                context_text=context,
                slide_index=slide.slide_index if slide is not None else None,
                slide_ocr_text=slide.text if slide is not None else "",
            )
        )
        referents_by_id[cid] = primary_pat.default_referent
        last_t = event_t

    return candidates, referents_by_id


VERIFIER_SYSTEM_PROMPT = (
    "You are an accessibility verification classifier for blind and low-vision university students. "
    "Decide whether the lecturer's utterance relies on unverbalized visual information on the slide "
    "(an equation, chart, diagram, code snippet, or unread slide text) that a blind listener misses. "
    "Identify a concrete visible detail the listener misses. An index, highlight or changed "
    "state can convey information even on the same slide. A calculation already spoken, "
    "a generic pointer or a future instruction alone does not establish a missing detail. "
    "OCR token order alone cannot establish which value belongs to a label. "
    "Respond ONLY with a single valid JSON object matching this exact schema: "
    '{"needs_visual": boolean, "referent_type": "text"|"equation"|"chart"|"diagram"|"code"|"other", '
    '"confidence": number between 0 and 1, "reason": string}. Do not wrap in markdown fences.'
)


def _extract_json_object(raw_text: str) -> Any:
    stripped = raw_text.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```(?:json)?\s*", "", stripped, flags=re.IGNORECASE)
        stripped = re.sub(r"\s*```$", "", stripped)
    start = stripped.find("{")
    end = stripped.rfind("}")
    if start != -1 and end != -1 and end >= start:
        stripped = stripped[start : end + 1]
    return json.loads(stripped)


def _build_verifier_user_prompt(candidate: GapCandidate) -> str:
    return (
        f"Timestamp: {candidate.t:.2f}s\n"
        f"Matched lexical cues: {', '.join(candidate.matched_patterns)}\n"
        f"Target utterance: {candidate.utterance}\n"
        f"Surrounding narration (may include later speech): {candidate.context_text}\n"
        f"Slide OCR text at timestamp: {candidate.slide_ocr_text or '[no OCR text detected]'}\n"
    )


def verify_candidate_stage_b(
    candidate: GapCandidate,
    llm: TextLLMCallable,
    default_referent: ReferentType = "other",
    min_confidence: float = 0.55,
) -> VerifiedGap:
    """Runs Stage B LLM verification with strict JSON validation, 1 retry, and uncertain fallback."""
    user_prompt = _build_verifier_user_prompt(candidate)
    last_error = ""

    for attempt in range(2):
        prompt = (
            user_prompt
            if attempt == 0
            else (
                user_prompt
                + f"\nYour previous output was invalid ({last_error}). "
                "Return ONLY valid JSON with keys needs_visual, referent_type, confidence, reason."
            )
        )
        try:
            raw = llm.generate_text(VERIFIER_SYSTEM_PROMPT, prompt)
            parsed = validate_verifier_json(_extract_json_object(raw))
            conf = float(parsed["confidence"])
            needs_vis = bool(parsed["needs_visual"])
            status = "verified" if conf >= min_confidence else "uncertain"
            return VerifiedGap(
                candidate=candidate,
                needs_visual=needs_vis,
                referent_type=parsed["referent_type"],
                confidence=round(conf, 4),
                reason=str(parsed["reason"]).strip() or "LLM verified.",
                status=status,  # type: ignore[arg-type]
            )
        except (json.JSONDecodeError, SchemaValidationError, TypeError, ValueError) as exc:
            last_error = str(exc)

    # Both attempts returned malformed output -> NEVER silently pass or silently drop; mark uncertain!
    return VerifiedGap(
        candidate=candidate,
        needs_visual=True,
        referent_type=default_referent,
        confidence=0.0,
        reason=f"Verifier output malformed after retry ({last_error}); retained as uncertain.",
        status="uncertain",
    )


def detect_visual_gaps(
    segments: Sequence[TranscriptSegment],
    slide_ocrs: Sequence[SlideOCR],
    config: GapDetectorConfig | None = None,
    *,
    llm: TextLLMCallable | None = None,
) -> list[VerifiedGap]:
    """Runs Stage A (`rules_only`) or Stage A + Stage B (`rules_plus_llm`)."""
    cfg = config or GapDetectorConfig()
    candidates, referents = detect_candidates_stage_a(segments, slide_ocrs, cfg)
    return verify_visual_candidates(candidates, referents, cfg, llm)


def verify_visual_candidates(
    candidates: Sequence[GapCandidate],
    referents: dict[str, ReferentType],
    cfg: GapDetectorConfig,
    llm: TextLLMCallable | None,
) -> list[VerifiedGap]:

    if cfg.mode == "rules_only":
        return [
            VerifiedGap(
                candidate=c,
                needs_visual=True,
                referent_type=referents.get(c.id, "other"),
                confidence=1.0,
                reason=f"Stage A lexical match ({', '.join(c.matched_patterns)}).",
                status="rules_only",
            )
            for c in candidates
        ]

    if llm is None:
        raise ValueError("gap_detector.mode='rules_plus_llm' requires an LLM provider instance.")

    verified: list[VerifiedGap] = []
    for c in candidates:
        vg = verify_candidate_stage_b(
            c,
            llm=llm,
            default_referent=referents.get(c.id, "other"),
            min_confidence=cfg.min_verifier_confidence,
        )
        if vg.needs_visual:
            verified.append(vg)
    return verified
