"""Grounding verifier (`pipeline/verify.py`).

Formula for `grounded_score` (in [0, 1]):
1. Extract checkable factual claims $C$ from the candidate description:
   - Numeric claims (digits/decimals/percentages AND spoken number words such as "zero".."twenty",
     normalized to canonical digit strings, e.g. "zero" -> "0", "42.5%" -> "42.5").
   - Named entities & technical symbols (multi-letter acronyms like `MSE`/`OLS`, Greek math symbol
     names `alpha`..`omega` matched against both ASCII names and Unicode `α`..`ω`, subscripted
     identifiers, and capitalized proper/domain nouns outside common sentence-initial words).
2. Build the evidence token set $E$ from the union of:
   - Active slide OCR text (`slide_ocr_text`)
   - Local transcript window (`context_text`, +-15 s)
   - Structured VLM visual facts (`vlm_facts`, if VLM ran)
3. If $|C| > 0$:
       grounded_score = |{c in C : c is supported in E}| / |C|
   If $|C| == 0$ (description makes no numeric or named-entity claims):
       grounded_score = |W_desc ∩ W_evidence| / max(1, |W_desc|)
   where $W$ is the set of lowercased non-stopword content tokens (`len >= 3`).
"""

from __future__ import annotations

import re
from dataclasses import replace
from typing import Sequence

from pipeline.config import GapDetectorConfig, VerifyConfig
from pipeline.schemas import ConfidenceLabel, GeneratedDescription, GroundingVerification, VerifiedGap

_SPOKEN_NUMBERS: dict[str, str] = {
    "zero": "0",
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
    "eleven": "11",
    "twelve": "12",
    "thirteen": "13",
    "fourteen": "14",
    "fifteen": "15",
    "sixteen": "16",
    "seventeen": "17",
    "eighteen": "18",
    "nineteen": "19",
    "twenty": "20",
}

_GREEK_TO_NAME: dict[str, str] = {
    "α": "alpha",
    "β": "beta",
    "γ": "gamma",
    "δ": "delta",
    "Δ": "delta",
    "ε": "epsilon",
    "θ": "theta",
    "λ": "lambda",
    "μ": "mu",
    "π": "pi",
    "ρ": "rho",
    "σ": "sigma",
    "Σ": "sigma",
    "∑": "sum",
    "τ": "tau",
    "φ": "phi",
    "ω": "omega",
    "Ω": "omega",
}
_GREEK_NAMES = set(_GREEK_TO_NAME.values())

_SENTENCE_START_IGNORE = {
    "A",
    "An",
    "And",
    "At",
    "Axis",
    "Bar",
    "Chart",
    "Code",
    "Column",
    "Curve",
    "Dashed",
    "Data",
    "Diagram",
    "Equation",
    "Figure",
    "Formula",
    "From",
    "Graph",
    "Horizontal",
    "In",
    "Left",
    "Line",
    "Minimize",
    "On",
    "Plot",
    "Point",
    "Points",
    "Red",
    "Right",
    "Row",
    "Scatter",
    "Shows",
    "Slide",
    "Slope",
    "Subtitle",
    "Sum",
    "Table",
    "Text",
    "The",
    "Title",
    "Titled",
    "Top",
    "Vertical",
    "Visual",
    "With",
}

_STOPWORDS = {
    "the",
    "and",
    "for",
    "with",
    "from",
    "that",
    "this",
    "these",
    "those",
    "into",
    "onto",
    "over",
    "under",
    "between",
    "through",
    "slide",
    "titled",
    "shows",
    "shown",
    "equals",
    "plus",
    "minus",
    "times",
    "divided",
    "squared",
    "sub",
    "hat",
    "axis",
    "horizontal",
    "vertical",
    "lower",
    "upper",
    "left",
    "right",
}

_NUMBER_RE = re.compile(r"(?<![A-Za-z])[-+]?\d+(?:\.\d+)?%?")
_WORD_RE = re.compile(r"[A-Za-z][A-Za-z0-9_]*")


