"""TEST FIXTURE suite for Milestone 4: LLM disk caching & run logging, OpenAI-compatible env-key
handling, silence-budgeted description generation, optional VLM gating, and grounding verification.
"""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
from PIL import Image

from pipeline.cache import DiskCache
from pipeline.config import DescribeConfig, VerifyConfig
from pipeline.describe import assign_priority, compute_word_budget, generate_descriptions
from pipeline.llm import CachedLoggedLLM, CachedLoggedVLM, OpenAICompatibleHTTPProvider
from pipeline.schemas import GapCandidate, SilenceInterval, SlideFrame, VerifiedGap
from pipeline.verify import extract_claims, verify_description


class _CountingFakeLLM:
    provider_id = "fake_llm"
    model_name = "scripted-test-fixture"

    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.calls = 0

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        self.calls += 1
        return self.reply


class _CountingFakeVLM:
    provider_id = "fake_vlm"
    model_name = "scripted-vlm-fixture"

    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.calls = 0

    def describe_image(self, system_prompt: str, user_prompt: str, image_path: str | Path) -> str:
        self.calls += 1
        return self.reply


def test_llm_and_vlm_disk_cache_keying_and_prompt_logging(tmp_path: Path) -> None:
    cache = DiskCache(tmp_path / "cache", enabled=True)
    log_dir = tmp_path / "run" / "llm_logs"
    inner = _CountingFakeLLM("Equation: y equals beta zero plus beta one times x.")
    llm = CachedLoggedLLM(inner, cache=cache, temperature=0.0, log_dir=log_dir)

    out1 = llm.generate_text("sys", "prompt-A")
    out2 = llm.generate_text("sys", "prompt-A")
    assert out1 == out2
    assert inner.calls == 1

    # Different prompt -> distinct hash -> second call
    _ = llm.generate_text("sys", "prompt-B")
    assert inner.calls == 2
    logs = sorted(log_dir.glob("llm_*.json"))
    assert len(logs) == 3
    parsed_second = json.loads(logs[1].read_text(encoding="utf-8"))
    assert parsed_second["cache_hit"] is True

    # VLM cache must re-invoke if image bytes change
    img_a = tmp_path / "slide_a.jpg"
    img_b = tmp_path / "slide_b.jpg"
    Image.new("RGB", (32, 32), (10, 20, 30)).save(img_a, format="JPEG")
    Image.new("RGB", (32, 32), (200, 180, 50)).save(img_b, format="JPEG")
    inner_vlm = _CountingFakeVLM('{"visual_facts": ["slope 2.5"], "draft_description": "Line slope 2.5."}')
    vlm = CachedLoggedVLM(inner_vlm, cache=cache, temperature=0.0, log_dir=log_dir)

    _ = vlm.describe_image("sys", "describe", img_a)
    _ = vlm.describe_image("sys", "describe", img_a)
    assert inner_vlm.calls == 1
    _ = vlm.describe_image("sys", "describe", img_b)
    assert inner_vlm.calls == 2


def test_hosted_provider_reads_api_key_by_env_name_only(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TEST_FIXTURE_LLM_KEY", raising=False)
    provider = OpenAICompatibleHTTPProvider(
        model_name="test-model",
        api_base_url="https://api.example.invalid/v1",
        api_key_env="TEST_FIXTURE_LLM_KEY",
    )
    with pytest.raises(RuntimeError, match="TEST_FIXTURE_LLM_KEY"):
        provider.generate_text("sys", "hello")

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer synthetic-key-not-real"
        body = json.loads(request.content.decode("utf-8"))
        assert body["temperature"] == 0.0
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "TEST FIXTURE hosted reply"}}]},
        )

    monkeypatch.setenv("TEST_FIXTURE_LLM_KEY", "synthetic-key-not-real")
    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    provider_with_mock = OpenAICompatibleHTTPProvider(
        model_name="test-model",
        api_base_url="https://api.example.invalid/v1",
        api_key_env="TEST_FIXTURE_LLM_KEY",
        http_client=mock_client,
    )
    assert provider_with_mock.generate_text("sys", "hello") == "TEST FIXTURE hosted reply"


