"""TEST FIXTURE suite for Milestone 2: slide detection, representative frame selection,
JPEG thumbnails (verified against `web/src/lib/offline.ts` magic bytes), and OCR fallback.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

from pipeline.config import OCRConfig, SlidesConfig
from pipeline.ocr import NoOpOCREngine, create_ocr_engine, run_ocr_on_slides
from pipeline.schemas import OCRBox, SlideFrame, SlideOCR
from pipeline.slides import compute_histogram_similarity, compute_ssim, detect_slides


def _make_synthetic_slide_frame(
    path: Path,
    bg_rgb: tuple[int, int, int],
    box_rgb: tuple[int, int, int],
    rect: tuple[int, int, int, int],
    width: int = 1280,
    height: int = 720,
) -> tuple[float, str]:
    img = Image.new("RGB", (width, height), color=bg_rgb)
    draw = ImageDraw.Draw(img)
    draw.rectangle(rect, fill=box_rgb)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="PNG")
    return (0.0, str(path))


class _FakeScriptedOCR:
    engine_name = "fake_ocr_test_fixture"

    def __init__(self, texts: list[str]) -> None:
        self.texts = texts

    def extract_slide_ocr(self, slide: SlideFrame) -> SlideOCR:
        txt = self.texts[slide.index] if slide.index < len(self.texts) else ""
        return SlideOCR(
            slide_index=slide.index,
            t=slide.t,
            text=txt,
            boxes=[OCRBox(text=txt, bbox=(10.0, 10.0, 200.0, 40.0), confidence=0.96)] if txt else [],
            mean_confidence=0.96 if txt else 0.0,
            engine=self.engine_name,
        )


def test_slide_detection_representative_frames_and_jpeg_thumbnails(tmp_path: Path) -> None:
    frames_dir = tmp_path / "frames"
    # Slide 1 appears at t=0..3s (1280x720 white bg with dark navy header block)
    # Transition noise frame at t=4.0s, settled Slide 2 at t=5.0..7.0s (dark bg with bright chart block)
    sampled: list[tuple[float, str]] = []
    for t in (0.0, 1.0, 2.0, 3.0):
        _, fp = _make_synthetic_slide_frame(
            frames_dir / f"f_{int(t)}.png",
            bg_rgb=(245, 245, 250),
            box_rgb=(20, 40, 110),
            rect=(80, 60, 1180, 200),
        )
        sampled.append((t, fp))

    # Mid-transition wipe at t=4.0, settled dark slide at t=5.0, 6.0, 7.0
    _, fp_trans = _make_synthetic_slide_frame(
        frames_dir / "f_4.png",
        bg_rgb=(90, 90, 95),
        box_rgb=(180, 100, 40),
        rect=(80, 60, 640, 700),
    )
    sampled.append((4.0, fp_trans))

    for t in (5.0, 6.0, 7.0):
        _, fp = _make_synthetic_slide_frame(
            frames_dir / f"f_{int(t)}.png",
            bg_rgb=(20, 24, 34),
            box_rgb=(240, 190, 60),
            rect=(200, 180, 1080, 620),
        )
        sampled.append((t, fp))

    pack_dir = tmp_path / "pack"
    cfg = SlidesConfig(
        backend="frame_diff",
        ssim_change_threshold=0.88,
        hist_change_threshold=0.85,
        min_slide_duration_s=2.0,
        settle_offset_s=0.8,
        thumb_width=640,
        thumb_jpeg_quality=80,
    )
    slides = detect_slides(sampled, pack_dir, cfg)
    assert len(slides) == 2
    assert slides[0].t == 0.0
    assert slides[1].t == 4.0
    # Representative frame for slide 2 should skip the unstable transition frame f_4.png and pick f_6.png
    assert Path(slides[1].source_frame_path).name in ("f_5.png", "f_6.png")

    for s in slides:
        thumb_path = Path(s.thumb_abs_path)
        assert thumb_path.is_file()
        raw_bytes = thumb_path.read_bytes()
        # web/src/lib/offline.ts checks JPEG SOI signature \xff\xd8\xff
        assert raw_bytes.startswith(b"\xff\xd8\xff")
        with Image.open(thumb_path) as im:
            assert im.width == 640
            assert im.height == 360


def test_ssim_and_histogram_bounds(tmp_path: Path) -> None:
    import numpy as np

    a = np.full((90, 160, 3), 240.0, dtype=np.float32)
    b = np.full((90, 160, 3), 15.0, dtype=np.float32)
    assert compute_ssim(a, a) == 1.0
    assert compute_ssim(a, b) < 0.2
    assert compute_histogram_similarity(a, a) == 1.0
    assert compute_histogram_similarity(a, b) == 0.0


def test_ocr_interface_and_graceful_fallback(tmp_path: Path) -> None:
    # Requesting unavailable tesseract or noop must fall back cleanly without raising
    noop_cfg = OCRConfig(engine="noop")
    engine = create_ocr_engine(noop_cfg)
    assert isinstance(engine, NoOpOCREngine)

    auto_engine = create_ocr_engine(OCRConfig(engine="tesseract"))
    slide = SlideFrame(
        index=0,
        t=0.0,
        source_frame_path=str(tmp_path / "missing.png"),
        thumb_rel_path="slides/slide_001.jpg",
        thumb_abs_path=str(tmp_path / "slide_001.jpg"),
    )
    if isinstance(auto_engine, NoOpOCREngine):
        res = auto_engine.extract_slide_ocr(slide)
        assert res.text == ""
        assert res.engine == "noop"

    fake_ocr = _FakeScriptedOCR(["TEST FIXTURE Slide 1: y = beta_0 + beta_1 x"])
    ocr_results = run_ocr_on_slides([slide], fake_ocr)
    assert len(ocr_results) == 1
    assert "beta_0" in ocr_results[0].text
    assert ocr_results[0].boxes[0].confidence == 0.96
