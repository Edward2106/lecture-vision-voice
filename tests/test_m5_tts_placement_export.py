"""TEST FIXTURE suite for Milestone 5: silent PCM WAV synthesis & duration measurement,
placement edge cases (gap fit, too-long pause fallback, back-to-back silence sharing vs overflow),
and full end-to-end `build_lecture_pack` + `export_pack` validation.
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw
import pytest

from pipeline.asr import compute_silences
from pipeline.config import PipelineConfig, PlacementConfig
from pipeline.orchestrator import build_lecture_pack
from pipeline.placement import place_descriptions
from pipeline.schemas import (
    GeneratedDescription,
    GroundingVerification,
    IngestResult,
    OCRBox,
    SchemaValidationError,
    SilenceInterval,
    SlideFrame,
    SlideOCR,
    SynthesizedAudio,
    TranscriptResult,
    TranscriptSegment,
    WordTimestamp,
    validate_pack_manifest,
)
from pipeline.tts import SilentWavTTS, measure_audio_duration_s, write_silent_pcm_wav


def test_tts_silent_wav_magic_bytes_and_measured_duration(tmp_path: Path) -> None:
    tts = SilentWavTTS(fixed_durations={"gap_0001": 2.4})
    res = tts.synthesize(1, "gap_0001", "TEST FIXTURE audio description.", tmp_path / "pack")
    assert res.rel_path == "audio/desc_0001.wav"
    assert res.duration_s == pytest.approx(2.4, abs=0.01)
    assert res.byte_size > 44
    raw = Path(res.abs_path or "").read_bytes()
    # web/src/lib/offline.ts checks RIFF....WAVE signature
    assert raw[:4] == b"RIFF" and raw[8:12] == b"WAVE"
    assert measure_audio_duration_s(res.abs_path or "") == pytest.approx(2.4, abs=0.01)


def test_placement_gap_vs_pause_and_back_to_back_collision() -> None:
    # Silence window [10.0, 14.0] -> with 0.15s padding, usable window is [10.15, 13.85] (3.70s usable)
    silences = [SilenceInterval(10.0, 14.0)]
    cfg = PlacementConfig(lookback_s=0.5, max_delay_s=2.5, silence_padding_s=0.15)

    # Case 1: Two back-to-back descriptions at t=9.8 (2.0s) and t=10.1 (2.0s)
    # First (2.0s) fits at slot_start=10.15..12.15 (+0.15 pad -> remaining free [12.30, 13.85] = 1.55s).
    # Second (2.0s) needs 2.0s > 1.55s remaining -> MUST fall back to "pause" instead of colliding!
    # Third at t=30.0 (5.0s, no silence anywhere near 30s) -> "pause"!
    descs = [
        GeneratedDescription("g1", 9.8, "First short item.", "equation", 1, "ocr", 8, 4.0),
        GeneratedDescription("g2", 10.1, "Second item overflows remaining gap.", "text", 2, "ocr", 8, 4.0),
        GeneratedDescription("g3", 30.0, "Long item with zero silence.", "chart", 1, "vlm", 15, 0.0),
    ]
    vers = [
        GroundingVerification("g1", "First short item.", [], [], [], 1.0, "high"),
        GroundingVerification("g2", "Second item overflows remaining gap.", [], [], [], 0.9, "high"),
        GroundingVerification("g3", "Long item with zero silence.", [], [], [], 0.7, "uncertain"),
    ]
    auds = [
        SynthesizedAudio("g1", "audio/desc_0001.wav", None, 2.0, 1000),
        SynthesizedAudio("g2", "audio/desc_0002.wav", None, 2.0, 1000),
        SynthesizedAudio("g3", "audio/desc_0003.wav", None, 5.0, 2500),
    ]

    placed = place_descriptions(descs, vers, auds, silences, cfg)
    assert len(placed) == 3
    assert placed[0].placement == "gap"
    assert placed[0].t == 10.15
    assert placed[1].placement == "pause"
    assert placed[1].t == 10.1
    assert placed[2].placement == "pause"
    assert placed[2].confidence_label == "uncertain"


def test_end_to_end_orchestrator_build_with_fakes_in_tmp_dir(tmp_path: Path) -> None:
    work_dir = tmp_path / "work"
    fake_video = tmp_path / "synthetic_fixture.mp4"
    fake_video.write_bytes(b"\x00" * 50_000)
    asr_wav = write_silent_pcm_wav(work_dir / "asr.wav", duration_s=20.0, sample_rate_hz=16000)

    frames_dir = work_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    f0 = frames_dir / "f0.png"
    img = Image.new("RGB", (800, 450), (250, 250, 250))
    ImageDraw.Draw(img).rectangle((50, 50, 750, 200), fill=(30, 60, 120))
    img.save(f0, format="PNG")

    ingested = IngestResult(
        video_path=str(fake_video),
        audio_wav_path=str(asr_wav),
        frames_dir=str(frames_dir),
        frame_paths=[(0.0, str(f0)), (2.0, str(f0))],
        duration_s=20.0,
        lecture_audio_path=str(asr_wav),
    )

    class _FakeASR:
        def transcribe(self, audio_path: str | Path, duration_s: float | None = None) -> TranscriptResult:
            segs = [
                TranscriptSegment(
                    id=0,
                    start=1.0,
                    end=4.0,
                    text="TEST FIXTURE as you can see on this equation.",
                    words=[
                        WordTimestamp("TEST", 1.0, 1.4),
                        WordTimestamp("FIXTURE", 1.4, 1.8),
                        WordTimestamp("as", 2.0, 2.2),
                        WordTimestamp("you", 2.2, 2.4),
                        WordTimestamp("can", 2.4, 2.6),
                        WordTimestamp("see", 2.6, 2.9),
                        WordTimestamp("on", 2.9, 3.1),
                        WordTimestamp("this", 3.1, 3.4),
                        WordTimestamp("equation.", 3.4, 4.0),
                    ],
                ),
                TranscriptSegment(id=1, start=10.0, end=13.0, text="Now we compute the residual."),
            ]
            return TranscriptResult(
                language="en",
                duration_s=20.0,
                segments=segs,
                silences=compute_silences(segs, 20.0, min_silence_s=0.6),
                model_name="fake-asr",
            )

    class _FakeOCR:
        engine_name = "fake_ocr"

        def extract_slide_ocr(self, slide: SlideFrame) -> SlideOCR:
            return SlideOCR(
                slide_index=slide.index,
                t=slide.t,
                text="y = β0 + β1 x",
                boxes=[OCRBox("y = β0 + β1 x", (10, 10, 200, 50), 0.98)],
                mean_confidence=0.98,
                engine="fake_ocr",
            )

    class _FakeLLM:
        provider_id = "fake"
        model_name = "fake-llm"

        def generate_text(self, system_prompt: str, user_prompt: str) -> str:
            if '"needs_visual"' in system_prompt:
                return '{"needs_visual": true, "referent_type": "equation", "confidence": 0.95, "reason": "Formula unread"}'
            return "Equation: y equals beta zero plus beta one times x."

    cfg = PipelineConfig(
        cache_dir=str(tmp_path / "cache"),
        runs_dir=str(tmp_path / "runs"),
    )
    out_pack = tmp_path / "test-fixture-pack"
    built = build_lecture_pack(
        fake_video,
        out_pack,
        cfg,
        pack_id="test-fixture-pack",
        title="TEST FIXTURE Synthetic Pack",
        license_str="CC BY 4.0 (TEST FIXTURE)",
        copy_video=False,
        mock=True,
        pre_ingested=ingested,
        asr_provider=_FakeASR(),
        ocr_provider=_FakeOCR(),
        llm_provider=_FakeLLM(),
        tts_provider=SilentWavTTS(fixed_durations={"gap_0001": 2.2}),
    )

    assert (out_pack / "manifest.json").is_file()
    assert (out_pack / "captions.vtt").is_file()
    assert (out_pack / "lecture-audio.wav").is_file()
    # copy_video=False by default -> video.mp4 MUST NOT be copied into pack folder
    assert not (out_pack / "video.mp4").exists()

    raw_manifest = json.loads((out_pack / "manifest.json").read_text(encoding="utf8"))
    validate_pack_manifest(raw_manifest)
    assert raw_manifest["files"]["audio"] == "lecture-audio.wav"
    assert raw_manifest["sizes"]["video_bytes"] == 50_000
    assert raw_manifest["sizes"]["audio_bytes"] > 0
    assert len(raw_manifest["descriptions"]) == 1
    assert raw_manifest["descriptions"][0]["placement"] == "gap"
    assert raw_manifest["descriptions"][0]["grounded_score"] == 1.0
    assert built.run_dir.is_dir()

    # Invalid pack_id with spaces must fail loudly
    with pytest.raises(SchemaValidationError):
        build_lecture_pack(
            fake_video,
            out_pack,
            cfg,
            pack_id="invalid pack id!",
            pre_ingested=ingested,
            asr_provider=_FakeASR(),
            ocr_provider=_FakeOCR(),
            llm_provider=_FakeLLM(),
            tts_provider=SilentWavTTS(),
        )
