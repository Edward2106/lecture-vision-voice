"""Typed data structures and exact JSON Schema validators mirroring web/src/types/pack.ts,
web/src/lib/packs.ts, web/src/lib/evidence.ts, and eval/annotate_guide.md.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
import math
import re
from typing import Any, Literal

import jsonschema

Placement = Literal["gap", "pause"]
DescriptionSource = Literal["ocr", "vlm", "human_edit"]
ConfidenceLabel = Literal["high", "uncertain"]
ReferentType = Literal["text", "equation", "chart", "diagram", "code", "other"]
QARequires = Literal["slide_only", "speech_only", "both"]

PACK_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")
FORBIDDEN_SEGMENT_RE = re.compile(r"[\\:%?#\x00-\x1f\x7f]")


class SchemaValidationError(ValueError):
    """Raised when a pack manifest, evidence report, gold file, or LLM payload fails validation."""


def is_safe_asset_path(value: Any) -> bool:
    """Exact Python mirror of `safeAssetPath` in `web/src/lib/packs.ts`."""
    if not isinstance(value, str) or not value:
        return False
    segments = value.split("/")
    for seg in segments:
        if (
            seg.strip() != seg
            or len(seg) == 0
            or seg in (".", "..")
            or FORBIDDEN_SEGMENT_RE.search(seg) is not None
        ):
            return False
    return True


def _is_finite_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _is_safe_nonneg_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= (2**53 - 1)


# ---------------------------------------------------------------------------
# Pipeline Stage Data Classes
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class WordTimestamp:
    word: str
    start: float
    end: float
    probability: float = 1.0


@dataclass(frozen=True)
class TranscriptSegment:
    id: int
    start: float
    end: float
    text: str
    words: list[WordTimestamp] = field(default_factory=list)


@dataclass(frozen=True)
class SilenceInterval:
    start: float
    end: float

    @property
    def duration_s(self) -> float:
        return max(0.0, self.end - self.start)


@dataclass(frozen=True)
class TranscriptResult:
    language: str
    duration_s: float
    segments: list[TranscriptSegment]
    silences: list[SilenceInterval] = field(default_factory=list)
    model_name: str = "faster-whisper:small"


@dataclass(frozen=True)
class IngestResult:
    video_path: str
    audio_wav_path: str
    frames_dir: str
    frame_paths: list[tuple[float, str]]  # (timestamp_s, frame_image_path)
    duration_s: float
    lecture_audio_path: str | None = None


@dataclass(frozen=True)
class SlideFrame:
    index: int
    t: float
    source_frame_path: str
    thumb_rel_path: str
    thumb_abs_path: str
    diff_score: float = 0.0


@dataclass(frozen=True)
class OCRBox:
    text: str
    bbox: tuple[float, float, float, float]
    confidence: float


@dataclass(frozen=True)
class SlideOCR:
    slide_index: int
    t: float
    text: str
    boxes: list[OCRBox] = field(default_factory=list)
    mean_confidence: float = 1.0
    engine: str = "noop"


@dataclass(frozen=True)
class GapCandidate:
    id: str
    t: float
    utterance: str
    matched_patterns: list[str]
    context_text: str
    slide_index: int | None
    slide_ocr_text: str
    evidence_frame_path: str | None = None
    evidence_frame_t: float | None = None


@dataclass(frozen=True)
class VerifiedGap:
    candidate: GapCandidate
    needs_visual: bool
    referent_type: ReferentType
    confidence: float
    reason: str
    status: Literal["verified", "uncertain", "rules_only"]


@dataclass(frozen=True)
class GeneratedDescription:
    gap_id: str
    t: float
    raw_text: str
    referent_type: ReferentType
    priority: Literal[1, 2]
    source: DescriptionSource
    budget_words: int
    available_silence_s: float
    vlm_facts: list[str] = field(default_factory=list)
    clipped_mid_sentence: bool = False


@dataclass(frozen=True)
class GroundingVerification:
    gap_id: str
    text: str
    checked_claims: list[str]
    supported_claims: list[str]
    unsupported_claims: list[str]
    grounded_score: float
    confidence_label: ConfidenceLabel
    dropped: bool = False


@dataclass(frozen=True)
class SynthesizedAudio:
    description_id: str
    rel_path: str | None
    abs_path: str | None
    duration_s: float
    byte_size: int


@dataclass(frozen=True)
class PlacedDescription:
    id: str
    t: float
    text: str
    audio: str | null if False else str | None
    duration_s: float
    placement: Placement
    priority: Literal[1, 2]
    source: DescriptionSource
    grounded_score: float
    confidence_label: ConfidenceLabel


# ---------------------------------------------------------------------------
# Exported Web Pack Data Classes (mirroring web/src/types/pack.ts)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class LectureMeta:
    id: str
    title: str
    lang: str
    duration_s: float
    license: str
    mock: bool = False


@dataclass(frozen=True)
class PackFiles:
    video: str
    captions: str
    audio: str | None = None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"video": self.video, "captions": self.captions}
        if self.audio is not None:
            out["audio"] = self.audio
        return out


@dataclass(frozen=True)
class PackSizes:
    video_bytes: int | None = None
    audio_bytes: int | None = None
    captions_bytes: int | None = None
    descriptions_audio_bytes: int | None = None

    def to_dict(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for key in ("video_bytes", "audio_bytes", "captions_bytes", "descriptions_audio_bytes"):
            val = getattr(self, key)
            if isinstance(val, int) and not isinstance(val, bool) and val > 0:
                out[key] = val
        return out


@dataclass(frozen=True)
class SlideEntry:
    t: float
    thumb: str
    ocr_text: str


@dataclass(frozen=True)
class TranscriptSegmentEntry:
    start: float
    end: float
    slide_index: int | None
    highlighted_terms: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class PackManifest:
    lecture: LectureMeta
    files: PackFiles
    descriptions: list[PlacedDescription]
    slides: list[SlideEntry]
    sizes: PackSizes | None = None
    transcript_segments: list[TranscriptSegmentEntry] | None = None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "lecture": asdict(self.lecture),
            "files": self.files.to_dict(),
        }
        if self.sizes is not None:
            sizes_dict = self.sizes.to_dict()
            if sizes_dict:
                out["sizes"] = sizes_dict
        out["descriptions"] = [asdict(d) for d in self.descriptions]
        out["slides"] = [
            asdict(s) for s in sorted(self.slides, key=lambda item: item.t)
        ]
        if self.transcript_segments is not None:
            out["transcript_segments"] = [asdict(ts) for ts in self.transcript_segments]
        return out


# ---------------------------------------------------------------------------
# JSON Schemas (Draft 2020-12)
# ---------------------------------------------------------------------------

PACK_MANIFEST_JSON_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "LectureSightPackManifest",
    "type": "object",
    "additionalProperties": False,
    "required": ["lecture", "files", "descriptions", "slides"],
    "properties": {
        "lecture": {
            "type": "object",
            "additionalProperties": False,
            "required": ["id", "title", "lang", "duration_s", "license", "mock"],
            "properties": {
                "id": {"type": "string", "pattern": "^[A-Za-z0-9_-]+$"},
                "title": {"type": "string", "minLength": 1},
                "lang": {"type": "string", "minLength": 1},
                "duration_s": {"type": "number", "minimum": 0},
                "license": {"type": "string", "minLength": 1},
                "mock": {"type": "boolean"},
            },
        },
        "files": {
            "type": "object",
            "additionalProperties": False,
            "required": ["video", "captions"],
            "properties": {
                "video": {"type": "string", "minLength": 1},
                "captions": {"type": "string", "minLength": 1},
                "audio": {"type": ["string", "null"]},
            },
        },
        "sizes": {
            "type": "object",
            "additionalProperties": False,
            "minProperties": 1,
            "properties": {
                "video_bytes": {"type": "integer", "exclusiveMinimum": 0},
                "audio_bytes": {"type": "integer", "exclusiveMinimum": 0},
                "captions_bytes": {"type": "integer", "exclusiveMinimum": 0},
                "descriptions_audio_bytes": {"type": "integer", "exclusiveMinimum": 0},
            },
        },
        "descriptions": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": [
                    "id",
                    "t",
                    "text",
                    "audio",
                    "duration_s",
                    "placement",
                    "priority",
                    "source",
                    "grounded_score",
                    "confidence_label",
                ],
                "properties": {
                    "id": {"type": "string", "minLength": 1},
                    "t": {"type": "number", "minimum": 0},
                    "text": {"type": "string", "minLength": 1},
                    "audio": {"type": ["string", "null"]},
                    "duration_s": {"type": "number", "exclusiveMinimum": 0},
                    "placement": {"type": "string", "enum": ["gap", "pause"]},
                    "priority": {"type": "integer", "enum": [1, 2]},
                    "source": {"type": "string", "enum": ["ocr", "vlm", "human_edit"]},
                    "grounded_score": {"type": "number", "minimum": 0, "maximum": 1},
                    "confidence_label": {"type": "string", "enum": ["high", "uncertain"]},
                },
            },
        },
        "slides": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["t", "thumb", "ocr_text"],
                "properties": {
                    "t": {"type": "number", "minimum": 0},
                    "thumb": {"type": "string"},
                    "ocr_text": {"type": "string"},
                },
            },
        },
        "transcript_segments": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["start", "end", "slide_index", "highlighted_terms"],
                "properties": {
                    "start": {"type": "number", "minimum": 0},
                    "end": {"type": "number", "minimum": 0},
                    "slide_index": {"type": ["integer", "null"], "minimum": 0},
                    "highlighted_terms": {
                        "type": "array",
                        "items": {"type": "string", "minLength": 1},
                    },
                },
            },
        },
    },
}

EVIDENCE_JSON_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "LectureSightEvidenceReportV1",
    "type": "object",
    "additionalProperties": False,
    "required": [
        "schema_version",
        "n_clips",
        "n_gold_items",
        "detection",
        "grounding_rate",
        "gap_fit_rate",
        "qa_proxy",
    ],
    "properties": {
        "schema_version": {"const": 1},
        "generated_at": {"type": "string", "minLength": 1},
        "n_clips": {"type": "integer", "minimum": 0},
        "n_gold_items": {"type": "integer", "minimum": 0},
        "detection": {
            "type": "object",
            "additionalProperties": False,
            "required": ["pipeline", "baseline"],
            "properties": {
                "pipeline": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["precision", "recall", "f1"],
                    "properties": {
                        "precision": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                        "recall": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                        "f1": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                    },
                },
                "baseline": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["precision", "recall", "f1"],
                    "properties": {
                        "name": {"type": "string", "minLength": 1},
                        "precision": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                        "recall": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                        "f1": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                    },
                },
            },
        },
        "grounding_rate": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
        "gap_fit_rate": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
        "qa_proxy": {
            "type": "object",
            "additionalProperties": False,
            "required": ["with_descriptions", "without_descriptions"],
            "properties": {
                "with_descriptions": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                "without_descriptions": {"type": ["number", "null"], "minimum": 0, "maximum": 1},
                "n_questions": {"type": "integer", "minimum": 0},
                "judge": {"type": "string", "minLength": 1},
            },
        },
        "notes": {"type": "string", "minLength": 1},
    },
}

LLM_VERIFIER_JSON_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "GapVerifierResponse",
    "type": "object",
    "additionalProperties": False,
    "required": ["needs_visual", "referent_type", "confidence", "reason"],
    "properties": {
        "needs_visual": {"type": "boolean"},
        "referent_type": {
            "type": "string",
            "enum": ["text", "equation", "chart", "diagram", "code", "other"],
        },
        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
        "reason": {"type": "string"},
    },
}

GOLD_CLIP_JSON_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "LectureSightGoldClipAnnotation",
    "type": "object",
    "additionalProperties": False,
    "required": ["clip_id", "annotator", "visual_moments", "qa_items"],
    "properties": {
        "template": {"type": "boolean"},
        "clip_id": {"type": "string", "pattern": "^[A-Za-z0-9_-]+$"},
        "video_path": {"type": "string"},
        "pack_dir": {"type": "string"},
        "duration_s": {"type": "number", "exclusiveMinimum": 0},
        "lang": {"type": "string", "minLength": 1},
        "annotator": {"type": "string", "minLength": 1},
        "notes": {"type": "string"},
        "reference_transcript": {"type": "string"},
        "reference_terms": {
            "type": "array",
            "items": {"type": "string", "minLength": 1},
        },
        "visual_moments": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["t_start", "t_end", "referent_type", "note"],
                "properties": {
                    "t_start": {"type": "number", "minimum": 0},
                    "t_end": {"type": "number", "minimum": 0},
                    "referent_type": {
                        "type": "string",
                        "enum": ["text", "equation", "chart", "diagram", "code", "other"],
                    },
                    "note": {"type": "string", "minLength": 1},
                    "reference_description": {"type": "string"},
                },
            },
        },
        "qa_items": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["question", "options", "answer_index", "requires", "t"],
                "properties": {
                    "question": {"type": "string", "minLength": 1},
                    "options": {
                        "type": "array",
                        "minItems": 2,
                        "maxItems": 6,
                        "items": {"type": "string", "minLength": 1},
                    },
                    "answer_index": {"type": "integer", "minimum": 0},
                    "requires": {
                        "type": "string",
                        "enum": ["slide_only", "speech_only", "both"],
                    },
                    "t": {"type": "number", "minimum": 0},
                },
            },
        },
    },
}


def _check_no_nan_inf(obj: Any, path: str = "$") -> None:
    if isinstance(obj, float) and not math.isfinite(obj):
        raise SchemaValidationError(f"Non-finite number at {path}: {obj!r}")
    if isinstance(obj, dict):
        for k, v in obj.items():
            _check_no_nan_inf(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            _check_no_nan_inf(item, f"{path}[{idx}]")


def validate_pack_manifest(data: dict[str, Any]) -> None:
    """Validates `data` against both JSON Schema and every path/uniqueness check in `packs.ts`."""
    _check_no_nan_inf(data)
    try:
        jsonschema.validate(instance=data, schema=PACK_MANIFEST_JSON_SCHEMA)
    except jsonschema.ValidationError as exc:
        raise SchemaValidationError(f"Manifest JSON Schema violation: {exc.message}") from exc

    files = data["files"]
    video = files["video"]
    captions = files["captions"]
    if not is_safe_asset_path(video):
        raise SchemaValidationError(f"Unsafe files.video path: {video!r}")
    if not is_safe_asset_path(captions):
        raise SchemaValidationError(f"Unsafe files.captions path: {captions!r}")
    if video == captions:
        raise SchemaValidationError("files.video and files.captions must not be identical.")

    audio = files.get("audio")
    if audio is not None:
        if not is_safe_asset_path(audio):
            raise SchemaValidationError(f"Unsafe files.audio path: {audio!r}")
        if audio == video:
            raise SchemaValidationError("files.audio must not equal files.video.")

    seen_ids: set[str] = set()
    for idx, desc in enumerate(data["descriptions"]):
        if desc["id"] in seen_ids:
            raise SchemaValidationError(f"Duplicate description id {desc['id']!r} at index {idx}.")
        seen_ids.add(desc["id"])
        d_audio = desc["audio"]
        if d_audio is not None:
            if not is_safe_asset_path(d_audio):
                raise SchemaValidationError(f"Unsafe description audio path at index {idx}: {d_audio!r}")
            if d_audio == video:
                raise SchemaValidationError(f"Description audio at index {idx} equals files.video.")

    for idx, slide in enumerate(data["slides"]):
        thumb = slide["thumb"]
        if thumb != "":
            if not is_safe_asset_path(thumb):
                raise SchemaValidationError(f"Unsafe slide thumb path at index {idx}: {thumb!r}")
            if thumb == video:
                raise SchemaValidationError(f"Slide thumb at index {idx} equals files.video.")

    n_slides = len(data["slides"])
    for idx, seg in enumerate(data.get("transcript_segments") or []):
        if seg["end"] < seg["start"]:
            raise SchemaValidationError(
                f"transcript_segments[{idx}] has end ({seg['end']}) < start ({seg['start']})."
            )
        s_idx = seg["slide_index"]
        if s_idx is not None and (s_idx < 0 or s_idx >= n_slides):
            raise SchemaValidationError(
                f"transcript_segments[{idx}] slide_index ({s_idx}) out of bounds for {n_slides} slides."
            )


def validate_evidence_json(data: dict[str, Any]) -> None:
    """Validates `data` against exact `evidence.json` v1 rules in `web/src/lib/evidence.ts`."""
    _check_no_nan_inf(data)
    try:
        jsonschema.validate(instance=data, schema=EVIDENCE_JSON_SCHEMA)
    except jsonschema.ValidationError as exc:
        raise SchemaValidationError(f"Evidence JSON Schema violation: {exc.message}") from exc

    if not _is_safe_nonneg_int(data["n_clips"]) or not _is_safe_nonneg_int(data["n_gold_items"]):
        raise SchemaValidationError("n_clips and n_gold_items must be safe non-negative integers.")
    if "n_questions" in data.get("qa_proxy", {}) and not _is_safe_nonneg_int(
        data["qa_proxy"]["n_questions"]
    ):
        raise SchemaValidationError("qa_proxy.n_questions must be a safe non-negative integer.")

    usable_values = [
        data["n_clips"],
        data["n_gold_items"],
        data["detection"]["pipeline"]["precision"],
        data["detection"]["pipeline"]["recall"],
        data["detection"]["pipeline"]["f1"],
        data["detection"]["baseline"]["precision"],
        data["detection"]["baseline"]["recall"],
        data["detection"]["baseline"]["f1"],
        data["grounding_rate"],
        data["gap_fit_rate"],
        data["qa_proxy"]["with_descriptions"],
        data["qa_proxy"]["without_descriptions"],
    ]
    if not any(v is not None for v in usable_values):
        raise SchemaValidationError("Evidence report contains no usable count or rate values.")


def validate_verifier_json(data: Any) -> dict[str, Any]:
    """Validates Stage B LLM verifier output against `LLM_VERIFIER_JSON_SCHEMA`."""
    if not isinstance(data, dict):
        raise SchemaValidationError("Verifier response must be a JSON object.")
    _check_no_nan_inf(data)
    try:
        jsonschema.validate(instance=data, schema=LLM_VERIFIER_JSON_SCHEMA)
    except jsonschema.ValidationError as exc:
        raise SchemaValidationError(f"Verifier JSON Schema violation: {exc.message}") from exc
    return data
