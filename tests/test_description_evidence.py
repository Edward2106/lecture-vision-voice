"""Synthetic fixtures for cue-time evidence, spoken text and timing."""
from dataclasses import replace
import sys
from types import SimpleNamespace

from PIL import Image

from pipeline.describe import enforce_word_budget, find_nearby_silence_s, generate_descriptions
from pipeline.ocr import TesseractOCREngine, attach_candidate_frames
from pipeline.schemas import GapCandidate, GeneratedDescription, SilenceInterval, SlideFrame, SlideOCR, VerifiedGap
from pipeline.verify import verify_all_descriptions, verify_description


def cue():
    return GapCandidate("a", 4.1, "Observe the gauge.", [], "Observe the gauge.", 0, "old label")


def test_current_frame_evidence_is_shared_by_ocr_and_vlm(tmp_path):
    slide = SlideFrame(0, 0, "representative", "", "")
    recent = str(tmp_path / "current.png")
    Image.new("RGB", (10, 10)).save(recent)
    calls = []

    class OCR:
        def extract_slide_ocr(self, frame):
            calls.append(frame.source_frame_path)
            return SlideOCR(0, frame.t, "current label")

    class VLM:
        def describe_image(self, system_prompt, user_prompt, image_path):
            assert image_path == recent and "current label" in user_prompt
            return '{"visual_facts":["current label"], "draft_description":"Gauge label."}'

    first, second, early = attach_candidate_frames(
        [cue(), replace(cue(), t=4.9), replace(cue(), t=0)],
        [(5, "future"), (4, recent)], [slide], OCR())
    assert calls == [recent] and first.evidence_frame_t == second.evidence_frame_t == 4
    assert not early.slide_ocr_text and early.slide_index is None
    gap = VerifiedGap(first, True, "diagram", 1, "fixture", "verified")
    assert generate_descriptions([gap], [slide], [], vlm=VLM())[0].source == "vlm"


def test_ocr_preserves_line_boundaries_and_filters_low_confidence(tmp_path, monkeypatch):
    path = tmp_path / "gauge.png"
    Image.new("RGB", (10, 10)).save(path)
    data = dict(text=["input", "?", "output"], conf=[90, 5, 85], left=[0]*3, top=[0]*3,
                width=[1]*3, height=[1]*3, block_num=[1]*3, par_num=[1]*3, line_num=[1, 1, 2])
    monkeypatch.setitem(sys.modules, "pytesseract", SimpleNamespace(
        Output=SimpleNamespace(DICT="dict"), image_to_data=lambda *a, **kw: data))
    result = TesseractOCREngine().extract_slide_ocr(SlideFrame(0, 0, str(path), "", ""))
    assert result.text == "input\noutput"


def test_budget_and_usable_silence():
    assert enforce_word_budget("Gain is 2.5 volts. The lamp lights up.", 6) == "Gain is 2.5 volts."
    assert find_nearby_silence_s(10, [SilenceInterval(0, 10.2)], padding_s=.15) == .55
    assert find_nearby_silence_s(10, [SilenceInterval(12.5, 20)], padding_s=.15) == 0


def test_visual_uncertainty_and_local_sentence_deduplication():
    a = replace(cue(), slide_ocr_text="Gauge. Lamp.", context_text="Observe the gauge. Level 42.")
    gap = VerifiedGap(a, True, "diagram", 1, "fixture", "verified")
    desc = GeneratedDescription("a", a.t, "Gauge reads 42.", "diagram", 1, "ocr", 8, 0)
    v = verify_description(desc, gap)
    assert "num:42" in v.supported_claims and v.confidence_label == "uncertain"
    d1 = replace(desc, raw_text="Gauge.")
    assert verify_description(replace(d1, clipped_mid_sentence=True), gap).confidence_label == "uncertain"
    b = replace(a, id="b", t=6)
    d2 = replace(d1, gap_id="b", t=6, raw_text="Gauge. Lamp.")
    def check(second, candidate):
        return verify_all_descriptions([d1, second], [gap, replace(gap, candidate=candidate)])[1]
    assert check(d2, b).text == "Lamp."
    assert check(replace(d2, raw_text="Gauge."), b).dropped
    assert check(d2, replace(b, slide_index=1)).text == d2.raw_text
    assert check(replace(d2, t=60), replace(b, t=60)).text == d2.raw_text


def test_exact_narration_is_removed_before_spoken_budget():
    gap = VerifiedGap(cue(), True, "text", 1, "fixture", "verified")
    class LLM:
        def __init__(self, text):
            self.text = text
        def generate_text(self, system_prompt, user_prompt):
            return self.text

    assert generate_descriptions([gap], [], [], llm=LLM("Observe the gauge.")) == []
    output = generate_descriptions([gap], [], [], llm=LLM("Observe the gauge. Needle is red."))
    assert output[0].raw_text == "Needle is red."