def _normalize_evidence_text(raw: str) -> str:
    out = raw
    for sym, name in _GREEK_TO_NAME.items():
        # Separate adjacent digits like `β0` -> ` beta 0 `
        out = out.replace(sym, f" {name} ")
    # Separate variable_digit subscripts like `beta_0` -> `beta 0`
    out = re.sub(r"([A-Za-z])_?(\d+)", r"\1 \2", out)
    return out


def _extract_numeric_claims(text: str) -> list[str]:
    norm = _normalize_evidence_text(text)
    nums: list[str] = []
    for m in _NUMBER_RE.finditer(norm):
        token = m.group(0).lstrip("+").rstrip("%")
        if token not in nums:
            nums.append(token)
    for w in re.findall(r"[A-Za-z]+", norm.lower()):
        if w in _SPOKEN_NUMBERS:
            digit = _SPOKEN_NUMBERS[w]
            if digit not in nums:
                nums.append(digit)
    return nums


def _extract_entity_claims(text: str) -> list[str]:
    entities: list[str] = []
    # Split into sentences to distinguish sentence-initial capitalization from mid-sentence proper nouns
    sentences = [s.strip() for s in re.split(r"[.!?]+", text) if s.strip()]
    for sent in sentences:
        tokens = _WORD_RE.findall(sent)
        for idx, tok in enumerate(tokens):
            low = tok.lower()
            # Greek symbol words are always checkable domain claims
            if low in _GREEK_NAMES:
                if low not in entities:
                    entities.append(low)
                continue
            # All-caps acronyms >= 2 chars (e.g., MSE, OLS, ANOVA, CPU)
            if len(tok) >= 2 and tok.isupper():
                if low not in entities:
                    entities.append(low)
                continue
            # Capitalized proper / domain terms
            if tok[0].isupper() and len(tok) >= 3:
                if idx == 0 and tok in _SENTENCE_START_IGNORE:
                    continue
                if tok in _SENTENCE_START_IGNORE:
                    continue
                if low not in _STOPWORDS and low not in entities:
                    entities.append(low)
    return entities


def extract_claims(text: str) -> list[str]:
    """Returns ordered list of unique checkable claims (`num:<val>` and `ent:<name>`)."""
    claims = [f"num:{n}" for n in _extract_numeric_claims(text)]
    claims.extend(f"ent:{e}" for e in _extract_entity_claims(text))
    return claims


def _build_evidence_lookup(
    slide_ocr_text: str,
    context_text: str,
    vlm_facts: Sequence[str],
) -> tuple[set[str], set[str]]:
    combined = " \n ".join([slide_ocr_text, context_text, *vlm_facts])
    norm = _normalize_evidence_text(combined)
    ev_nums = set(_extract_numeric_claims(norm))
    ev_words = {w.lower() for w in re.findall(r"[A-Za-z0-9]+", norm)}
    return ev_nums, ev_words


def _is_claim_supported(claim: str, ev_nums: set[str], ev_words: set[str]) -> bool:
    kind, val = claim.split(":", 1)
    if kind == "num":
        return val in ev_nums or val in ev_words
    return val.lower() in ev_words


def _content_overlap_score(text: str, ev_words: set[str]) -> float:
    if not ev_words:
        return 0.0
    words = [
        w.lower()
        for w in re.findall(r"[A-Za-z]{3,}", _normalize_evidence_text(text))
        if w.lower() not in _STOPWORDS
    ]
    if not words:
        return 0.0
    supported = sum(1 for w in words if w in ev_words)
    return round(supported / len(words), 4)


def _strip_unsupported_clauses(text: str, unsupported: set[str]) -> str:
    clauses = [c.strip() for c in re.split(r"(?<=[.!?;])\s+", text.strip()) if c.strip()]
    if len(clauses) <= 1:
        # Single sentence: try comma-clause filtering if possible
        subclauses = [c.strip() for c in text.split(",") if c.strip()]
        if len(subclauses) <= 1:
            return ""
        kept_sub = [
            sc for sc in subclauses if not (set(extract_claims(sc)) & unsupported)
        ]
        joined = ", ".join(kept_sub).strip()
        if joined and not joined.endswith((".", "!", "?")):
            joined += "."
        return joined

    kept = [cl for cl in clauses if not (set(extract_claims(cl)) & unsupported)]
    return " ".join(kept).strip()


