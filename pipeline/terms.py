"""Domain term extraction from slide OCR (and reference transcripts) for ASR term biasing
and slide-linked transcript term highlighting.

Documented Extraction Rule (`extract_domain_terms`):
1. Tokenize input text into candidate words (ASCII/Unicode letters with optional internal
   hyphens, underscores, or digit suffixes such as `Gauss-Markov`, `beta_1`, `R2`, `L2`).
2. Reject tokens that:
   - Have length outside `[min_char_length, max_char_length]` (defaults: `3..40`).
   - Are purely numeric (`123`, `2026`).
   - Appear (case-insensitively) in `DEFAULT_TERM_STOPLIST` or `config.extra_stoplist`
     (function words + generic lecture slide chrome such as `slide`, `lecture`, `overview`,
     `introduction`, `summary`, `example`, `figure`, `table`).
3. Accept a candidate token as a domain term if it satisfies at least ONE technical criterion:
   - Acronym / initialism (`>= 2` uppercase characters, e.g. `OLS`, `MSE`, `ANOVA`, `SVD`).
   - Compound / symbol identifier (contains internal `-`, `_`, digits, or mid-word uppercase
     such as `Gauss-Markov`, `p-value`, `PyTorch`, `beta_0`, `R2`).
   - Capitalized proper/domain noun (excluding sentence-initial common English words).
   - Long technical word (`len(token) >= min_technical_length`, default `8`, e.g.
     `heteroscedasticity`, `eigenvalues`, `residuals`, `covariance`, `regression`).
   - Repeated domain word occurring at least `min_repeat_frequency` times (`>= 2`) with
     length `>= 5`.
4. Rank deterministically by `(technical_tier, frequency, -first_seen_order)` and cap at
   `max_terms` (default `40`) so ASR `hotwords` / `initial_prompt` stays concise.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Sequence

from pipeline.schemas import SlideOCR

DEFAULT_TERM_STOPLIST: frozenset[str] = frozenset(
    {
        # Common English function & conversational words
        "about",
        "above",
        "after",
        "again",
        "against",
        "all",
        "also",
        "always",
        "among",
        "and",
        "another",
        "any",
        "are",
        "around",
        "assumption",
        "assumptions",
        "because",
        "been",
        "before",
        "being",
        "below",
        "between",
        "both",
        "but",
        "calculate",
        "calculated",
        "can",
        "cannot",
        "compare",
        "compared",
        "consider",
        "considered",
        "could",
        "describe",
        "described",
        "determine",
        "different",
        "does",
        "doing",
        "down",
        "during",
        "each",
        "either",
        "estimate",
        "estimated",
        "estimates",
        "evaluate",
        "every",
        "first",
        "following",
        "for",
        "from",
        "further",
        "given",
        "going",
        "good",
        "great",
        "had",
        "has",
        "have",
        "having",
        "here",
        "how",
        "however",
        "important",
        "into",
        "its",
        "just",
        "know",
        "large",
        "last",
        "let",
        "lets",
        "like",
        "look",
        "looking",
        "make",
        "makes",
        "many",
        "may",
        "means",
        "might",
        "maximize",
        "maximized",
        "maximizes",
        "minimize",
        "minimized",
        "minimizes",
        "more",
        "most",
        "much",
        "must",
        "need",
        "needs",
        "next",
        "not",
        "notice",
        "now",
        "number",
        "numbers",
        "observe",
        "observed",
        "off",
        "often",
        "one",
        "only",
        "other",
        "others",
        "our",
        "out",
        "over",
        "part",
        "point",
        "points",
        "present",
        "presents",
        "question",
        "questions",
        "really",
        "remember",
        "represent",
        "represents",
        "right",
        "same",
        "see",
        "seeing",
        "should",
        "show",
        "shown",
        "shows",
        "since",
        "small",
        "some",
        "something",
        "still",
        "such",
        "take",
        "than",
        "thank",
        "thanks",
        "that",
        "the",
        "their",
        "them",
        "then",
        "there",
        "therefore",
        "these",
        "they",
        "thing",
        "things",
        "think",
        "this",
        "those",
        "three",
        "through",
        "time",
        "today",
        "together",
        "too",
        "two",
        "under",
        "until",
        "using",
        "very",
        "want",
        "was",
        "way",
        "well",
        "were",
        "what",
        "when",
        "where",
        "which",
        "while",
        "who",
        "why",
        "will",
        "with",
        "within",
        "without",
        "work",
        "would",
        "you",
        "your",
        # Generic slide / lecture chrome boilerplate
        "agenda",
        "appendix",
        "background",
        "bullet",
        "chapter",
        "conclusion",
        "conclusions",
        "content",
        "contents",
        "course",
        "definition",
        "definitions",
        "department",
        "discussion",
        "example",
        "examples",
        "exercise",
        "exercises",
        "figure",
        "figures",
        "goal",
        "goals",
        "homework",
        "image",
        "instructor",
        "intro",
        "introduction",
        "learning",
        "lecture",
        "lectures",
        "lesson",
        "module",
        "note",
        "notes",
        "objective",
        "objectives",
        "outline",
        "overview",
        "page",
        "practice",
        "problem",
        "problems",
        "professor",
        "reading",
        "recap",
        "reference",
        "references",
        "review",
        "schedule",
        "section",
        "semester",
        "slide",
        "slides",
        "solution",
        "solutions",
        "step",
        "steps",
        "student",
        "students",
        "summary",
        "syllabus",
        "table",
        "title",
        "topic",
        "topics",
        "unit",
        "university",
        "welcome",
        "week",
    }
)

_CANDIDATE_TOKEN_RE = re.compile(r"\b[A-Za-z\u00C0-\u024F\u1E00-\u1EFF][A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF_-]*\b")
_SENTENCE_SPLIT_RE = re.compile(r"[.!?\n\r:;]+")


@dataclass
class TermBiasConfig:
    enabled: bool = False
    mechanism: str = "hotwords"  # "hotwords" | "initial_prompt" | "both"
    max_terms: int = 40
    min_char_length: int = 3
    max_char_length: int = 40
    min_technical_length: int = 8
    min_frequency: int = 1
    min_repeat_frequency: int = 2
    extra_stoplist: list[str] = field(default_factory=list)


def _classify_technical_tier(token: str, is_sentence_initial: bool, freq: int, cfg: TermBiasConfig) -> int:
    """Returns technical tier > 0 if `token` qualifies as a domain term, else 0."""
    # Tier 4: Acronym / initialism (e.g. OLS, MSE, ANOVA, SVD)
    upper_count = sum(1 for c in token if c.isupper())
    if len(token) >= 2 and token.isupper():
        return 4
    # Tier 3: Compound / symbol / mixed-case identifier (Gauss-Markov, p-value, PyTorch, beta_1, R2)
    has_internal_punct_or_digit = any(c in token for c in ("-", "_")) or any(c.isdigit() for c in token)
    has_mid_upper = upper_count >= 1 and any(c.isupper() for c in token[1:])
    if has_internal_punct_or_digit or has_mid_upper:
        return 3
    # Tier 2: Non-sentence-initial capitalized proper / domain noun
    if token[0].isupper() and not is_sentence_initial and len(token) >= 4:
        return 2
    # Tier 2: Long technical lexicon word (e.g. heteroscedasticity, eigenvalues, covariance)
    if len(token) >= cfg.min_technical_length:
        return 2
    # Tier 1: Repeated domain word across slide(s)/utterances
    if freq >= cfg.min_repeat_frequency and len(token) >= 5:
        return 1
    return 0


def extract_domain_terms_from_texts(
    texts: Sequence[str],
    config: TermBiasConfig | None = None,
) -> list[str]:
    """Extracts ranked, deduplicated candidate domain terms from a sequence of texts."""
    cfg = config or TermBiasConfig()
    stoplist = set(DEFAULT_TERM_STOPLIST) | {w.strip().lower() for w in cfg.extra_stoplist if w.strip()}

    counts: dict[str, int] = {}
    surface_form: dict[str, str] = {}
    first_seen: dict[str, int] = {}
    saw_non_initial_cap: set[str] = set()

    order = 0
    for raw_text in texts:
        if not raw_text:
            continue
        for clause in _SENTENCE_SPLIT_RE.split(raw_text):
            tokens = _CANDIDATE_TOKEN_RE.findall(clause.strip())
            for idx, tok in enumerate(tokens):
                cleaned = tok.strip("-_")
                if len(cleaned) < cfg.min_char_length or len(cleaned) > cfg.max_char_length:
                    continue
                if cleaned.isdigit():
                    continue
                low = cleaned.lower()
                if low in stoplist:
                    continue

                counts[low] = counts.get(low, 0) + 1
                if low not in first_seen:
                    first_seen[low] = order
                    order += 1

                # Prefer informative casing (ALL-CAPS or capitalized) over lowercase surface form
                prev_surface = surface_form.get(low)
                if prev_surface is None or (
                    sum(1 for c in cleaned if c.isupper()) > sum(1 for c in prev_surface if c.isupper())
                ):
                    surface_form[low] = cleaned

                if idx > 0 and cleaned[0].isupper():
                    saw_non_initial_cap.add(low)

    scored: list[tuple[int, int, int, str]] = []
    for low, freq in counts.items():
        if freq < cfg.min_frequency:
            continue
        surf = surface_form[low]
        is_only_sentence_initial = surf[0].isupper() and (low not in saw_non_initial_cap) and not surf.isupper()
        tier = _classify_technical_tier(surf, is_only_sentence_initial, freq, cfg)
        if tier > 0:
            scored.append((tier, freq, -first_seen[low], surf))

    scored.sort(reverse=True)
    return [surf for _tier, _freq, _neg_ord, surf in scored[: max(0, cfg.max_terms)]]


def extract_slide_terms(
    slide_ocrs: Sequence[SlideOCR],
    config: TermBiasConfig | None = None,
) -> list[str]:
    """Extracts candidate domain terms across all detected `SlideOCR` items."""
    ordered = sorted(slide_ocrs, key=lambda s: (s.t, s.slide_index))
    return extract_domain_terms_from_texts([s.text for s in ordered], config=config)


def find_terms_in_segment(segment_text: str, candidate_terms: Sequence[str]) -> list[str]:
    """Finds which `candidate_terms` appear (case-insensitively, on word boundaries) in `segment_text`."""
    if not segment_text or not candidate_terms:
        return []
    matched: list[str] = []
    seen_low: set[str] = set()
    for term in candidate_terms:
        t_clean = term.strip()
        if not t_clean:
            continue
        low = t_clean.lower()
        if low in seen_low:
            continue
        pattern = re.compile(rf"(?<![A-Za-z0-9_]){re.escape(t_clean)}(?![A-Za-z0-9_])", re.IGNORECASE)
        if pattern.search(segment_text):
            matched.append(t_clean)
            seen_low.add(low)
    return matched
