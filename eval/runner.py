"""Full offline evaluation runner (`eval/runner.py`).

Refuses loudly if `eval/gold/` contains no real (non-template, non-empty) human annotations.
Outputs `eval/results/<run-id>/`:
  - `clips/<clip-id>.json` (per-clip raw detections, matches, descriptions, control baseline, QA)
  - `summary.csv` (system comparison table)
  - `summary.json` (complete raw counts, Wilson 95% confidence intervals, and caveats)
  - `evidence.json` (validated against `EVIDENCE_JSON_SCHEMA` / `web/src/lib/evidence.ts`)
  - `config_used.yaml`, `run_metadata.json`, and `llm_logs/`
Copies `evidence.json` to `web/public/packs/evidence.json` ONLY when `--publish` is explicitly passed.
"""

from __future__ import annotations

import csv
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
from typing import Any

from eval.annotate_helper import parse_vtt_cues_simple
from eval.baselines import build_slide_change_control_descriptions
from eval.gold_validator import GoldClip, load_real_gold_directory
from eval.metrics import compute_description_summary, compute_detection_metrics
from eval.qa_proxy import (
    QA_PROXY_DISCLAIMER,
    QAItemEvaluation,
    evaluate_qa_condition,
    format_interleaved_material,
    summarize_qa_condition,
)
from pipeline.cache import DiskCache
from pipeline.colab_runtime import release_device_memory
from pipeline.config import PipelineConfig, save_run_metadata
from pipeline.gap_detector import detect_candidates_stage_a
from pipeline.llm import LLMProvider, create_llm_provider
from pipeline.schemas import (
    SlideOCR,
    TranscriptSegment,
    validate_evidence_json,
    validate_pack_manifest,
)


@dataclass(frozen=True)
class EvalRunArtifacts:
    run_dir: Path
    evidence_path: Path
    summary_csv_path: Path
    summary_json_path: Path
    published_path: Path | None


def _resolve_clip_pack_dir(clip: GoldClip, packs_dir: Path | None) -> Path:
    if clip.pack_dir:
        p = Path(clip.pack_dir)
        if p.is_dir():
            return p
    if packs_dir is not None:
        candidate = packs_dir / clip.clip_id
        if candidate.is_dir():
            return candidate
    raise FileNotFoundError(
        f"Built pack directory not found for gold clip {clip.clip_id!r}. "
        "Build the pack first with `python -m pipeline build` and pass `--packs-dir` (or set `pack_dir` in gold JSON)."
    )