def verify_description(
    desc: GeneratedDescription,
    gap: VerifiedGap,
    config: VerifyConfig | None = None,
) -> GroundingVerification:
    """Verifies every numeric and named-entity claim against slide OCR, transcript, and VLM facts."""
    cfg = config or VerifyConfig()
    has_visual_evidence = bool(gap.candidate.slide_ocr_text.strip() or desc.vlm_facts)
    ev_nums, ev_words = _build_evidence_lookup(
        gap.candidate.slide_ocr_text,
        gap.candidate.context_text,
        desc.vlm_facts,
    )

    claims = extract_claims(desc.raw_text)
    supported = [c for c in claims if _is_claim_supported(c, ev_nums, ev_words)]
    unsupported = [c for c in claims if c not in supported]
    visual_nums, _ = _build_evidence_lookup(gap.candidate.slide_ocr_text, "", desc.vlm_facts)
    speech_only_number = any(c.startswith("num:") and c[4:] not in visual_nums for c in supported)

    if claims:
        grounded_score = round(len(supported) / len(claims), 4)
    else:
        grounded_score = _content_overlap_score(desc.raw_text, ev_words)

    final_text = desc.raw_text
    dropped = False

    if unsupported:
        if cfg.on_unsupported == "drop":
            dropped = True
        elif cfg.on_unsupported == "strip_and_mark_uncertain":
            stripped = _strip_unsupported_clauses(desc.raw_text, set(unsupported))
            if len(stripped.split()) >= 3:
                final_text = stripped

    if not has_visual_evidence and cfg.on_unsupported == "drop":
        dropped = True

    confidence_label: ConfidenceLabel = (
        "uncertain"
        if (
            gap.status == "uncertain"
            or desc.clipped_mid_sentence
            or speech_only_number
            or bool(unsupported)
            or not has_visual_evidence
            or grounded_score < cfg.high_confidence_min_grounded
        )
        else "high"
    )

    return GroundingVerification(
        gap_id=desc.gap_id,
        text=final_text,
        checked_claims=claims,
        supported_claims=supported,
        unsupported_claims=unsupported,
        grounded_score=max(0.0, min(1.0, grounded_score)),
        confidence_label=confidence_label,
        dropped=dropped,
    )


def verify_all_descriptions(
    descriptions: Sequence[GeneratedDescription],
    gaps: Sequence[VerifiedGap],
    config: VerifyConfig | None = None,
    *,
    context_window_s: float | None = None,
) -> list[GroundingVerification]:
    gap_by_id = {g.candidate.id: g for g in gaps}
    window = GapDetectorConfig().context_window_s if context_window_s is None else context_window_s
    # A previous spoken sentence can be redundant while the next sentence adds a new fact.
    previous_gap: VerifiedGap | None = None
    previous_sentences: set[str] = set()
    by_id: dict[str, GroundingVerification] = {}
    for d in sorted(descriptions, key=lambda item: item.t):
        gap = gap_by_id[d.gap_id]
        checked = verify_description(d, gap, config=config)
        sentences = re.split(r"(?<=[.!?])\s+", checked.text.strip())
        if (not checked.dropped and previous_gap and gap.candidate.slide_index is not None
                and previous_gap.candidate.slide_index == gap.candidate.slide_index
                and d.t - previous_gap.candidate.t <= window
                and previous_gap.candidate.utterance
                and previous_gap.candidate.utterance in gap.candidate.context_text):
            kept = [s for s in sentences if s not in previous_sentences]
            if not kept:
                checked = replace(checked, dropped=True)
            elif len(kept) != len(sentences):
                checked = verify_description(replace(d, raw_text=" ".join(kept)), gap, config=config)
        if not checked.dropped:
            previous_gap = gap
            previous_sentences = set(re.split(r"(?<=[.!?])\s+", checked.text.strip()))
        by_id[d.gap_id] = checked
    return [by_id[d.gap_id] for d in descriptions]
