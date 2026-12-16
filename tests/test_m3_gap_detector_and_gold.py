"""TEST FIXTURE suite for Milestone 3: lexical deixis rules (Stage A), Stage B JSON validation,
retry & fail-safe uncertain behavior, gold validator, and empty-gold refusal.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from eval.annotate_helper import format_transcript_listing, write_empty_gold_skeleton
from eval.gold_validator import EmptyGoldSetError, load_gold_file, load_real_gold_directory
from pipeline.config import GapDetectorConfig
from pipeline.gap_detector import detect_visual_gaps
from pipeline.schemas import (
    SchemaValidationError,
    SlideOCR,
    TranscriptSegment,
    WordTimestamp,
)
from pipeline.vtt import write_vtt


class _ScriptedLLM:
    def __init__(self, responses: list[str]) -> None:
        self.responses = list(responses)
        self.calls = 0

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        idx = min(self.calls, len(self.responses) - 1)
        self.calls += 1
        return self.responses[idx]


def _sample_segments_and_slides() -> tuple[list[TranscriptSegment], list[SlideOCR]]:
    segments = [
        TranscriptSegment(
            id=0,
            start=0.0,
            end=4.0,
            text="Welcome everyone to statistics 101.",
        ),
        TranscriptSegment(
            id=1,
            start=10.0,
            end=14.0,
            text="Now as you can see on this equation, the slope multiplies x.",
            words=[
                WordTimestamp("Now", 10.0, 10.3),
                WordTimestamp("as", 10.4, 10.6),
                WordTimestamp("you", 10.6, 10.8),
                WordTimestamp("can", 10.8, 11.0),
                WordTimestamp("see", 11.0, 11.3),
                WordTimestamp("on", 11.3, 11.5),
                WordTimestamp("this", 11.5, 11.8),
                WordTimestamp("equation,", 11.8, 12.4),
            ],
        ),
        # Within 3.0s cooldown of t=10.4 -> should be deduplicated
        TranscriptSegment(
            id=2,
            start=12.5,
            end=13.5,
            text="Look at here too.",
        ),
        TranscriptSegment(
            id=3,
            start=25.0,
            end=29.0,
            text="Over here the graph shows residuals rising steeply.",
        ),
    ]
    slides = [
        SlideOCR(slide_index=0, t=0.0, text="Linear Model: y = beta_0 + beta_1 x"),
        SlideOCR(slide_index=1, t=20.0, text="Residual Plot: Study Hours vs Error"),
    ]
    return segments, slides


def test_stage_a_lexical_deixis_rules_and_cooldown() -> None:
    segments, slides = _sample_segments_and_slides()
    cfg = GapDetectorConfig(mode="rules_only", min_gap_spacing_s=3.0)
    gaps = detect_visual_gaps(segments, slides, cfg)

    assert len(gaps) == 2
    assert gaps[0].status == "rules_only"
    assert gaps[0].candidate.t == 10.4
    assert "as_you_can_see" in gaps[0].candidate.matched_patterns
    assert "y = beta_0 + beta_1 x" in gaps[0].candidate.slide_ocr_text

    assert gaps[1].candidate.t == 25.0
    assert gaps[1].referent_type in ("diagram", "chart")
    assert "Residual Plot" in gaps[1].candidate.slide_ocr_text


def test_stage_b_llm_verifier_retry_and_malformed_uncertain_fallback() -> None:
    segments, slides = _sample_segments_and_slides()
    cfg = GapDetectorConfig(mode="rules_plus_llm", min_gap_spacing_s=3.0)

    # Gap 1: first attempt malformed text, retry returns valid JSON -> verified!
    # Gap 2: both attempts malformed -> MUST NOT silently drop or silently mark high; status="uncertain"!
    llm = _ScriptedLLM(
        [
            "NOT JSON AT ALL",
            '{"needs_visual": true, "referent_type": "equation", "confidence": 0.91, "reason": "Formula not read aloud"}',
            '{"broken_schema": 123}',
            "still broken on retry",
        ]
    )
    gaps = detect_visual_gaps(segments, slides, cfg, llm=llm)
    assert llm.calls == 4
    assert len(gaps) == 2

    assert gaps[0].status == "verified"
    assert gaps[0].referent_type == "equation"
    assert gaps[0].confidence == 0.91

    assert gaps[1].status == "uncertain"
    assert gaps[1].needs_visual is True
    assert "malformed after retry" in gaps[1].reason


def test_gold_validator_template_refusal_and_annotate_helper(tmp_path: Path) -> None:
    # Repo's eval/gold/ only has EXAMPLE_TEMPLATE.json -> MUST refuse cleanly!
    template_clip = load_gold_file("eval/gold/EXAMPLE_TEMPLATE.json")
    assert template_clip.is_template is True
    with pytest.raises(EmptyGoldSetError, match="Refusing to compute metrics"):
        load_real_gold_directory("eval/gold")

    # Test annotate_helper listing + skeleton creation + invalid answer_index rejection
    vtt_file = write_vtt(_sample_segments_and_slides()[0], tmp_path / "captions.vtt")
    listing = format_transcript_listing(vtt_file)
    assert "statistics 101" in listing

    skeleton = write_empty_gold_skeleton(
        tmp_path / "gold_dir" / "clip_test.json",
        clip_id="clip_test",
        annotator="TEST FIXTURE",
    )
    # Skeleton has 0 moments -> load_real_gold_directory must still refuse!
    with pytest.raises(EmptyGoldSetError):
        load_real_gold_directory(tmp_path / "gold_dir")

    # Out-of-bounds answer_index must fail schema validation
    bad_gold = tmp_path / "bad_gold.json"
    bad_gold.write_text(
        '{"clip_id": "c1", "annotator": "TEST", "visual_moments": [{"t_start": 5, "t_end": 4, "referent_type": "text", "note": "reversed"}], "qa_items": []}',
        encoding="utf-8",
    )
    with pytest.raises(SchemaValidationError, match="t_end"):
        load_gold_file(bad_gold)
    assert skeleton.is_file()
