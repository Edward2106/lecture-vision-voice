"""Silence-budgeted description generator grounded in slide OCR (and optional VLM pass
restricted to `chart` and `diagram` referents when enabled).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
import re
from typing import Literal, Sequence

from pipeline.config import DescribeConfig, PlacementConfig
from pipeline.llm import LLMProvider, VLMProvider
from pipeline.schemas import (
    DescriptionSource,
    GeneratedDescription,
    ReferentType,
    SilenceInterval,
    SlideFrame,
    VerifiedGap,
)

DEFAULT_STYLE_PROMPT_PATH = Path(__file__).resolve().parent / "prompts" / "describe_style.md"

_ESSENTIAL_REFERENTS: set[ReferentType] = {"equation", "chart", "diagram", "code"}
_ESSENTIAL_PATTERNS = {
    "equation_or_formula_ref",
    "chart_or_graph_verb",
    "plugging_or_pointing",
    "code_ref",
}

_SPOKEN_SYMBOL_MAP = [
    ("≤", " less than or equal to "),
    ("≥", " greater than or equal to "),
    ("!=", " not equal to "),
    ("≠", " not equal to "),
    ("≈", " approximately equal to "),
    ("∑", " sum of "),
    ("Σ", " sum of "),
    ("β0", " beta zero "),
    ("β1", " beta one "),
    ("β_0", " beta zero "),
    ("β_1", " beta one "),
    ("beta_0", " beta zero "),
    ("beta_1", " beta one "),
    ("β", " beta "),
    ("ε", " epsilon "),
    ("ŷ", " y hat "),
    ("²", " squared "),
]


def load_style_rules(style_prompt_file: str | Path | None = None) -> str:
    path = Path(style_prompt_file) if style_prompt_file else DEFAULT_STYLE_PROMPT_PATH
    return path.read_text(encoding="utf-8").strip()


def assign_priority(gap: VerifiedGap) -> Literal[1, 2]:
    """Documented priority rule:
    - Priority 1 (Essential): mathematical equations, charts, diagrams, code blocks, or explicit
      formula/chart/plugging deixis patterns where missing the visual breaks comprehension.
    - Priority 2 (Extra detail): general slide titles, outlines, or plain text bullets.
    """
    if gap.referent_type in _ESSENTIAL_REFERENTS:
        return 1
    if any(p in _ESSENTIAL_PATTERNS for p in gap.candidate.matched_patterns):
        return 1
    return 2


def find_nearby_silence_s(
    t: float,
    silences: Sequence[SilenceInterval],
    *,
    lookback_s: float = 0.5,
    max_delay_s: float = 2.5,
    padding_s: float = 0.0,
) -> float:
    best = 0.0
    low = t - lookback_s
    high = t + max_delay_s
    for iv in silences:
        start = max(0.0, low, iv.start + padding_s)
        if start <= high:
            best = max(best, iv.end - padding_s - start)
    return round(best, 3)


def compute_word_budget(available_silence_s: float, config: DescribeConfig) -> int:
    min_silence_for_gap = config.min_words / max(0.5, config.words_per_second)
    if available_silence_s >= min_silence_for_gap:
        raw = int(math.floor(available_silence_s * config.words_per_second))
        return max(config.min_words, min(config.max_words, raw))
    return max(config.min_words, min(config.max_words, config.default_pause_budget_words))


def enforce_word_budget(text: str, max_words: int) -> str:
    cleaned = " ".join(text.strip().split())
    words = cleaned.split(" ") if cleaned else []
    if len(words) <= max_words:
        return cleaned
    truncated = " ".join(words[:max_words]).rstrip(",;:-")
    complete = list(re.finditer(r"[.!?](?=\s|$)", truncated))
    if complete:
        return truncated[:complete[-1].end()]
    if not truncated.endswith((".", "!", "?")):
        truncated += "."
    return truncated


def expand_basic_math_for_speech(text: str) -> str:
    out = text
    for src, dst in _SPOKEN_SYMBOL_MAP:
        out = out.replace(src, dst)
    return " ".join(out.split())


def _parse_vlm_response(raw: str) -> tuple[list[str], str]:
    stripped = raw.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```(?:json)?\s*", "", stripped, flags=re.IGNORECASE)
        stripped = re.sub(r"\s*```$", "", stripped)
    start = stripped.find("{")
    end = stripped.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            obj = json.loads(stripped[start : end + 1])
            facts = [str(x).strip() for x in obj.get("visual_facts", []) if str(x).strip()]
            draft = str(obj.get("draft_description", "")).strip()
            if facts or draft:
                return facts, draft
        except json.JSONDecodeError:
            pass
    return ([stripped] if stripped else []), stripped


def generate_descriptions(
    gaps: Sequence[VerifiedGap],
    slides: Sequence[SlideFrame],
    silences: Sequence[SilenceInterval],
    config: DescribeConfig | None = None,
    *,
    llm: LLMProvider | None = None,
    vlm: VLMProvider | None = None,
    placement: PlacementConfig | None = None,
) -> list[GeneratedDescription]:
    """Generates silence-budgeted descriptions for each confirmed visual gap."""
    cfg = config or DescribeConfig()
    timing = placement or PlacementConfig()
    style_rules = load_style_rules(cfg.style_prompt_file)
    slide_by_idx = {s.index: s for s in slides}

    results: list[GeneratedDescription] = []
    for gap in gaps:
        if not gap.needs_visual:
            continue

        avail_silence = find_nearby_silence_s(
            gap.candidate.t, silences, lookback_s=timing.lookback_s,
            max_delay_s=timing.max_delay_s, padding_s=max(0.0, timing.silence_padding_s),
        )
        budget = compute_word_budget(avail_silence, cfg)
        priority = assign_priority(gap)

        source: DescriptionSource = "ocr"
        vlm_facts: list[str] = []
        vlm_draft = ""

        slide_frame = (
            slide_by_idx.get(gap.candidate.slide_index)
            if gap.candidate.slide_index is not None
            else None
        )

        frame_path = gap.candidate.evidence_frame_path or (
            slide_frame.source_frame_path if slide_frame else None
        )
        if (
            vlm is not None
            and gap.referent_type in ("chart", "diagram")
            and frame_path and Path(frame_path).is_file()
        ):
            vlm_sys = (
                style_rules
                + "\nInspect the chart or diagram and respond ONLY with JSON: "
                '{"visual_facts": ["exact axis labels, numbers, and trend facts"], '
                '"draft_description": "concise present-tense description within max_words"}.'
            )
            vlm_user = (
                f"Referent type: {gap.referent_type}\n"
                f"Lecturer utterance: {gap.candidate.utterance}\n"
                f"Slide OCR: {gap.candidate.slide_ocr_text or '[none]'}\n"
                f"Max words: {budget}"
            )
            raw_vlm = vlm.describe_image(vlm_sys, vlm_user, frame_path)
            vlm_facts, vlm_draft = _parse_vlm_response(raw_vlm)
            source = "vlm"

        if source == "vlm" and vlm_draft:
            draft_text = vlm_draft
        elif llm is not None:
            sys_prompt = (
                style_rules
                + "\nOutput ONLY the spoken audio description sentence(s), with no quotes or preamble."
            )
            user_prompt = (
                f"Referent type: {gap.referent_type}\n"
                f"Lecturer utterance (do not repeat verbatim): {gap.candidate.utterance}\n"
                f"Transcript context: {gap.candidate.context_text}\n"
                f"Slide OCR: {gap.candidate.slide_ocr_text or '[no OCR text]'}\n"
                f"Max words: {budget}"
            )
            draft_text = llm.generate_text(sys_prompt, user_prompt)
        else:
            # Pure OCR deterministic fallback when no LLM is used (e.g. rules_only + OCR mode)
            ocr_spoken = expand_basic_math_for_speech(gap.candidate.slide_ocr_text)
            draft_text = (
                f"On slide: {ocr_spoken}."
                if ocr_spoken
                else "Visual content on slide without readable OCR text."
            )

        # Remove literal re-readings before they consume the spoken word budget.
        spoken = set(re.split(r"(?<=[.!?])\s+", " ".join(gap.candidate.utterance.split())))
        draft_text = " ".join(
            sentence for sentence in re.split(r"(?<=[.!?])\s+", " ".join(draft_text.split()))
            if sentence not in spoken
        )
        if not draft_text:
            continue
        final_text = enforce_word_budget(draft_text, budget)
        results.append(
            GeneratedDescription(
                gap_id=gap.candidate.id,
                t=gap.candidate.t,
                raw_text=final_text,
                referent_type=gap.referent_type,
                priority=priority,
                source=source,
                budget_words=budget,
                available_silence_s=avail_silence,
                vlm_facts=vlm_facts,
                clipped_mid_sentence=(
                    len(draft_text.split()) > budget
                    and not re.search(r"[.!?](?=\s|$)", " ".join(draft_text.split()[:budget]))
                ),
            )
        )

    return results
