"""TEST FIXTURE suite for Step 3 (`eval/caption_eval.py`):
- Hand-computed toy examples for WER (`S`, `D`, `I`, `H`, `N_ref`) and reference-only domain term recall.
- Verification that reference terms are taken strictly from the reference (never from slide OCR).
- Verification of plain reporting both when biasing improves metrics and when biasing does NOT improve metrics.
- Refusal when human `reference_transcript` is missing or template-only.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from eval.caption_eval import (
    compute_term_recall,
    compute_wer,
    run_caption_evaluation,
    summarize_biasing_verdict,
)
from eval.gold_validator import MissingReferenceTranscriptError
from pipeline.cli import main as cli_main
from pipeline.config import PipelineConfig


def test_hand_computed_wer_and_reference_term_recall() -> None:
    """Hand-derived toy example:
    Reference (8 words):
      "under gauss-markov assumptions ols minimizes mse in heteroscedasticity"
    Unbiased hypothesis (8 words):
      "under gauss markov assumptions oh-el-ess minimizes messy heteroscedasticity"
      Alignment against reference:
        1. under              == under              (Hit #1)
        2. gauss-markov       -> gauss              (Sub #1)
        3. [ins]              -> markov             (Ins #1)
        4. assumptions        == assumptions        (Hit #2)
        5. ols                -> oh-el-ess          (Sub #2)
        6. minimizes          == minimizes          (Hit #3)
        7. mse                -> messy              (Sub #3)
        8. in                 -> [deleted]          (Del #1)
        9. heteroscedasticity == heteroscedasticity (Hit #4)
      Check invariants:
        N_ref = 8 = H(4) + S(3) + D(1) = 8
        N_hyp = 8 = H(4) + S(3) + I(1) = 8
        Total edit errors = S(3) + D(1) + I(1) = 5
        WER = 5 / 8 = 0.6250

    Biased hypothesis (8 words):
      "under gauss-markov assumptions ols minimizes mse in heteroscedasticity"
      -> H=8, S=0, D=0, I=0, WER = 0.0000

    Reference domain terms (4 unique terms extracted from reference:
      ["OLS", "MSE", "Gauss-Markov", "heteroscedasticity"]):
      - Unbiased matches ONLY "heteroscedasticity" -> 1 / 4 = 0.2500
      - Biased matches all 4 -> 4 / 4 = 1.0000
    """
    ref = "Under Gauss-Markov assumptions, OLS minimizes MSE in heteroscedasticity."
    hyp_unbiased = "Under gauss markov assumptions, oh-el-ess minimizes messy heteroscedasticity."
    hyp_biased = "Under Gauss-Markov assumptions, OLS minimizes MSE in heteroscedasticity."

    w_unb = compute_wer(ref, hyp_unbiased)
    assert (w_unb.hits, w_unb.substitutions, w_unb.deletions, w_unb.insertions) == (4, 3, 1, 1)
    assert w_unb.n_ref_words == 8
    assert w_unb.n_hyp_words == 8
    assert w_unb.wer == 0.625

    w_bia = compute_wer(ref, hyp_biased)
    assert (w_bia.hits, w_bia.substitutions, w_bia.deletions, w_bia.insertions) == (8, 0, 0, 0)
    assert w_bia.wer == 0.0

    r_unb = compute_term_recall(ref, hyp_unbiased)
    assert r_unb.n_unique_ref_terms == 4
    assert r_unb.n_matched_unique_terms == 1
    assert r_unb.unique_recall == 0.25
    assert r_unb.matched_terms == ["heteroscedasticity"]

    r_bia = compute_term_recall(ref, hyp_biased)
    assert r_bia.n_unique_ref_terms == 4
    assert r_bia.n_matched_unique_terms == 4
    assert r_bia.unique_recall == 1.0


def test_caption_eval_refuses_when_reference_transcripts_missing(tmp_path: Path) -> None:
    # 1. Default repo `eval/gold` has only EXAMPLE_TEMPLATE.json -> must refuse
    with pytest.raises(MissingReferenceTranscriptError, match="Refusing to compute caption WER"):
        run_caption_evaluation(gold_dir="eval/gold", results_root=tmp_path / "res")

    # 2. A gold file with visual_moments but NO reference_transcript must ALSO refuse caption-eval!
    gdir = tmp_path / "gold_no_ref"
    gdir.mkdir()
    (gdir / "clip1.json").write_text(
        json.dumps(
            {
                "template": False,
                "clip_id": "clip1",
                "annotator": "TEST FIXTURE",
                "visual_moments": [
                    {"t_start": 1.0, "t_end": 2.0, "referent_type": "text", "note": "TEST"}
                ],
                "qa_items": [],
            }
        ),
        encoding="utf-8",
    )
    rc = cli_main(
        [
            "caption-eval",
            "--gold-dir",
            str(gdir),
            "--unbiased-packs-dir",
            str(tmp_path / "unb"),
            "--biased-packs-dir",
            str(tmp_path / "bia"),
            "--results-dir",
            str(tmp_path / "out"),
        ]
    )
    assert rc == 2
    assert not (tmp_path / "out").exists()


def test_caption_eval_paired_runner_and_honest_non_improvement_verdict(tmp_path: Path) -> None:
    # Verify plain reporting when biasing does NOT improve metrics (e.g., over-biasing hallucinates an OCR term!)
    verdict_worse, msg_worse = summarize_biasing_verdict(0.10, 0.20, 0.75, 0.75)
    assert verdict_worse == "no_improvement"
    assert "did NOT improve" in msg_worse

    verdict_same, _ = summarize_biasing_verdict(0.125, 0.125, 0.5, 0.5)
    assert verdict_same == "no_improvement"

    # End-to-end paired pack comparison in tmp_path ensuring slide-only OCR words NOT in reference
    # (e.g. "Eigenvalue") are NEVER counted as reference target terms!
    gold_dir = tmp_path / "gold"
    gold_dir.mkdir()
    (gold_dir / "c1.json").write_text(
        json.dumps(
            {
                "template": False,
                "clip_id": "c1",
                "annotator": "TEST FIXTURE",
                "reference_transcript": "We estimate OLS under heteroscedasticity.",
                "visual_moments": [],
                "qa_items": [],
            }
        ),
        encoding="utf-8",
    )

    for label, vtt_line in [
        ("unb", "We estimate oh el ess under heteroscedasticity."),
        ("bia", "We estimate OLS under heteroscedasticity."),
    ]:
        pdir = tmp_path / label / "c1"
        pdir.mkdir(parents=True)
        (pdir / "manifest.json").write_text(
            json.dumps(
                {
                    "lecture": {
                        "id": "c1",
                        "title": "TEST FIXTURE",
                        "lang": "en",
                        "duration_s": 10.0,
                        "license": "CC BY 4.0 (TEST FIXTURE)",
                        "mock": True,
                    },
                    "files": {"video": "video.mp4", "captions": "captions.vtt"},
                    "descriptions": [],
                    # Notice slide OCR contains "Eigenvalue" which is NOT in reference_transcript!
                    "slides": [{"t": 0.0, "thumb": "", "ocr_text": "OLS, heteroscedasticity, Eigenvalue"}],
                }
            ),
            encoding="utf-8",
        )
        (pdir / "captions.vtt").write_text(
            f"WEBVTT\n\n1\n00:00:00.000 --> 00:00:03.000\n{vtt_line}\n",
            encoding="utf-8",
        )

    cfg = PipelineConfig(cache_dir=str(tmp_path / "cache"), runs_dir=str(tmp_path / "runs"))
    artifacts = run_caption_evaluation(
        cfg,
        gold_dir=gold_dir,
        unbiased_packs_dir=tmp_path / "unb",
        biased_packs_dir=tmp_path / "bia",
        results_root=tmp_path / "results",
        run_id="cap_test",
    )
    assert artifacts.verdict == "improved"
    summary = json.loads(artifacts.summary_json_path.read_text(encoding="utf-8"))
    # Only the 2 reference terms ("OLS", "heteroscedasticity") are evaluated — NOT OCR-only "Eigenvalue"!
    assert summary["with_biasing"]["unique_term_recall"]["n"] == 2
    assert summary["without_biasing"]["unique_term_recall"]["k"] == 1
    assert summary["with_biasing"]["unique_term_recall"]["k"] == 2
    assert summary["with_biasing"]["wer"] == 0.0
