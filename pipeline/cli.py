"""Command-line interface (`python -m pipeline ...`)."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

from eval.caption_eval import run_caption_evaluation
from eval.gold_validator import (
    EmptyGoldSetError,
    MissingReferenceTranscriptError,
    load_gold_file,
    load_real_gold_directory,
)
from eval.runner import run_evaluation
from pipeline.config import load_config
from pipeline.orchestrator import build_lecture_pack
from pipeline.schemas import SchemaValidationError


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m pipeline",
        description="LectureSight offline pack-generation pipeline and evaluation suite.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # 1. `build`
    p_build = sub.add_parser("build", help="Turn a lecture video into a static LectureSight pack.")
    p_build.add_argument("video", help="Path to source lecture video (.mp4/.mkv/.webm)")
    p_build.add_argument("--out", required=True, help="Output pack directory (e.g. packs_out/lec01)")
    p_build.add_argument("--config", default=None, help="Path to YAML configuration file")
    p_build.add_argument("--pack-id", default=None, help="Override pack ID (defaults to --out folder name)")
    p_build.add_argument("--title", default=None, help="Human-readable lecture title")
    p_build.add_argument("--license", default=None, dest="license_str", help="Lecture media license string")
    p_build.add_argument(
        "--copy-video",
        action="store_true",
        help="Copy source video into output pack directory (off by default to avoid duplicating large media)",
    )

    # 2. `eval`
    p_eval = sub.add_parser("eval", help="Evaluate built packs against human gold annotations.")
    p_eval.add_argument("--config", default=None, help="Path to YAML configuration file")
    p_eval.add_argument("--gold-dir", default=None, help="Directory of human gold JSON files (default: eval/gold)")
    p_eval.add_argument("--packs-dir", default=None, help="Parent directory containing built <clip_id>/ packs")
    p_eval.add_argument("--results-dir", default=None, help="Output root directory (default: eval/results)")
    p_eval.add_argument("--run-id", default=None, help="Optional explicit run identifier")
    p_eval.add_argument(
        "--publish",
        action="store_true",
        help="Copy validated evidence.json to web/public/packs/evidence.json",
    )

    # 3. `validate-gold`
    p_vgold = sub.add_parser("validate-gold", help="Validate one gold JSON file or a gold directory.")
    p_vgold.add_argument("target", help="Gold JSON file or directory")

    # 4. `caption-eval`
    p_ceval = sub.add_parser(
        "caption-eval",
        help="Evaluate caption WER and reference-term recall with vs. without slide-OCR biasing.",
    )
    p_ceval.add_argument("--config", default=None, help="Path to YAML configuration file")
    p_ceval.add_argument("--gold-dir", default=None, help="Directory of human gold JSON files (default: eval/gold)")
    p_ceval.add_argument("--unbiased-packs-dir", required=True, help="Directory of packs built with biasing OFF")
    p_ceval.add_argument("--biased-packs-dir", required=True, help="Directory of packs built with biasing ON")
    p_ceval.add_argument("--results-dir", default=None, help="Output root directory (default: eval/results)")
    p_ceval.add_argument("--run-id", default=None, help="Optional explicit run identifier")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    try:
        if args.command == "build":
            cfg = load_config(args.config)
            artifacts = build_lecture_pack(
                args.video,
                args.out,
                cfg,
                pack_id=args.pack_id,
                title=args.title,
                license_str=args.license_str,
                copy_video=True if args.copy_video else None,
            )
            m = artifacts.manifest
            print(
                f"Built pack '{m.lecture.id}' at {artifacts.out_dir} "
                f"({len(m.slides)} slides, {len(m.descriptions)} descriptions; run log: {artifacts.run_dir})"
            )
            return 0

        if args.command == "eval":
            cfg = load_config(args.config)
            res = run_evaluation(
                cfg,
                gold_dir=args.gold_dir,
                packs_dir=args.packs_dir,
                results_root=args.results_dir,
                run_id=args.run_id,
                publish=bool(args.publish),
            )
            print(f"Evaluation complete: {res.run_dir}")
            print(f"  Summary CSV : {res.summary_csv_path}")
            print(f"  Evidence    : {res.evidence_path}")
            if res.published_path:
                print(f"  Published   : {res.published_path}")
            return 0

        if args.command == "validate-gold":
            target = Path(args.target)
            if target.is_file():
                clip = load_gold_file(target)
                print(
                    f"Valid gold file '{clip.clip_id}' (template={clip.is_template}, "
                    f"{len(clip.visual_moments)} visual moments, {len(clip.qa_items)} QA items)."
                )
            else:
                clips = load_real_gold_directory(target)
                print(f"Valid gold directory '{target}' ({len(clips)} non-empty real clip(s)).")
            return 0

        if args.command == "caption-eval":
            cfg = load_config(args.config)
            cres = run_caption_evaluation(
                cfg,
                gold_dir=args.gold_dir,
                unbiased_packs_dir=args.unbiased_packs_dir,
                biased_packs_dir=args.biased_packs_dir,
                results_root=args.results_dir,
                run_id=args.run_id,
            )
            print(f"Caption evaluation complete ({cres.verdict}): {cres.verdict_message}")
            print(f"  Summary CSV : {cres.summary_csv_path}")
            print(f"  Summary JSON: {cres.summary_json_path}")
            return 0

    except (
        EmptyGoldSetError,
        MissingReferenceTranscriptError,
        SchemaValidationError,
        FileNotFoundError,
        RuntimeError,
        ValueError,
    ) as exc:
        print(f"[LectureSight pipeline error] {exc}", file=sys.stderr)
        return 2

    return 0
