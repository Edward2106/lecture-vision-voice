"""Static LectureSight pack exporter (`manifest.json`, `captions.vtt`, `audio/`, `slides/`,
optional `lecture-audio.wav`, optional `video.mp4` copy, and optional slide-linked
`transcript_segments`) with strict JSON Schema validation.
"""

from __future__ import annotations

import json
from pathlib import Path
import shutil
from typing import Sequence

from pipeline.config import ExportConfig, IngestConfig, VTTConfig
from pipeline.schemas import (
    PACK_ID_RE,
    LectureMeta,
    PackFiles,
    PackManifest,
    PackSizes,
    PlacedDescription,
    SchemaValidationError,
    SlideEntry,
    SlideFrame,
    SlideOCR,
    TranscriptSegment,
    TranscriptSegmentEntry,
    validate_pack_manifest,
)
from pipeline.terms import TermBiasConfig, extract_domain_terms_from_texts, find_terms_in_segment
from pipeline.vtt import FormattedCue, format_caption_cues, write_vtt


def _active_sorted_slide_index(sorted_slides: Sequence[SlideEntry], t: float) -> int | None:
    best_idx: int | None = None
    best_t = float("-inf")
    for idx, s in enumerate(sorted_slides):
        if s.t <= t and s.t >= best_t:
            best_t = s.t
            best_idx = idx
    return best_idx


def build_transcript_segment_entries(
    cues: Sequence[FormattedCue],
    sorted_slides: Sequence[SlideEntry],
    term_config: TermBiasConfig | None = None,
) -> list[TranscriptSegmentEntry]:
    """Links each formatted WebVTT cue to its active slide index (`0..len(slides)-1` or `None`)
    and identifies slide-OCR domain terms appearing in that cue for UI highlighting.
    """
    all_slide_terms = extract_domain_terms_from_texts(
        [s.ocr_text for s in sorted_slides], config=term_config
    )
    per_slide_terms: list[list[str]] = [
        extract_domain_terms_from_texts([s.ocr_text], config=term_config) for s in sorted_slides
    ]

    entries: list[TranscriptSegmentEntry] = []
    for cue in cues:
        s_idx = _active_sorted_slide_index(sorted_slides, cue.start)
        # Prefer terms from the active slide, unioned with global slide deck terms
        candidate_pool: list[str] = []
        if s_idx is not None and 0 <= s_idx < len(per_slide_terms):
            candidate_pool.extend(per_slide_terms[s_idx])
        candidate_pool.extend(all_slide_terms)
        highlighted = find_terms_in_segment(cue.text, candidate_pool)
        entries.append(
            TranscriptSegmentEntry(
                start=cue.start,
                end=cue.end,
                slide_index=s_idx,
                highlighted_terms=highlighted,
            )
        )
    return entries


def compute_real_pack_sizes(
    out_dir: Path,
    *,
    source_video_path: Path | None,
    video_rel: str,
    captions_rel: str,
    audio_rel: str | None,
    descriptions: Sequence[PlacedDescription],
) -> PackSizes:
    copied_video = out_dir / video_rel
    video_bytes: int | None = None
    if copied_video.is_file() and copied_video.stat().st_size > 0:
        video_bytes = copied_video.stat().st_size
    elif (
        source_video_path is not None
        and source_video_path.is_file()
        and source_video_path.stat().st_size > 0
    ):
        video_bytes = source_video_path.stat().st_size

    audio_bytes: int | None = None
    if audio_rel is not None:
        af = out_dir / audio_rel
        if af.is_file() and af.stat().st_size > 0:
            audio_bytes = af.stat().st_size

    cap_file = out_dir / captions_rel
    captions_bytes = (
        cap_file.stat().st_size if cap_file.is_file() and cap_file.stat().st_size > 0 else None
    )

    total_desc_audio = 0
    for d in descriptions:
        if d.audio is not None:
            df = out_dir / d.audio
            if df.is_file():
                total_desc_audio += df.stat().st_size
    descriptions_audio_bytes = total_desc_audio if total_desc_audio > 0 else None

    return PackSizes(
        video_bytes=video_bytes,
        audio_bytes=audio_bytes,
        captions_bytes=captions_bytes,
        descriptions_audio_bytes=descriptions_audio_bytes,
    )


