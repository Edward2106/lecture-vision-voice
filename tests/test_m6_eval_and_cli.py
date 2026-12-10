"""TEST FIXTURE suite for Milestone 6: hand-computed detection matching, Wilson 95% confidence
intervals, control slide-change baseline WPM comparison, exact-match QA proxy, `run_evaluation`
output artifacts in `tmp_path`, empty-gold refusal via CLI, and `--publish` gating.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from eval.gold_validator import GoldVisualMoment
from eval.metrics import compute_detection_metrics, wilson_interval
from eval.qa_proxy import parse_predicted_option_index
from eval.runner import run_evaluation
from pipeline.cli import main as cli_main
from pipeline.config import PipelineConfig
from pipeline.schemas import validate_evidence_json


def test_hand_computed_matching_and_wilson_confidence_intervals() -> None:
    """Hand-derived toy example:
    Gold moments:
      G0: [10.0, 12.0]
      G1: [20.0, 21.0]
      G2: [40.0, 42.0]
    Predictions (tolerance = +-2.0 s):
      P0: 8.5   -> distance to G0 [10.0, 12.0] is 1.5s <= 2.0s (MATCHES G0 -> TP #1)
      P1: 11.0  -> distance to G0 is 0.0s! Wait: greedy min-distance order sorts (dist=0.0, G0, P1)
                   BEFORE (dist=1.5, G0, P0)! So P1 matches G0 (1-to-1), leaving P0 unmatched (FP #1)!
      P2: 22.8  -> distance to G1 [20.0, 21.0] is 1.8s <= 2.0s (MATCHES G1 -> TP #2)
      P3: 30.0  -> nearest gold is G1 (dist 9.0s) / G2 (dist 10.0s) > 2.0s (FP #2)
      G2 [40.0, 42.0] has no prediction within [38.0, 44.0] -> FN #1!

    Hand-computed counts:
      TP = 2, FP = 2, FN = 1
      Precision = TP / (TP + FP) = 2 / 4 = 0.5000
      Recall    = TP / (TP + FN) = 2 / 3 = 0.6667
      F1        = 2 * (1/2) * (2/3) / (1/2 + 2/3) = (2/3) / (7/6) = 4 / 7 = 0.5714
    """
    gold = [
        GoldVisualMoment(10.0, 12.0, "equation", "G0"),
        GoldVisualMoment(20.0, 21.0, "chart", "G1"),
        GoldVisualMoment(40.0, 42.0, "text", "G2"),
    ]
    preds = [8.5, 11.0, 22.8, 30.0]

    m = compute_detection_metrics(preds, gold, tolerance_s=2.0)
    assert (m.tp, m.fp, m.fn) == (2, 2, 1)
    assert m.precision == 0.5
    assert m.recall == 0.6667
    assert m.f1 == 0.5714

    # Hand-checked Wilson 95% CI for k=2, n=4 (p_hat=0.5, z=1.959964, z^2=3.841459):
    # denom = 1 + 3.841459/4 = 1.960365
    # center = (0.5 + 3.841459/8) / 1.960365 = 0.980182 / 1.960365 = 0.5
    # half = 1.959964 * sqrt(0.25/4 + 3.841459/64) / 1.960365 = 1.959964 * sqrt(0.122523) / 1.960365 = 0.349958
    # [0.1500, 0.8500]
    ci = wilson_interval(2, 4, confidence_level=0.95)
    assert ci.rate == 0.5
    assert ci.ci_low == pytest.approx(0.15, abs=1e-3)
    assert ci.ci_high == pytest.approx(0.85, abs=1e-3)
    assert wilson_interval(0, 0).rate is None


def test_qa_option_parser_exact_index_without_llm_judge() -> None:
    assert parse_predicted_option_index('{"answer_index": 2}', 4) == 2
    assert parse_predicted_option_index("```json\n{\"answer_index\": 0}\n```", 4) == 0
    assert parse_predicted_option_index("B. Squared error", 4) == 1
    assert parse_predicted_option_index('{"answer_index": 9}', 4) is None
    assert parse_predicted_option_index("I am not sure", 4) is None


def test_cli_refuses_to_emit_evidence_json_on_empty_or_template_gold(tmp_path: Path) -> None:
    out_results = tmp_path / "results"
    pub_target = tmp_path / "evidence.json"
    # Running against repo's template-only `eval/gold` MUST fail with exit code 2 and write nothing!
    exit_code = cli_main(
        [
            "eval",
            "--gold-dir",
            "eval/gold",
            "--results-dir",
            str(out_results),
        ]
    )
    assert exit_code == 2
    assert not out_results.exists()
    assert not pub_target.exists()


def test_full_evaluation_runner_with_toy_fixture_in_tmp_path(tmp_path: Path) -> None:
    # Build a synthetic TEST FIXTURE pack and gold file strictly inside tmp_path
    pack_dir = tmp_path / "packs" / "toy_clip"
    pack_dir.mkdir(parents=True)
    manifest = {
        "lecture": {
            "id": "toy_clip",
            "title": "TEST FIXTURE Toy Lecture",
            "lang": "en",
            "duration_s": 60.0,
            "license": "CC BY 4.0 (TEST FIXTURE)",
            "mock": True,
        },
        "files": {"video": "video.mp4", "captions": "captions.vtt"},
        "descriptions": [
            {
                "id": "d1",
                "t": 11.0,
                "text": "Formula: loss equals y minus y hat squared.",
                "audio": None,
                "duration_s": 2.0,
                "placement": "gap",
                "priority": 1,
                "source": "ocr",
                "grounded_score": 1.0,
                "confidence_label": "high",
            }
        ],
        "slides": [
            {"t": 0.0, "thumb": "", "ocr_text": "Intro Slide Overview Words Here"},
            {"t": 10.0, "thumb": "", "ocr_text": "Loss = (y - y_hat)^2"},
            {"t": 35.0, "thumb": "", "ocr_text": "Summary Bullet Points"},
        ],
    }
    (pack_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (pack_dir / "captions.vtt").write_text(
        "WEBVTT\n\n"
        "1\n00:00:01.000 --> 00:00:04.000\nWelcome here to today's lecture.\n\n"
        "2\n00:00:10.000 --> 00:00:13.000\nAs you can see in this equation we penalize error.\n\n",
        encoding="utf-8",
    )

    gold_dir = tmp_path / "gold"
    gold_dir.mkdir()
    gold_payload = {
        "template": False,
        "clip_id": "toy_clip",
        "annotator": "TEST FIXTURE",
        "visual_moments": [
            {
                "t_start": 10.0,
                "t_end": 13.0,
                "referent_type": "equation",
                "note": "TEST FIXTURE visual formula reference.",
            }
        ],
        "qa_items": [
            {
                "question": "What power is applied to (y - y_hat)?",
                "options": ["1", "2", "3"],
                "answer_index": 1,
                "requires": "slide_only",
                "t": 11.0,
            }
        ],
    }
    (gold_dir / "toy_clip.json").write_text(json.dumps(gold_payload), encoding="utf-8")

    class _ToyQALLM:
        provider_id = "fake_qa"
        model_name = "toy-qa-fixture"

        def generate_text(self, system_prompt: str, user_prompt: str) -> str:
            # Answers correctly (index 1) ONLY when "squared" or "^2" appears in lecture material!
            if "squared" in user_prompt or "2" in user_prompt.split("=== MULTIPLE-CHOICE")[0]:
                return '{"answer_index": 1}'
            return '{"answer_index": 0}'

    cfg = PipelineConfig(cache_dir=str(tmp_path / "cache"), runs_dir=str(tmp_path / "runs"))
    pub_file = tmp_path / "published_evidence.json"

    # Without publish=True, published_path must be None and pub_file must NOT be created
    res = run_evaluation(
        cfg,
        gold_dir=gold_dir,
        packs_dir=tmp_path / "packs",
        results_root=tmp_path / "results",
        run_id="toy_run",
        publish=False,
        web_evidence_target=pub_file,
        qa_llm_provider=_ToyQALLM(),
    )
    assert res.published_path is None
    assert not pub_file.exists()

    ev = json.loads(res.evidence_path.read_text(encoding="utf-8"))
    validate_evidence_json(ev)
    # Pipeline: 1 pred at 11.0 matches 1 gold [10,13] -> P=1.0, R=1.0, F1=1.0
    assert ev["detection"]["pipeline"] == {"precision": 1.0, "recall": 1.0, "f1": 1.0}
    # Rules baseline: matches "here" at 1.0s (FP) AND "as you can see" at 10.0s (TP) -> P=0.5, R=1.0, F1=0.6667
    assert ev["detection"]["baseline"]["precision"] == 0.5
    assert ev["detection"]["baseline"]["recall"] == 1.0
    # QA proxy: without descriptions -> 0.0, with descriptions -> 1.0
    assert ev["qa_proxy"]["without_descriptions"] == 0.0
    assert ev["qa_proxy"]["with_descriptions"] == 1.0

    # Control slide-change baseline has 3 descriptions vs pipeline's 1 description (higher WPM!)
    summary = json.loads(res.summary_json_path.read_text(encoding="utf-8"))
    assert (
        summary["descriptions"]["slide_change_control"]["added_wpm"]
        > summary["descriptions"]["pipeline"]["added_wpm"]
    )

    # With publish=True, copies to target path
    res_pub = run_evaluation(
        cfg,
        gold_dir=gold_dir,
        packs_dir=tmp_path / "packs",
        results_root=tmp_path / "results",
        run_id="toy_run_pub",
        publish=True,
        web_evidence_target=pub_file,
        qa_llm_provider=_ToyQALLM(),
    )
    assert res_pub.published_path == pub_file
    assert pub_file.is_file()
