"""Typed YAML configuration loader, defaults, and reproducible run metadata writer."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
import importlib.metadata
import json
from pathlib import Path
import platform
import sys
from typing import Any, Literal

import yaml


@dataclass
class IngestConfig:
    sample_rate_hz: int = 16000
    frame_sample_fps: float = 1.0
    export_lecture_audio: bool = True
    lecture_audio_filename: str = "lecture-audio.wav"


from pipeline.terms import TermBiasConfig


@dataclass
class ASRConfig:
    model_size: str = "small"
    language: str = "en"
    device: str = "auto"
    compute_type: str = "auto"
    vad_filter: bool = True
    min_silence_duration_ms: int = 400
    word_timestamps: bool = True
    min_gap_silence_s: float = 0.6
    biasing: TermBiasConfig = field(default_factory=TermBiasConfig)


@dataclass
class VTTConfig:
    max_lines_per_cue: int = 2
    max_chars_per_line: int = 42
    max_chars_per_second: float = 17.0
    min_cue_duration_s: float = 1.0
    max_cue_duration_s: float = 7.0
    max_cue_chars: int = 84


@dataclass
class SlidesConfig:
    backend: Literal["auto", "frame_diff", "scenedetect"] = "auto"
    ssim_change_threshold: float = 0.88
    hist_change_threshold: float = 0.85
    min_slide_duration_s: float = 2.0
    settle_offset_s: float = 0.5
    thumb_width: int = 960
    thumb_jpeg_quality: int = 82
    slides_subdir: str = "slides"


@dataclass
class OCRConfig:
    engine: Literal["auto", "paddleocr", "tesseract", "noop"] = "auto"
    lang: str = "en"
    min_box_confidence: float = 0.35


@dataclass
class GapDetectorConfig:
    mode: Literal["rules_only", "rules_plus_llm"] = "rules_plus_llm"
    patterns_file: str | None = None
    context_window_s: float = 15.0
    min_gap_spacing_s: float = 3.0
    min_verifier_confidence: float = 0.55


@dataclass
class LLMConfig:
    provider: Literal["hf_local", "openai_compatible", "heuristic"] = "hf_local"
    model_name: str = "Qwen/Qwen2.5-3B-Instruct"
    load_in_4bit: bool = True
    max_new_tokens: int = 256
    temperature: float = 0.0
    api_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai"
    api_key_env: str = "GEMINI_API_KEY"
    timeout_s: float = 60.0


@dataclass
class VLMConfig:
    enabled: bool = False
    provider: Literal["hf_local", "openai_compatible"] = "hf_local"
    model_name: str = "Qwen/Qwen2-VL-2B-Instruct"
    max_new_tokens: int = 192
    temperature: float = 0.0
    api_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai"
    api_key_env: str = "GEMINI_API_KEY"


@dataclass
class DescribeConfig:
    words_per_second: float = 2.5
    min_words: int = 6
    max_words: int = 28
    default_pause_budget_words: int = 22
    style_prompt_file: str | None = None


@dataclass
class VerifyConfig:
    on_unsupported: Literal["mark_uncertain", "strip_and_mark_uncertain", "drop"] = (
        "strip_and_mark_uncertain"
    )
    high_confidence_min_grounded: float = 0.8


@dataclass
class TTSConfig:
    engine: Literal["piper", "silent_wav", "none"] = "piper"
    piper_voice: str = "en_US-lessac-medium"
    piper_model_path: str | None = None
    output_format: Literal["wav", "mp3"] = "wav"
    sample_rate_hz: int = 22050
    audio_subdir: str = "audio"


@dataclass
class PlacementConfig:
    lookback_s: float = 0.5
    max_delay_s: float = 2.5
    silence_padding_s: float = 0.15


@dataclass
class ExportConfig:
    video_filename: str = "video.mp4"
    captions_filename: str = "captions.vtt"
    copy_video: bool = False
    default_license: str = "License to be specified by owner"


@dataclass
class EvalConfig:
    match_tolerance_s: float = 2.0
    confidence_level: float = 0.95
    results_dir: str = "eval/results"
    gold_dir: str = "eval/gold"


@dataclass
class PipelineConfig:
    seed: int = 42
    cache_dir: str = ".cache/lecturesight"
    cache_enabled: bool = True
    runs_dir: str = "runs"
    ingest: IngestConfig = field(default_factory=IngestConfig)
    asr: ASRConfig = field(default_factory=ASRConfig)
    vtt: VTTConfig = field(default_factory=VTTConfig)
    slides: SlidesConfig = field(default_factory=SlidesConfig)
    ocr: OCRConfig = field(default_factory=OCRConfig)
    gap_detector: GapDetectorConfig = field(default_factory=GapDetectorConfig)
    llm: LLMConfig = field(default_factory=LLMConfig)
    vlm: VLMConfig = field(default_factory=VLMConfig)
    describe: DescribeConfig = field(default_factory=DescribeConfig)
    verify: VerifyConfig = field(default_factory=VerifyConfig)
    tts: TTSConfig = field(default_factory=TTSConfig)
    placement: PlacementConfig = field(default_factory=PlacementConfig)
    export: ExportConfig = field(default_factory=ExportConfig)
    eval: EvalConfig = field(default_factory=EvalConfig)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _merge_dataclass(instance: Any, overrides: dict[str, Any], section_name: str = "root") -> None:
    valid_fields = {f.name for f in instance.__dataclass_fields__.values()}
    for key, val in overrides.items():
        if key not in valid_fields:
            raise ValueError(f"Unknown configuration key '{section_name}.{key}'.")
        current = getattr(instance, key)
        if hasattr(current, "__dataclass_fields__") and isinstance(val, dict):
            _merge_dataclass(current, val, section_name=f"{section_name}.{key}")
        else:
            setattr(instance, key, val)


def load_config(path: str | Path | None = None) -> PipelineConfig:
    cfg = PipelineConfig()
    if path is None:
        return cfg
    raw_text = Path(path).read_text(encoding="utf-8")
    parsed = yaml.safe_load(raw_text)
    if parsed is None:
        return cfg
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected YAML mapping at top level of {path}, got {type(parsed).__name__}.")
    _merge_dataclass(cfg, parsed)
    return cfg


def save_run_metadata(
    run_dir: str | Path,
    config: PipelineConfig,
    extra: dict[str, Any] | None = None,
) -> Path:
    """Writes `config_used.yaml` and `run_metadata.json` (versions, models, seed) into `run_dir`."""
    out_dir = Path(run_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    config_yaml_path = out_dir / "config_used.yaml"
    config_yaml_path.write_text(
        yaml.safe_dump(config.to_dict(), sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )

    tracked_packages = [
        "PyYAML",
        "Pillow",
        "numpy",
        "jsonschema",
        "httpx",
        "faster-whisper",
        "scenedetect",
        "pytesseract",
        "paddleocr",
        "piper-tts",
        "transformers",
        "torch",
    ]
    versions: dict[str, str | None] = {}
    for pkg_name in tracked_packages:
        try:
            versions[pkg_name] = importlib.metadata.version(pkg_name)
        except importlib.metadata.PackageNotFoundError:
            versions[pkg_name] = None

    metadata: dict[str, Any] = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "python_version": sys.version.split()[0],
        "platform": platform.platform(),
        "seed": config.seed,
        "models": {
            "asr": f"faster-whisper:{config.asr.model_size}",
            "ocr": config.ocr.engine,
            "gap_detector_mode": config.gap_detector.mode,
            "llm": f"{config.llm.provider}:{config.llm.model_name}",
            "vlm": (
                f"{config.vlm.provider}:{config.vlm.model_name}"
                if config.vlm.enabled
                else "disabled"
            ),
            "tts": f"{config.tts.engine}:{config.tts.piper_voice}",
        },
        "package_versions": versions,
    }
    if extra:
        metadata.update(extra)

    meta_path = out_dir / "run_metadata.json"
    meta_path.write_text(json.dumps(metadata, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return meta_path
