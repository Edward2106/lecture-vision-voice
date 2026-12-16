"""Evaluation baselines:
1. Detection baseline (`rules_only`): Stage A lexical deixis rules without LLM filtering.
2. Control description baseline (`describe_every_slide_change`): emits one generic caption-style
   description at every detected slide change (`slide.t`) from `slide.ocr_text`, without gap awareness,
   used to test whether LectureSight achieves comprehension gains with lower verbosity (WPM).
"""

from __future__ import annotations

from typing import Any, Sequence

from pipeline.describe import expand_basic_math_for_speech


def build_slide_change_control_descriptions(
    slides: Sequence[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Builds one generic non-gap-aware caption per slide change."""
    out: list[dict[str, Any]] = []
    for idx, slide in enumerate(sorted(slides, key=lambda s: float(s.get("t", 0.0))), start=1):
        t = round(float(slide.get("t", 0.0)), 3)
        raw_ocr = " ".join(str(slide.get("ocr_text", "")).split()).strip()
        spoken_ocr = expand_basic_math_for_speech(raw_ocr)
        if spoken_ocr:
            text = f"Slide {idx} text: {spoken_ocr}."
        else:
            text = f"Slide {idx} displayed without readable text."
        out.append(
            {
                "id": f"ctrl_s{idx}",
                "t": t,
                "text": text,
                "placement": "pause",
                "source": "ocr",
                "grounded_score": 1.0 if spoken_ocr else 0.0,
            }
        )
    return out