def run_evaluation(
    config: PipelineConfig | None = None,
    *,
    gold_dir: str | Path | None = None,
    packs_dir: str | Path | None = None,
    results_root: str | Path | None = None,
    run_id: str | None = None,
    publish: bool = False,
    web_evidence_target: str | Path = "web/public/packs/evidence.json",
    qa_llm_provider: LLMProvider | None = None,
) -> EvalRunArtifacts:
    """Runs offline evaluation across all real gold clips and writes `eval/results/<run-id>/`."""
    cfg = config or PipelineConfig()
    resolved_gold_dir = Path(gold_dir or cfg.eval.gold_dir)

    # Gate 1: Refuse immediately before creating any output if gold set is empty or template-only!
    gold_clips = load_real_gold_directory(resolved_gold_dir)

    resolved_packs_dir = Path(packs_dir) if packs_dir is not None else None
    out_root = Path(results_root or cfg.eval.results_dir)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    rid = run_id or f"eval_{stamp}"
    run_dir = out_root / rid
    clips_out_dir = run_dir / "clips"
    clips_out_dir.mkdir(parents=True, exist_ok=True)
    save_run_metadata(run_dir, cfg, extra={"n_gold_clips": len(gold_clips), "publish": publish})

    cache = DiskCache(cfg.cache_dir, enabled=cfg.cache_enabled)
    qa_llm = qa_llm_provider or create_llm_provider(
        cfg.llm, cache=cache, log_dir=run_dir / "llm_logs"
    )

    tol = cfg.eval.match_tolerance_s
    conf = cfg.eval.confidence_level

    agg_pipe_tp = agg_pipe_fp = agg_pipe_fn = 0
    agg_base_tp = agg_base_fp = agg_base_fn = 0
    all_pipe_descs: list[dict[str, Any]] = []
    all_ctrl_descs: list[dict[str, Any]] = []
    total_duration_s = 0.0

    qa_without_all: list[QAItemEvaluation] = []
    qa_with_pipe_all: list[QAItemEvaluation] = []
    qa_with_ctrl_all: list[QAItemEvaluation] = []

    for clip in gold_clips:
        pack_dir = _resolve_clip_pack_dir(clip, resolved_packs_dir)
        manifest_data = json.loads((pack_dir / "manifest.json").read_text(encoding="utf-8"))
        validate_pack_manifest(manifest_data)

        vtt_path = pack_dir / manifest_data["files"]["captions"]
        cues = parse_vtt_cues_simple(vtt_path) if vtt_path.is_file() else []

        clip_dur = float(manifest_data["lecture"]["duration_s"])
        total_duration_s += clip_dur

        pipe_descs: list[dict[str, Any]] = list(manifest_data.get("descriptions", []))
        slides_data: list[dict[str, Any]] = list(manifest_data.get("slides", []))
        all_pipe_descs.extend(pipe_descs)

        # Detection: (1) Pipeline emitted timestamps vs (2) Stage A `rules_only` baseline over VTT cues
        pipe_times = [float(d["t"]) for d in pipe_descs]
        pipe_det = compute_detection_metrics(
            pipe_times, clip.visual_moments, tolerance_s=tol, confidence_level=conf
        )

        segments = [
            TranscriptSegment(id=idx, start=s, end=e, text=txt)
            for idx, (s, e, txt) in enumerate(cues)
        ]
        slide_ocrs = [
            SlideOCR(slide_index=idx, t=float(sl["t"]), text=str(sl.get("ocr_text", "")))
            for idx, sl in enumerate(slides_data)
        ]
        base_candidates, _ = detect_candidates_stage_a(
            segments, slide_ocrs, cfg.gap_detector
        )
        base_times = [c.t for c in base_candidates]
        base_det = compute_detection_metrics(
            base_times, clip.visual_moments, tolerance_s=tol, confidence_level=conf
        )

        agg_pipe_tp += pipe_det.tp
        agg_pipe_fp += pipe_det.fp
        agg_pipe_fn += pipe_det.fn
        agg_base_tp += base_det.tp
        agg_base_fp += base_det.fp
        agg_base_fn += base_det.fn

        # Control baseline: describe every slide change generically
        ctrl_descs = build_slide_change_control_descriptions(slides_data)
        all_ctrl_descs.extend(ctrl_descs)

        # QA Proxy across 3 conditions
        clip_qa_without: list[QAItemEvaluation] = []
        clip_qa_pipe: list[QAItemEvaluation] = []
        clip_qa_ctrl: list[QAItemEvaluation] = []
        if clip.qa_items:
            mat_only = format_interleaved_material(cues, None)
            mat_pipe = format_interleaved_material(cues, pipe_descs)
            mat_ctrl = format_interleaved_material(cues, ctrl_descs)

            clip_qa_without = evaluate_qa_condition(
                clip.clip_id, clip.qa_items, mat_only, "transcript_only", qa_llm
            )
            clip_qa_pipe = evaluate_qa_condition(
                clip.clip_id, clip.qa_items, mat_pipe, "with_pipeline_descriptions", qa_llm
            )
            clip_qa_ctrl = evaluate_qa_condition(
                clip.clip_id, clip.qa_items, mat_ctrl, "with_slide_change_control", qa_llm
            )
            qa_without_all.extend(clip_qa_without)
            qa_with_pipe_all.extend(clip_qa_pipe)
            qa_with_ctrl_all.extend(clip_qa_ctrl)

        clip_report = {
            "clip_id": clip.clip_id,
            "annotator": clip.annotator,
            "duration_s": clip_dur,
            "n_gold_moments": len(clip.visual_moments),
            "n_qa_items": len(clip.qa_items),
            "tolerance_s": tol,
            "detection_pipeline": pipe_det.to_dict(),
            "detection_rules_baseline": base_det.to_dict(),
            "n_pipeline_descriptions": len(pipe_descs),
            "n_slide_control_descriptions": len(ctrl_descs),
            "qa_transcript_only": [asdict(x) for x in clip_qa_without],
            "qa_with_pipeline": [asdict(x) for x in clip_qa_pipe],
            "qa_with_slide_control": [asdict(x) for x in clip_qa_ctrl],
        }
        (clips_out_dir / f"{clip.clip_id}.json").write_text(
            json.dumps(clip_report, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

    # Aggregate metrics with Wilson 95% intervals
    from eval.metrics import wilson_interval

    n_clips = len(gold_clips)
    n_gold_items = sum(len(c.visual_moments) for c in gold_clips)

    pipe_p_ci = wilson_interval(agg_pipe_tp, agg_pipe_tp + agg_pipe_fp, conf)
    pipe_r_ci = wilson_interval(agg_pipe_tp, agg_pipe_tp + agg_pipe_fn, conf)
    pipe_f1 = (
        round(2.0 * pipe_p_ci.rate * pipe_r_ci.rate / (pipe_p_ci.rate + pipe_r_ci.rate), 4)
        if (pipe_p_ci.rate and pipe_r_ci.rate and (pipe_p_ci.rate + pipe_r_ci.rate) > 0)
        else (0.0 if (agg_pipe_tp + agg_pipe_fp + agg_pipe_fn) > 0 else None)
    )

    base_p_ci = wilson_interval(agg_base_tp, agg_base_tp + agg_base_fp, conf)
    base_r_ci = wilson_interval(agg_base_tp, agg_base_tp + agg_base_fn, conf)
    base_f1 = (
        round(2.0 * base_p_ci.rate * base_r_ci.rate / (base_p_ci.rate + base_r_ci.rate), 4)
        if (base_p_ci.rate and base_r_ci.rate and (base_p_ci.rate + base_r_ci.rate) > 0)
        else (0.0 if (agg_base_tp + agg_base_fp + agg_base_fn) > 0 else None)
    )

    pipe_desc_summary = compute_description_summary(
        all_pipe_descs,
        n_clips=n_clips,
        total_duration_s=total_duration_s,
        high_grounded_threshold=cfg.verify.high_confidence_min_grounded,
        confidence_level=conf,
    )
    ctrl_desc_summary = compute_description_summary(
        all_ctrl_descs,
        n_clips=n_clips,
        total_duration_s=total_duration_s,
        high_grounded_threshold=cfg.verify.high_confidence_min_grounded,
        confidence_level=conf,
    )

    qa_sum_without = summarize_qa_condition("transcript_only", qa_without_all, confidence_level=conf)
    qa_sum_pipe = summarize_qa_condition(
        "with_pipeline_descriptions", qa_with_pipe_all, confidence_level=conf
    )
    qa_sum_ctrl = summarize_qa_condition(
        "with_slide_change_control", qa_with_ctrl_all, confidence_level=conf
    )

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    summary_json = {
        "run_id": rid,
        "generated_at": now_iso,
        "disclaimer": QA_PROXY_DISCLAIMER,
        "n_clips": n_clips,
        "n_gold_items": n_gold_items,
        "match_tolerance_s": tol,
        "detection": {
            "pipeline": {
                "tp": agg_pipe_tp,
                "fp": agg_pipe_fp,
                "fn": agg_pipe_fn,
                "precision": pipe_p_ci.to_dict(),
                "recall": pipe_r_ci.to_dict(),
                "f1": pipe_f1,
            },
            "rules_only_baseline": {
                "tp": agg_base_tp,
                "fp": agg_base_fp,
                "fn": agg_base_fn,
                "precision": base_p_ci.to_dict(),
                "recall": base_r_ci.to_dict(),
                "f1": base_f1,
            },
        },
        "descriptions": {
            "pipeline": pipe_desc_summary.to_dict(),
            "slide_change_control": ctrl_desc_summary.to_dict(),
        },
        "qa_proxy": {
            "disclaimer": QA_PROXY_DISCLAIMER,
            "n_questions": qa_sum_pipe.n_questions,
            "scoring": "exact_multiple_choice_index_match_temperature_0",
            "transcript_only": qa_sum_without.to_dict(),
            "with_pipeline_descriptions": qa_sum_pipe.to_dict(),
            "with_slide_change_control": qa_sum_ctrl.to_dict(),
        },
    }
    summary_json_path = run_dir / "summary.json"
    summary_json_path.write_text(
        json.dumps(summary_json, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    # Write summary.csv
    summary_csv_path = run_dir / "summary.csv"
    with summary_csv_path.open("w", newline="", encoding="utf-8") as cf:
        writer = csv.writer(cf)
        writer.writerow(
            [
                "system",
                "tp",
                "fp",
                "fn",
                "precision",
                "recall",
                "f1",
                "n_descriptions",
                "descriptions_per_clip",
                "added_wpm",
                "mean_grounded_score",
                "gap_fit_rate",
                "qa_n_correct",
                "qa_n_questions",
                "qa_accuracy",
            ]
        )
        writer.writerow(
            [
                "pipeline_gap_targeted",
                agg_pipe_tp,
                agg_pipe_fp,
                agg_pipe_fn,
                pipe_p_ci.rate,
                pipe_r_ci.rate,
                pipe_f1,
                pipe_desc_summary.n_descriptions,
                pipe_desc_summary.descriptions_per_clip,
                pipe_desc_summary.added_wpm,
                pipe_desc_summary.mean_grounded_score,
                pipe_desc_summary.gap_fit_wilson.rate,
                qa_sum_pipe.n_correct,
                qa_sum_pipe.n_questions,
                qa_sum_pipe.accuracy,
            ]
        )
        writer.writerow(
            [
                "baseline_rules_only_detection",
                agg_base_tp,
                agg_base_fp,
                agg_base_fn,
                base_p_ci.rate,
                base_r_ci.rate,
                base_f1,
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
            ]
        )
        writer.writerow(
            [
                "control_describe_every_slide_change",
                "",
                "",
                "",
                "",
                "",
                "",
                ctrl_desc_summary.n_descriptions,
                ctrl_desc_summary.descriptions_per_clip,
                ctrl_desc_summary.added_wpm,
                ctrl_desc_summary.mean_grounded_score,
                0.0,
                qa_sum_ctrl.n_correct,
                qa_sum_ctrl.n_questions,
                qa_sum_ctrl.accuracy,
            ]
        )
        writer.writerow(
            [
                "control_transcript_only",
                "",
                "",
                "",
                "",
                "",
                "",
                0,
                0.0,
                0.0,
                "",
                "",
                qa_sum_without.n_correct,
                qa_sum_without.n_questions,
                qa_sum_without.accuracy,
            ]
        )

    # Build exact web/src/lib/evidence.ts schema_version: 1 payload
    ctrl_note = (
        f"Control 'describe-every-slide-change' baseline: {ctrl_desc_summary.added_wpm} added WPM "
        f"(vs pipeline {pipe_desc_summary.added_wpm} WPM), QA proxy {qa_sum_ctrl.n_correct}/{qa_sum_ctrl.n_questions}. "
        f"Detection raw counts (+-{tol}s): pipeline TP={agg_pipe_tp}, FP={agg_pipe_fp}, FN={agg_pipe_fn}; "
        f"rules-only TP={agg_base_tp}, FP={agg_base_fp}, FN={agg_base_fn}. {QA_PROXY_DISCLAIMER}"
    )
    evidence_payload: dict[str, Any] = {
        "schema_version": 1,
        "generated_at": now_iso,
        "n_clips": n_clips,
        "n_gold_items": n_gold_items,
        "detection": {
            "pipeline": {
                "precision": pipe_p_ci.rate,
                "recall": pipe_r_ci.rate,
                "f1": pipe_f1,
            },
            "baseline": {
                "name": "Lexical deixis rules only",
                "precision": base_p_ci.rate,
                "recall": base_r_ci.rate,
                "f1": base_f1,
            },
        },
        "grounding_rate": pipe_desc_summary.mean_grounded_score,
        "gap_fit_rate": pipe_desc_summary.gap_fit_wilson.rate,
        "qa_proxy": {
            "with_descriptions": qa_sum_pipe.accuracy,
            "without_descriptions": qa_sum_without.accuracy,
            "n_questions": qa_sum_pipe.n_questions,
            "judge": f"Exact multiple-choice index match ({qa_llm.model_name}, temperature=0, no LLM judge)",
        },
        "notes": ctrl_note,
    }
    validate_evidence_json(evidence_payload)

    evidence_path = run_dir / "evidence.json"
    evidence_path.write_text(
        json.dumps(evidence_payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    published_path: Path | None = None
    if publish:
        target = Path(web_evidence_target)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(evidence_path, target)
        published_path = target

    if qa_llm_provider is None:
        release_device_memory(qa_llm)

    return EvalRunArtifacts(
        run_dir=run_dir,
        evidence_path=evidence_path,
        summary_csv_path=summary_csv_path,
        summary_json_path=summary_json_path,
        published_path=published_path,
    )
