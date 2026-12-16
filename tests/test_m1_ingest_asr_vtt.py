"""TEST FIXTURE suite for Milestone 1: schemas, config, disk cache, FFmpeg ingest, ASR, and VTT."""

from __future__ import annotations

from pathlib import Path
import shutil
import subprocess
import wave

import pytest

from pipeline.asr import CachedASRWrapper, compute_silences
from pipeline.cache import DiskCache, sha256_file
from pipeline.config import PipelineConfig, load_config, save_run_metadata
from pipeline.ingest import (
    FFmpegNotFoundError,
    ensure_ffmpeg_available,
    ingest_video,
    probe_duration_s,
)
from pipeline.schemas import (
    SchemaValidationError,
    TranscriptResult,
    TranscriptSegment,
    WordTimestamp,
    is_safe_asset_path,
    validate_evidence_json,
    validate_pack_manifest,
)
from pipeline.vtt import format_vtt_timestamp, segments_to_vtt


def _write_test_wav(path: Path, duration_s: float = 1.0, sample_rate: int = 16000) -> Path:
    nframes = int(round(duration_s * sample_rate))
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * nframes)
    return path


class _CountingFakeASR:
    def __init__(self) -> None:
        self.calls = 0

    def transcribe(self, audio_path: str | Path, duration_s: float | None = None) -> TranscriptResult:
        self.calls += 1
        segs = [
            TranscriptSegment(
                id=0,
                start=0.5,
                end=2.0,
                text="TEST FIXTURE welcome to linear regression.",
                words=[
                    WordTimestamp("TEST", 0.5, 0.8),
                    WordTimestamp("FIXTURE", 0.8, 1.1),
                    WordTimestamp("welcome", 1.1, 1.4),
                    WordTimestamp("to", 1.4, 1.5),
                    WordTimestamp("linear", 1.5, 1.75),
                    WordTimestamp("regression.", 1.75, 2.0),
                ],
            )
        ]
        total = duration_s or 5.0
        return TranscriptResult(
            language="en",
            duration_s=total,
            segments=segs,
            silences=compute_silences(segs, total, min_silence_s=0.6),
            model_name="fake-asr-test-fixture",
        )


def test_safe_asset_path_matches_web_packs_ts() -> None:
    assert is_safe_asset_path("video.mp4") is True
    assert is_safe_asset_path("audio/desc_0001.wav") is True
    assert is_safe_asset_path("slides/slide_001.jpg") is True
    for bad in [
        "",
        "/absolute.mp4",
        "../outside.mp4",
        "slides/../outside.jpg",
        "%2e%2e/out",
        "https://example.org/a.mp3",
        "//example.org/a.mp3",
        "dir\\file.wav",
        "audio/clip.wav?token=1",
        "audio/clip.wav#t=2",
        " leading/space.wav",
    ]:
        assert is_safe_asset_path(bad) is False, f"Expected unsafe path rejection for {bad!r}"


def test_manifest_and_evidence_schema_validators_enforce_web_contracts() -> None:
    valid_manifest = {
        "lecture": {
            "id": "test-fixture-pack",
            "title": "TEST FIXTURE Lecture",
            "lang": "en",
            "duration_s": 60.0,
            "license": "CC BY 4.0 (TEST FIXTURE)",
            "mock": True,
        },
        "files": {
            "video": "video.mp4",
            "captions": "captions.vtt",
            "audio": "lecture-audio.wav",
        },
        "sizes": {
            "video_bytes": 100000,
            "audio_bytes": 20000,
            "captions_bytes": 512,
        },
        "descriptions": [
            {
                "id": "d1",
                "t": 4.2,
                "text": "TEST FIXTURE slide equation y = m x + b.",
                "audio": "audio/d1.wav",
                "duration_s": 2.1,
                "placement": "gap",
                "priority": 1,
                "source": "ocr",
                "grounded_score": 1.0,
                "confidence_label": "high",
            }
        ],
        "slides": [{"t": 0.0, "thumb": "slides/s1.jpg", "ocr_text": "y = m x + b"}],
    }
    validate_pack_manifest(valid_manifest)

    # Zero-byte size must fail because web/src/lib/packs.ts requires sizes.* > 0
    bad_zero_size = {**valid_manifest, "sizes": {"descriptions_audio_bytes": 0}}
    with pytest.raises(SchemaValidationError):
        validate_pack_manifest(bad_zero_size)

    # Traversal path in audio must fail
    bad_path = {
        **valid_manifest,
        "files": {"video": "video.mp4", "captions": "captions.vtt", "audio": "../leak.wav"},
    }
    with pytest.raises(SchemaValidationError):
        validate_pack_manifest(bad_path)

    valid_evidence = {
        "schema_version": 1,
        "generated_at": "2026-12-11T00:00:00Z",
        "n_clips": 1,
        "n_gold_items": 2,
        "detection": {
            "pipeline": {"precision": 1.0, "recall": 0.5, "f1": 0.6667},
            "baseline": {"name": "Lexical deixis rules only", "precision": 0.5, "recall": 0.5, "f1": 0.5},
        },
        "grounding_rate": 1.0,
        "gap_fit_rate": 0.5,
        "qa_proxy": {
            "with_descriptions": 1.0,
            "without_descriptions": 0.5,
            "n_questions": 2,
            "judge": "Exact multiple-choice index match (TEST FIXTURE)",
        },
        "notes": "TEST FIXTURE synthetic evaluation summary.",
    }
    validate_evidence_json(valid_evidence)


