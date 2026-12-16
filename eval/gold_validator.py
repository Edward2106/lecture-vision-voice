"""Validator and loader for human-annotated gold evaluation files (`eval/gold/<clip-id>.json`)."""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any

from pipeline.schemas import (
    GOLD_CLIP_JSON_SCHEMA,
    QARequires,
    ReferentType,
    SchemaValidationError,
)
import jsonschema


class EmptyGoldSetError(RuntimeError):
    """Raised when evaluation is invoked without any non-empty, non-template gold annotations."""


class MissingReferenceTranscriptError(RuntimeError):
    """Raised when caption evaluation is invoked without human reference transcripts in gold files."""


@dataclass(frozen=True)
class GoldVisualMoment:
    t_start: float
    t_end: float
    referent_type: ReferentType
    note: str
    reference_description: str | None = None

    @property
    def midpoint_s(self) -> float:
        return 0.5 * (self.t_start + self.t_end)


@dataclass(frozen=True)
class GoldQAItem:
    question: str
    options: list[str]
    answer_index: int
    requires: QARequires
    t: float


@dataclass(frozen=True)
class GoldClip:
    clip_id: str
    annotator: str
    visual_moments: list[GoldVisualMoment]
    qa_items: list[GoldQAItem]
    video_path: str | None = None
    pack_dir: str | None = None
    duration_s: float | None = None
    lang: str = "en"
    notes: str = ""
    is_template: bool = False
    reference_transcript: str | None = None
    reference_terms: list[str] | None = None


def validate_gold_clip_dict(data: Any, source_name: str = "<memory>") -> GoldClip:
    if not isinstance(data, dict):
        raise SchemaValidationError(f"{source_name}: expected a JSON object.")
    try:
        jsonschema.validate(instance=data, schema=GOLD_CLIP_JSON_SCHEMA)
    except jsonschema.ValidationError as exc:
        raise SchemaValidationError(f"{source_name}: {exc.message}") from exc

    moments: list[GoldVisualMoment] = []
    for idx, m in enumerate(data["visual_moments"]):
        t_start = float(m["t_start"])
        t_end = float(m["t_end"])
        if t_end < t_start:
            raise SchemaValidationError(
                f"{source_name}: visual_moments[{idx}] has t_end ({t_end}) < t_start ({t_start})."
            )
        moments.append(
            GoldVisualMoment(
                t_start=t_start,
                t_end=t_end,
                referent_type=m["referent_type"],
                note=str(m["note"]).strip(),
                reference_description=(
                    str(m["reference_description"]).strip()
                    if m.get("reference_description")
                    else None
                ),
            )
        )

    qa_items: list[GoldQAItem] = []
    for idx, q in enumerate(data["qa_items"]):
        options = [str(opt).strip() for opt in q["options"]]
        ans = int(q["answer_index"])
        if ans < 0 or ans >= len(options):
            raise SchemaValidationError(
                f"{source_name}: qa_items[{idx}] answer_index ({ans}) out of range for {len(options)} options."
            )
        qa_items.append(
            GoldQAItem(
                question=str(q["question"]).strip(),
                options=options,
                answer_index=ans,
                requires=q["requires"],
                t=float(q["t"]),
            )
        )

    ref_tx = str(data["reference_transcript"]).strip() if data.get("reference_transcript") else None
    raw_ref_terms = data.get("reference_terms")
    ref_terms = (
        [str(t).strip() for t in raw_ref_terms if str(t).strip()]
        if isinstance(raw_ref_terms, list)
        else None
    )

    return GoldClip(
        clip_id=str(data["clip_id"]),
        annotator=str(data["annotator"]).strip(),
        visual_moments=moments,
        qa_items=qa_items,
        video_path=str(data["video_path"]) if data.get("video_path") else None,
        pack_dir=str(data["pack_dir"]) if data.get("pack_dir") else None,
        duration_s=float(data["duration_s"]) if data.get("duration_s") is not None else None,
        lang=str(data.get("lang", "en")),
        notes=str(data.get("notes", "")),
        is_template=bool(data.get("template", False)),
        reference_transcript=ref_tx,
        reference_terms=ref_terms,
    )


def load_gold_file(path: str | Path) -> GoldClip:
    p = Path(path)
    raw = json.loads(p.read_text(encoding="utf-8"))
    return validate_gold_clip_dict(raw, source_name=str(p))


def load_real_gold_directory(gold_dir: str | Path) -> list[GoldClip]:
    """Loads all non-template gold JSON files in `gold_dir` and refuses if none contain real items."""
    gdir = Path(gold_dir)
    if not gdir.is_dir():
        raise EmptyGoldSetError(
            f"Gold annotations directory does not exist: {gdir}. "
            "Annotate real lecture clips per eval/annotate_guide.md before running evaluation."
        )

    clips: list[GoldClip] = []
    for file_path in sorted(gdir.glob("*.json")):
        clip = load_gold_file(file_path)
        if clip.is_template:
            continue
        if not clip.visual_moments and not clip.qa_items:
            continue
        clips.append(clip)

    if not clips:
        raise EmptyGoldSetError(
            f"No non-empty, non-template gold annotations found in {gdir}. "
            "Refusing to compute metrics or write evidence.json from empty/template data."
        )

    total_moments = sum(len(c.visual_moments) for c in clips)
    if total_moments == 0:
        raise EmptyGoldSetError(
            f"Loaded {len(clips)} gold file(s) from {gdir}, but total visual_moments is 0. "
            "Add human-annotated visual_moments before generating evidence.json."
        )
    return clips


def load_gold_with_reference_transcripts(gold_dir: str | Path) -> list[GoldClip]:
    """Loads non-template gold files that contain a non-empty human `reference_transcript`.
    Refuses loudly if zero such clips exist.
    """
    gdir = Path(gold_dir)
    if not gdir.is_dir():
        raise MissingReferenceTranscriptError(
            f"Gold annotations directory does not exist: {gdir}."
        )
    clips: list[GoldClip] = []
    for file_path in sorted(gdir.glob("*.json")):
        clip = load_gold_file(file_path)
        if clip.is_template:
            continue
        if clip.reference_transcript:
            clips.append(clip)
    if not clips:
        raise MissingReferenceTranscriptError(
            f"No non-template gold files with a non-empty 'reference_transcript' found in {gdir}. "
            "Refusing to compute caption WER or term recall without human reference transcripts."
        )
    return clips