def export_pack(
    out_dir: str | Path,
    *,
    pack_id: str,
    title: str,
    lang: str,
    duration_s: float,
    license_str: str,
    segments: Sequence[TranscriptSegment],
    slides: Sequence[SlideFrame],
    slide_ocrs: Sequence[SlideOCR],
    descriptions: Sequence[PlacedDescription],
    source_video_path: str | Path | None = None,
    extracted_lecture_audio_path: str | Path | None = None,
    export_config: ExportConfig | None = None,
    ingest_config: IngestConfig | None = None,
    vtt_config: VTTConfig | None = None,
    copy_video_override: bool | None = None,
    mock: bool = False,
    term_bias_config: TermBiasConfig | None = None,
) -> PackManifest:
    """Writes all pack artifacts into `out_dir` and validates `manifest.json` loudly against schema."""
    if not PACK_ID_RE.match(pack_id):
        raise SchemaValidationError(
            f"Invalid pack_id {pack_id!r}: must match ^[A-Za-z0-9_-]+$ for web/src/lib/packs.ts."
        )

    exp_cfg = export_config or ExportConfig()
    ing_cfg = ingest_config or IngestConfig()
    pack_path = Path(out_dir)
    pack_path.mkdir(parents=True, exist_ok=True)

    # 1. Format and write D/HoH-compliant WebVTT captions
    captions_rel = exp_cfg.captions_filename
    formatted_cues = format_caption_cues(list(segments), config=vtt_config)
    write_vtt(
        list(segments),
        pack_path / captions_rel,
        config=vtt_config,
        preformatted_cues=formatted_cues,
    )

    # 2. Optionally copy audio-only lecture recording (`files.audio`)
    audio_rel: str | None = None
    if ing_cfg.export_lecture_audio and extracted_lecture_audio_path is not None:
        src_aud = Path(extracted_lecture_audio_path)
        if src_aud.is_file():
            audio_rel = ing_cfg.lecture_audio_filename
            dst_aud = pack_path / audio_rel
            if src_aud.resolve() != dst_aud.resolve():
                shutil.copy2(src_aud, dst_aud)

    # 3. Copy source video ONLY if explicitly requested via flag/config
    should_copy_video = (
        copy_video_override if copy_video_override is not None else exp_cfg.copy_video
    )
    src_vid = Path(source_video_path) if source_video_path is not None else None
    video_rel = exp_cfg.video_filename
    if should_copy_video:
        if src_vid is None or not src_vid.is_file():
            raise FileNotFoundError(
                f"--copy-video was requested, but source video does not exist: {src_vid}"
            )
        dst_vid = pack_path / video_rel
        if src_vid.resolve() != dst_vid.resolve():
            shutil.copy2(src_vid, dst_vid)

    # 4. Assemble sorted slide entries & slide-linked transcript segment metadata
    ocr_by_idx = {o.slide_index: o.text for o in slide_ocrs}
    slide_entries = sorted(
        [
            SlideEntry(
                t=round(float(s.t), 3),
                thumb=s.thumb_rel_path,
                ocr_text=ocr_by_idx.get(s.index, ""),
            )
            for s in slides
        ],
        key=lambda item: item.t,
    )
    transcript_segments = build_transcript_segment_entries(
        formatted_cues, slide_entries, term_config=term_bias_config
    )

    # 5. Compute positive file byte sizes
    sizes = compute_real_pack_sizes(
        pack_path,
        source_video_path=src_vid,
        video_rel=video_rel,
        captions_rel=captions_rel,
        audio_rel=audio_rel,
        descriptions=descriptions,
    )

    manifest = PackManifest(
        lecture=LectureMeta(
            id=pack_id,
            title=title,
            lang=lang,
            duration_s=round(float(duration_s), 3),
            license=license_str or exp_cfg.default_license,
            mock=bool(mock),
        ),
        files=PackFiles(video=video_rel, captions=captions_rel, audio=audio_rel),
        sizes=sizes,
        descriptions=list(descriptions),
        slides=slide_entries,
        transcript_segments=transcript_segments,
    )

    manifest_dict = manifest.to_dict()
    validate_pack_manifest(manifest_dict)

    manifest_path = pack_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest_dict, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    reloaded = json.loads(manifest_path.read_text(encoding="utf-8"))
    validate_pack_manifest(reloaded)
    return manifest
