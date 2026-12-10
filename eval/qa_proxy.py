"""Multiple-choice QA comprehension proxy (`eval/qa_proxy.py`).

IMPORTANT SCIENTIFIC DISCLAIMER:
This module evaluates whether an LLM at temperature=0 can answer human-authored multiple-choice
questions from (a) transcript only, (b) transcript + LectureSight gap descriptions, and
(c) transcript + control slide-change descriptions. Scoring uses EXACT INTEGER MATCH on
`answer_index` (no LLM judge). This is an automated information-presence proxy and NOT a user
study or measurement of learning outcomes for blind or low-vision students.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
import json
import re
from typing import Any, Sequence

from eval.gold_validator import GoldQAItem
from eval.metrics import WilsonInterval, wilson_interval
from pipeline.llm import LLMProvider

QA_PROXY_DISCLAIMER = (
    "Automated multiple-choice QA accuracy (exact index match at temperature=0, no LLM judge) "
    "is an offline information-presence proxy and NOT a user study with blind or low-vision learners."
)

QA_SYSTEM_PROMPT = (
    "You are evaluating information completeness in an accessible lecture representation. "
    "Answer the multiple-choice question strictly using ONLY the provided lecture material. "
    "Do not use outside knowledge; if the material does not contain the answer, make your best "
    "choice strictly from the provided options. Respond ONLY with valid JSON of the form: "
    '{"answer_index": <integer 0-based index>}.'
)

_LETTER_TO_IDX = {"A": 0, "B": 1, "C": 2, "D": 3, "E": 4, "F": 5}


@dataclass(frozen=True)
class QAItemEvaluation:
    clip_id: str
    question_index: int
    question: str
    requires: str
    gold_answer_index: int
    condition: str
    predicted_index: int | None
    correct: bool
    raw_response: str


@dataclass(frozen=True)
class QAConditionSummary:
    condition: str
    n_correct: int
    n_questions: int
    accuracy: float | None
    wilson_95: WilsonInterval

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def format_interleaved_material(
    cues: Sequence[tuple[float, float, str]],
    descriptions: Sequence[dict[str, Any]] | None = None,
) -> str:
    events: list[tuple[float, int, str]] = []
    for start, _end, text in cues:
        events.append((float(start), 0, f"[{start:06.1f}s Speech] {text}"))
    for d in descriptions or []:
        t = float(d.get("t", 0.0))
        txt = str(d.get("text", "")).strip()
        if txt:
            events.append((t, 1, f"[{t:06.1f}s Audio Description] {txt}"))
    events.sort(key=lambda item: (item[0], item[1]))
    return "\n".join(line for _, _, line in events)


def parse_predicted_option_index(raw_response: str, n_options: int) -> int | None:
    """Deterministic parser for 0-based `answer_index` (no LLM judge)."""
    stripped = raw_response.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```(?:json)?\s*", "", stripped, flags=re.IGNORECASE)
        stripped = re.sub(r"\s*```$", "", stripped)

    start = stripped.find("{")
    end = stripped.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            obj = json.loads(stripped[start : end + 1])
            val = obj.get("answer_index")
            if isinstance(val, int) and not isinstance(val, bool) and 0 <= val < n_options:
                return val
        except json.JSONDecodeError:
            pass

    # Fallback: standalone integer token or leading option letter A..F
    m_int = re.search(r"\b([0-5])\b", stripped)
    if m_int:
        idx = int(m_int.group(1))
        if 0 <= idx < n_options:
            return idx

    m_let = re.match(r"^\s*\(?([A-F])\)?(?:\b|[.:)])", stripped)
    if m_let:
        idx = _LETTER_TO_IDX[m_let.group(1)]
        if 0 <= idx < n_options:
            return idx
    return None


def build_qa_user_prompt(material: str, item: GoldQAItem) -> str:
    opts = "\n".join(f"  {idx}: {opt}" for idx, opt in enumerate(item.options))
    return (
        f"=== LECTURE MATERIAL ===\n{material}\n\n"
        f"=== MULTIPLE-CHOICE QUESTION (around {item.t:.1f}s) ===\n"
        f"{item.question}\n"
        f"Options (0-based index):\n{opts}\n\n"
        'Return ONLY JSON: {"answer_index": <integer>}'
    )


def evaluate_qa_condition(
    clip_id: str,
    qa_items: Sequence[GoldQAItem],
    material: str,
    condition_name: str,
    llm: LLMProvider,
) -> list[QAItemEvaluation]:
    evals: list[QAItemEvaluation] = []
    for q_idx, item in enumerate(qa_items):
        prompt = build_qa_user_prompt(material, item)
        raw = llm.generate_text(QA_SYSTEM_PROMPT, prompt)
        pred = parse_predicted_option_index(raw, len(item.options))
        evals.append(
            QAItemEvaluation(
                clip_id=clip_id,
                question_index=q_idx,
                question=item.question,
                requires=item.requires,
                gold_answer_index=item.answer_index,
                condition=condition_name,
                predicted_index=pred,
                correct=(pred == item.answer_index),
                raw_response=raw,
            )
        )
    return evals


def summarize_qa_condition(
    condition_name: str,
    records: Sequence[QAItemEvaluation],
    *,
    confidence_level: float = 0.95,
) -> QAConditionSummary:
    n_q = len(records)
    n_corr = sum(1 for r in records if r.correct)
    ci = wilson_interval(n_corr, n_q, confidence_level=confidence_level)
    return QAConditionSummary(
        condition=condition_name,
        n_correct=n_corr,
        n_questions=n_q,
        accuracy=ci.rate,
        wilson_95=ci,
    )