def test_config_loading_and_run_metadata(tmp_path: Path) -> None:
    default_cfg = load_config(Path("pipeline/configs/default.yaml"))
    assert default_cfg.asr.model_size == "small"
    assert default_cfg.llm.temperature == 0.0

    override_yaml = tmp_path / "custom.yaml"
    override_yaml.write_text("seed: 123\nasr:\n  model_size: base\n", encoding="utf-8")
    cfg = load_config(override_yaml)
    assert cfg.seed == 123
    assert cfg.asr.model_size == "base"
    assert cfg.slides.thumb_width == 960

    bad_yaml = tmp_path / "bad.yaml"
    bad_yaml.write_text("asr:\n  nonexistent_flag: true\n", encoding="utf-8")
    with pytest.raises(ValueError, match="Unknown configuration key"):
        load_config(bad_yaml)

    meta_path = save_run_metadata(tmp_path / "run1", cfg)
    assert meta_path.is_file()
    assert (tmp_path / "run1" / "config_used.yaml").is_file()


def test_ingest_fails_clearly_when_ffmpeg_missing_and_works_with_runner(tmp_path: Path) -> None:
    with pytest.raises(FFmpegNotFoundError, match="ffmpeg"):
        ensure_ffmpeg_available(which_fn=lambda _: None)

    video = tmp_path / "fixture.mp4"
    video.write_bytes(b"TEST FIXTURE VIDEO BYTES")

    def fake_which(name: str) -> str | None:
        return f"/usr/bin/{name}"

    def fake_runner(cmd: list[str]) -> subprocess.CompletedProcess[str]:
        if "ffprobe" in cmd[0]:
            return subprocess.CompletedProcess(cmd, 0, stdout="12.500\n", stderr="")
        out_arg = cmd[-1]
        if out_arg.endswith(".wav"):
            _write_test_wav(Path(out_arg), duration_s=1.0)
        elif "frame_%06d.jpg" in out_arg:
            fdir = Path(out_arg).parent
            for idx in (1, 2, 3):
                (fdir / f"frame_{idx:06d}.jpg").write_bytes(b"\xff\xd8\xffTEST")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    dur = probe_duration_s(video, which_fn=fake_which, runner=fake_runner)
    assert dur == 12.5
    ingested = ingest_video(
        video,
        tmp_path / "work",
        PipelineConfig().ingest,
        which_fn=fake_which,
        runner=fake_runner,
    )
    assert ingested.duration_s == 12.5
    assert Path(ingested.audio_wav_path).is_file()
    assert [t for t, _ in ingested.frame_paths] == [0.0, 1.0, 2.0]


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed on host PATH")
def test_ingest_real_ffmpeg_when_available(tmp_path: Path) -> None:
    video = tmp_path / "real_synthetic_fixture.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=navy:s=160x90:d=2:r=2",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=2",
            "-shortest",
            str(video),
        ],
        check=True,
        capture_output=True,
    )
    res = ingest_video(video, tmp_path / "work")
    assert res.duration_s == pytest.approx(2.0, abs=0.3)
    assert len(res.frame_paths) >= 2


def test_asr_disk_cache_keying_and_silence_extraction(tmp_path: Path) -> None:
    wav_a = _write_test_wav(tmp_path / "a.wav", duration_s=1.0)
    wav_b = _write_test_wav(tmp_path / "b.wav", duration_s=2.0)
    assert sha256_file(wav_a) != sha256_file(wav_b)

    cache = DiskCache(tmp_path / "cache", enabled=True)
    fake = _CountingFakeASR()
    cached_asr = CachedASRWrapper(fake, cache, model_tag="fake-v1")

    r1 = cached_asr.transcribe(wav_a, duration_s=5.0)
    r2 = cached_asr.transcribe(wav_a, duration_s=5.0)
    assert fake.calls == 1
    assert r1 == r2
    # Voiced [0.5, 2.0] inside 5.0s total -> silences [0.0, 0.5] (<0.6 dropped) and [2.0, 5.0]
    assert [(s.start, s.end) for s in r1.silences] == [(2.0, 5.0)]

    _ = cached_asr.transcribe(wav_b, duration_s=5.0)
    assert fake.calls == 2


def test_vtt_export_splits_long_segments_and_preserves_math_inequalities() -> None:
    words = [
        WordTimestamp(f"word{i}", start=i * 1.5, end=(i + 1) * 1.5 - 0.1)
        for i in range(8)
    ]
    segs = [
        TranscriptSegment(
            id=0,
            start=0.0,
            end=2.5,
            text="TEST FIXTURE: assume 0 < x and x > 1 in y --> z.",
        ),
        TranscriptSegment(
            id=1,
            start=3.0,
            end=15.0,
            text=" ".join(w.word for w in words),
            words=words,
        ),
    ]
    vtt = segments_to_vtt(segs)
    assert vtt.startswith("WEBVTT\n\n")
    assert "0 < x and x > 1" in vtt
    assert "y -> z" in vtt
    # Long 12s segment must split into >=2 cues under default 7.0s max_cue_duration_s
    assert vtt.count("-->") >= 3
    assert format_vtt_timestamp(65.432) == "00:01:05.432"
