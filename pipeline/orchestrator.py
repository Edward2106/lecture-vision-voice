"""End-to-end offline pack build orchestrator with injectable stage providers for testing.
Runs slide detection & OCR before ASR so slide-derived domain terms can optionally bias
`faster-whisper` (`hotwords` / `initial_prompt`, disabled by default).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
import random

import numpy as np

from pipeline.asr import ASRProvider, FasterWhisperASR, invoke_asr_provider
from pipeline.cache import DiskCache
from pipeline.colab_runtime import release_device_memory
from pipeline.config import PipelineConfig, save_run_metadata
from pipeline.describe import generate_descriptions
from pipeline.export_pack import export_pack
from pipeline.gap_detector import detect_candidates_stage_a, verify_visual_candidates
from pipeline.ingest import ingest_video
from pipeline.llm import LLMProvider, VLMProvider, create_llm_provider, create_vlm_provider
from pipeline.ocr import OCRProvider, attach_candidate_frames, create_ocr_engine, run_ocr_on_slides
from pipeline.placement import place_descriptions
from pipeline.schemas import IngestResult, PackManifest, SynthesizedAudio
from pipeline.slides import detect_slides
from pipeline.terms import extract_slide_terms
from pipeline.tts import TTSProvider, create_tts_provider
from pipeline.verify import verify_all_descriptions


@dataclass(frozen=True)
class BuildArtifacts:
    manifest: PackManifest
    out_dir: Path
    run_dir: Path
    extracted_slide_terms: list[str]


def build_lecture_pack(
    video_path: str | Path | None,
    out_dir: str | Path,
    config: PipelineConfig | None = None,
    *,
    pack_id: str | None = None,
    title: str | None = None,
    license_str: str | None = None,
    copy_video: bool | None = None,
    mock: bool = False,
    run_id: str | None = None,
    pre_ingested: IngestResult | None = None,
    asr_provider: ASRProvider | None = None,
    ocr_provider: OCRProvider | None = None,
    llm_provider: LLMProvider | None = None,
    vlm_provider: VLMProvider | None = None,
    tts_provider: TTSProvider | None = None,
) -> BuildArtifacts:
    """Runs all offline pipeline stages (ingest -> slides & OCR -> term extraction -> ASR -> gap detect -> describe -> verify -> TTS -> place -> export)."""
    cfg = config or PipelineConfig()
    random.seed(cfg.seed)
    np.random.seed(cfg.seed)

    out_path = Path(out_dir)
    resolved_id = pack_id or out_path.name
    resolved_title = title or resolved_id.replace("-", " ").replace("_", " ").title()
    resolved_license = license_str or cfg.export.default_license

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    rid = run_id or f"build_{resolved_id}_{stamp}"
    run_dir = Path(cfg.runs_dir) / rid
    run_dir.mkdir(parents=True, exist_ok=True)

    cache = DiskCache(cfg.cache_dir, enabled=cfg.cache_enabled)
    llm_log_dir = run_dir / "llm_logs"

    # Stage 1: Ingest
    if pre_ingested is not None:
        ingested = pre_ingested
    else:
        if video_path is None:
            raise ValueError("video_path is required when pre_ingested is not provided.")
        ingested = ingest_video(video_path, run_dir / "work", cfg.ingest)

    # Stage 2 & 3: Slides & OCR (run prior to ASR so slide terms are available for optional ASR biasing)
    slides = detect_slides(
        ingested.frame_paths,
        out_path,
        cfg.slides,
        video_path=ingested.video_path,
    )
    ocr = ocr_provider or create_ocr_engine(cfg.ocr)
    slide_ocrs = run_ocr_on_slides(slides, ocr)
    if ocr_provider is None:
        release_device_memory(ocr)
    slide_terms = extract_slide_terms(slide_ocrs, cfg.asr.biasing)

    save_run_metadata(
        run_dir,
        cfg,
        extra={
            "pack_id": resolved_id,
            "out_dir": str(out_path),
            "asr_biasing_enabled": cfg.asr.biasing.enabled,
            "extracted_slide_terms_count": len(slide_terms),
            "extracted_slide_terms": slide_terms,
        },
    )

    # Stage 4: ASR (passes slide_terms only when cfg.asr.biasing.enabled is True)
    asr = asr_provider or FasterWhisperASR(cfg.asr, cache=cache)
    active_bias_terms = slide_terms if cfg.asr.biasing.enabled else None
    transcript = invoke_asr_provider(
        asr,
        ingested.audio_wav_path,
        duration_s=ingested.duration_s,
        bias_terms=active_bias_terms,
    )
    if asr_provider is None:
        release_device_memory(asr)

    # Stage 5: Gap Detector (Stage A rules, plus Stage B LLM verifier if configured)
    llm: LLMProvider | None = llm_provider
    if llm is None and cfg.gap_detector.mode == "rules_plus_llm":
        llm = create_llm_provider(cfg.llm, cache=cache, log_dir=llm_log_dir)
    elif llm is None and cfg.llm.provider == "heuristic":
        llm = create_llm_provider(cfg.llm, cache=cache, log_dir=llm_log_dir)

    candidates, referents = detect_candidates_stage_a(transcript.segments, slide_ocrs, cfg.gap_detector)
    candidates = attach_candidate_frames(candidates, ingested.frame_paths, slides, ocr)
    if ocr_provider is None:
        release_device_memory(ocr)
    verified_gaps = verify_visual_candidates(candidates, referents, cfg.gap_detector, llm)

    # Stage 6: Describe
    if llm is None and cfg.gap_detector.mode == "rules_only" and cfg.llm.provider == "heuristic":
        llm = create_llm_provider(cfg.llm, cache=cache, log_dir=llm_log_dir)
    vlm = vlm_provider if vlm_provider is not None else create_vlm_provider(
        cfg.vlm, cache=cache, log_dir=llm_log_dir
    )
    generated = generate_descriptions(
        verified_gaps,
        slides,
        transcript.silences,
        cfg.describe,
        llm=llm,
        vlm=vlm,
        placement=cfg.placement,
    )
    if llm_provider is None:
        release_device_memory(llm)
    if vlm_provider is None:
        release_device_memory(vlm)

    # Stage 7: Grounding Verification
    verifications = verify_all_descriptions(
        generated, verified_gaps, cfg.verify, context_window_s=cfg.gap_detector.context_window_s
    )
    ver_by_id = {v.gap_id: v for v in verifications}

    # Stage 8: TTS Synthesis (only for non-dropped descriptions, deterministic numbering)
    tts = tts_provider or create_tts_provider(cfg.tts)
    synthesized: list[SynthesizedAudio] = []
    audio_index = 0
    for desc in sorted(generated, key=lambda d: (d.t, d.priority, d.gap_id)):
        if ver_by_id[desc.gap_id].dropped:
            continue
        audio_index += 1
        synthesized.append(
            tts.synthesize(audio_index, desc.gap_id, ver_by_id[desc.gap_id].text, out_path)
        )
    if tts_provider is None:
        release_device_memory(tts)

    # Stage 9: Placement ("gap" vs "pause")
    placed = place_descriptions(
        generated,
        verifications,
        synthesized,
        transcript.silences,
        cfg.placement,
    )

    # Stage 10: Export & Schema Validation
    manifest = export_pack(
        out_path,
        pack_id=resolved_id,
        title=resolved_title,
        lang=transcript.language,
        duration_s=transcript.duration_s,
        license_str=resolved_license,
        segments=transcript.segments,
        slides=slides,
        slide_ocrs=slide_ocrs,
        descriptions=placed,
        source_video_path=ingested.video_path,
        extracted_lecture_audio_path=ingested.lecture_audio_path,
        export_config=cfg.export,
        ingest_config=cfg.ingest,
        vtt_config=cfg.vtt,
        copy_video_override=copy_video,
        mock=mock,
        term_bias_config=cfg.asr.biasing,
    )
    return BuildArtifacts(
        manifest=manifest,
        out_dir=out_path,
        run_dir=run_dir,
        extracted_slide_terms=slide_terms,
    )
