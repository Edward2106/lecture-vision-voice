"""Static LectureSight pack exporter (`manifest.json`, `captions.vtt`, `audio/`, `slides/`,
optional `lecture-audio.wav`, optional `video.mp4` copy) with strict JSON Schema validation.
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
    validate_pack_manifest,
)
from pipeline.vtt import write_vtt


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
    elif source_video_path is not None and source_video_path.is_file() and source_video_path.stat().st_size > 0:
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

    # 1. Write WebVTT captions
    captions_rel = exp_cfg.captions_filename
    write_vtt(list(segments), pack_path / captions_rel, config=vtt_config)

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

    # 4. Assemble slide entries
    ocr_by_idx = {o.slide_index: o.text for o in slide_ocrs}
    slide_entries = [
        SlideEntry(
            t=round(float(s.t), 3),
            thumb=s.thumb_rel_path,
            ocr_text=ocr_by_idx.get(s.index, ""),
        )
        for s in slides
    ]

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
    )

    manifest_dict = manifest.to_dict()
    validate_pack_manifest(manifest_dict)

    manifest_path = pack_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest_dict, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    # Re-read from disk and validate again to guarantee UTF-8 round-trip integrity
    reloaded = json.loads(manifest_path.read_text(encoding="utf-8"))
    validate_pack_manifest(reloaded)
    return manifest