def test_describe_word_budget_priority_and_optional_vlm_gating(tmp_path: Path) -> None:
    slide_img = tmp_path / "s0.jpg"
    Image.new("RGB", (64, 64), (255, 255, 255)).save(slide_img, format="JPEG")
    slide = SlideFrame(0, 0.0, str(slide_img), "slides/slide_001.jpg", str(slide_img))

    cand_eq = GapCandidate(
        id="gap_0001",
        t=10.0,
        utterance="Look at this equation.",
        matched_patterns=["look_at", "equation_or_formula_ref"],
        context_text="Look at this equation.",
        slide_index=0,
        slide_ocr_text="y = β0 + β1 x",
    )
    cand_chart = GapCandidate(
        id="gap_0002",
        t=25.0,
        utterance="As you can see on the chart.",
        matched_patterns=["as_you_can_see", "chart_or_graph_verb"],
        context_text="As you can see on the chart.",
        slide_index=0,
        slide_ocr_text="Hours vs Score",
    )
    gap_eq = VerifiedGap(cand_eq, True, "equation", 0.9, "math", "verified")
    gap_chart = VerifiedGap(cand_chart, True, "chart", 0.9, "plot", "verified")

    assert assign_priority(gap_eq) == 1
    # 4.0s silence at 2.5 wps -> budget 10 words
    cfg = DescribeConfig(words_per_second=2.5, min_words=6, max_words=28)
    assert compute_word_budget(4.0, cfg) == 10

    llm = _CountingFakeLLM(
        "Equation: y equals beta zero plus beta one times x with many extra filler words beyond ten words limit"
    )
    vlm = _CountingFakeVLM(
        '{"visual_facts": ["Hours 0 to 10", "Score 50 to 95"], "draft_description": "Scatter plot of Hours 0 to 10 versus Score 50 to 95."}'
    )
    silences = [SilenceInterval(10.2, 14.2), SilenceInterval(25.2, 32.0)]

    descs = generate_descriptions([gap_eq, gap_chart], [slide], silences, cfg, llm=llm, vlm=vlm)
    assert len(descs) == 2
    # VLM must ONLY run on chart/diagram (gap_chart), NOT on equation (gap_eq)!
    assert vlm.calls == 1
    assert llm.calls == 1
    assert descs[0].source == "ocr"
    assert len(descs[0].raw_text.split()) <= 10
    assert descs[1].source == "vlm"
    assert "Hours 0 to 10" in descs[1].vlm_facts


def test_grounding_formula_numbers_spoken_math_and_unsupported_stripping() -> None:
    cand = GapCandidate(
        id="gap_0001",
        t=10.0,
        utterance="Plugging into our regression.",
        matched_patterns=["plugging_or_pointing"],
        context_text="Plugging into our OLS regression.",
        slide_index=0,
        slide_ocr_text="OLS Model: y = β0 + β1 x, R2 = 0.85",
    )
    gap = VerifiedGap(cand, True, "equation", 0.92, "formula", "verified")

    # 1. Fully supported spoken math & numbers: beta, 0, 1, OLS, 0.85 -> 5/5 = 1.0 ("high")
    d_good = generate_descriptions(
        [gap],
        [],
        [],
        llm=_CountingFakeLLM("OLS formula: y equals beta zero plus beta one times x. R squared is 0.85."),
    )[0]
    v_good = verify_description(d_good, gap)
    assert v_good.grounded_score == 1.0
    assert v_good.confidence_label == "high"
    assert v_good.unsupported_claims == []

    # 2. Hallucinated number (99.9) and entity (Bayesian) in second sentence:
    # Claims: OLS (supported), beta (supported), 0 (supported), Bayesian (unsupported), 99.9 (unsupported) -> 3/5 = 0.6
    d_halluc = generate_descriptions(
        [gap],
        [],
        [],
        llm=_CountingFakeLLM("OLS intercept is beta zero. Bayesian accuracy reaches 99.9 percent."),
    )[0]
    claims = extract_claims(d_halluc.raw_text)
    assert "num:0" in claims and "num:99.9" in claims
    assert "ent:ols" in claims and "ent:bayesian" in claims

    v_strip = verify_description(
        d_halluc, gap, VerifyConfig(on_unsupported="strip_and_mark_uncertain")
    )
    assert v_strip.grounded_score == pytest.approx(3 / 5, abs=1e-4)
    assert v_strip.confidence_label == "uncertain"
    assert "99.9" not in v_strip.text
    assert "OLS intercept is beta zero." in v_strip.text
    assert v_strip.dropped is False

    # 3. `on_unsupported="drop"` drops the description completely
    v_drop = verify_description(d_halluc, gap, VerifyConfig(on_unsupported="drop"))
    assert v_drop.dropped is True
