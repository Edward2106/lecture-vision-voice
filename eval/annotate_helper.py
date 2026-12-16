"""CLI & notebook helper to assist human gold annotation by listing WebVTT / ASR transcript
segments with timestamps and creating an empty validated gold annotation skeleton.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re

_VTT_TIMING_RE = re.compile(
    r"^(?:(\d+):)?([0-5]\d):([0-5]\d)\.(\d{3})\s*-->\s*(?:(\d+):)?([0-5]\d):([0-5]\d)\.(\d{3})"
)


def _to_sec(h: str | None, m: str, s: str, ms: str) -> float:
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def parse_vtt_cues_simple(vtt_path: str | Path) -> list[tuple[float, float, str]]:
    text = Path(vtt_path).read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    blocks = re.split(r"\n[ \t]*\n+", text)
    cues: list[tuple[float, float, str]] = []
    for block in blocks:
        lines = [ln.strip() for ln in block.strip().split("\n") if ln.strip()]
        if not lines or lines[0].startswith(("WEBVTT", "NOTE", "STYLE", "REGION")):
            continue
        timing_idx = 0 if "-->" in lines[0] else (1 if len(lines) > 1 and "-->" in lines[1] else -1)
        if timing_idx < 0:
            continue
        m = _VTT_TIMING_RE.match(lines[timing_idx])
        if not m:
            continue
        start = _to_sec(m.group(1), m.group(2), m.group(3), m.group(4))
        end = _to_sec(m.group(5), m.group(6), m.group(7), m.group(8))
        body = " ".join(lines[timing_idx + 1 :]).strip()
        if body:
            cues.append((round(start, 3), round(end, 3), body))
    return cues


def format_transcript_listing(vtt_path: str | Path) -> str:
    cues = parse_vtt_cues_simple(vtt_path)
    out = [f"Transcript cues from {vtt_path} ({len(cues)} cues):", "-" * 72]
    for idx, (start, end, body) in enumerate(cues, start=1):
        out.append(f"[{idx:03d}] {start:8.2f}s -> {end:8.2f}s | {body}")
    return "\n".join(out)


def write_empty_gold_skeleton(
    out_path: str | Path,
    *,
    clip_id: str,
    annotator: str = "[YOUR FULL NAME]",
    lang: str = "en",
) -> Path:
    payload = {
        "template": False,
        "clip_id": clip_id,
        "annotator": annotator,
        "lang": lang,
        "notes": "Fill visual_moments and qa_items while watching the clip; see eval/annotate_guide.md.",
        "visual_moments": [],
        "qa_items": [],
    }
    dst = Path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return dst


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="List timestamped VTT cues and optionally initialize an empty gold JSON file."
    )
    parser.add_argument("vtt", help="Path to captions.vtt file")
    parser.add_argument("--clip-id", help="Clip identifier ([A-Za-z0-9_-]+) if writing a skeleton")
    parser.add_argument("--out", help="Output gold JSON path (e.g., eval/gold/clip01.json)")
    parser.add_argument("--annotator", default="[YOUR FULL NAME]", help="Human annotator name")
    args = parser.parse_args(argv)

    print(format_transcript_listing(args.vtt))
    if args.out:
        if not args.clip_id:
            parser.error("--clip-id is required when --out is specified.")
        written = write_empty_gold_skeleton(
            args.out, clip_id=args.clip_id, annotator=args.annotator
        )
        print(f"\nWrote empty gold skeleton to {written}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
