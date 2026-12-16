"""Unified OCR interface supporting PaddleOCR and Tesseract with graceful fallback."""

from __future__ import annotations

import logging
from bisect import bisect_right
from dataclasses import replace
from pathlib import Path
import shutil
from typing import Any, Protocol, Sequence

from PIL import Image

from pipeline.config import OCRConfig
from pipeline.schemas import GapCandidate, OCRBox, SlideFrame, SlideOCR

logger = logging.getLogger(__name__)


class OCRProvider(Protocol):
    engine_name: str

    def extract_slide_ocr(self, slide: SlideFrame) -> SlideOCR:
        ...


class NoOpOCREngine:
    """Graceful fallback OCR engine when neither PaddleOCR nor Tesseract is installed."""

    engine_name = "noop"

    def extract_slide_ocr(self, slide: SlideFrame) -> SlideOCR:
        return SlideOCR(
            slide_index=slide.index,
            t=slide.t,
            text="",
            boxes=[],
            mean_confidence=0.0,
            engine=self.engine_name,
        )


class TesseractOCREngine:
    """Tesseract OCR wrapper via `pytesseract` returning boxes and confidences."""

    engine_name = "tesseract"

    def __init__(self, lang: str = "eng", min_confidence: float = 0.35) -> None:
        self.lang = "eng" if lang == "en" else ("vie" if lang == "vi" else lang)
        self.min_confidence = min_confidence

    @staticmethod
    def is_available() -> bool:
        if shutil.which("tesseract") is None:
            return False
        try:
            import pytesseract  # noqa: F401  # type: ignore[import-not-found]

            return True
        except ImportError:
            return False

    def extract_slide_ocr(self, slide: SlideFrame) -> SlideOCR:
        import pytesseract  # type: ignore[import-not-found]

        img_path = Path(slide.source_frame_path)
        with Image.open(img_path) as img:
            data = pytesseract.image_to_data(
                img, lang=self.lang, output_type=pytesseract.Output.DICT
            )

        boxes: list[OCRBox] = []
        lines: dict[tuple[int, int, int], list[str]] = {}
        n = len(data.get("text", []))
        for i in range(n):
            txt = str(data["text"][i]).strip()
            if not txt:
                continue
            try:
                raw_conf = float(data["conf"][i])
            except (TypeError, ValueError):
                raw_conf = -1.0
            if raw_conf < 0:
                continue
            conf = max(0.0, min(1.0, raw_conf / 100.0))
            if conf < self.min_confidence:
                continue
            x = float(data["left"][i])
            y = float(data["top"][i])
            w = float(data["width"][i])
            h = float(data["height"][i])
            boxes.append(OCRBox(text=txt, bbox=(x, y, x + w, y + h), confidence=round(conf, 4)))
            line = tuple(data[key][i] for key in ("block_num", "par_num", "line_num"))
            lines.setdefault(line, []).append(txt)

        joined = "\n".join(" ".join(words) for words in lines.values())
        mean_conf = round(sum(b.confidence for b in boxes) / len(boxes), 4) if boxes else 0.0
        return SlideOCR(
            slide_index=slide.index,
            t=slide.t,
            text=joined,
            boxes=boxes,
            mean_confidence=mean_conf,
            engine=self.engine_name,
        )

    def unload(self) -> None:
        """Releases PaddleOCR inference buffers after slide extraction."""
        self._ocr = None


class PaddleOCREngine:
    """PaddleOCR wrapper returning line-level boxes and confidences."""

    engine_name = "paddleocr"

    def __init__(self, lang: str = "en", min_confidence: float = 0.35) -> None:
        self.lang = lang
        self.min_confidence = min_confidence
        self._ocr: Any = None

    @staticmethod
    def is_available() -> bool:
        try:
            import paddleocr  # noqa: F401  # type: ignore[import-not-found]

            return True
        except ImportError:
            return False

    def _get_client(self) -> Any:
        if self._ocr is None:
            from paddleocr import PaddleOCR  # type: ignore[import-not-found]

            self._ocr = PaddleOCR(use_angle_cls=True, lang=self.lang, show_log=False)
        return self._ocr

    def extract_slide_ocr(self, slide: SlideFrame) -> SlideOCR:
        client = self._get_client()
        raw = client.ocr(str(slide.source_frame_path), cls=True) or []
        boxes: list[OCRBox] = []
        lines = raw[0] if raw and isinstance(raw[0], list) else []
        for entry in lines:
            if not entry or len(entry) < 2:
                continue
            pts, (txt, conf) = entry[0], entry[1]
            text = str(txt).strip()
            score = float(conf)
            if not text or score < self.min_confidence:
                continue
            xs = [float(p[0]) for p in pts]
            ys = [float(p[1]) for p in pts]
            boxes.append(
                OCRBox(
                    text=text,
                    bbox=(min(xs), min(ys), max(xs), max(ys)),
                    confidence=round(max(0.0, min(1.0, score)), 4),
                )
            )
        joined = "\n".join(b.text for b in boxes).strip()
        mean_conf = round(sum(b.confidence for b in boxes) / len(boxes), 4) if boxes else 0.0
        return SlideOCR(
            slide_index=slide.index,
            t=slide.t,
            text=joined,
            boxes=boxes,
            mean_confidence=mean_conf,
            engine=self.engine_name,
        )

    def unload(self) -> None:
        """Releases PaddleOCR inference buffers after slide extraction."""
        self._ocr = None


def create_ocr_engine(config: OCRConfig | None = None) -> OCRProvider:
    """Builds the configured OCR engine, falling back gracefully if binaries/packages are absent."""
    cfg = config or OCRConfig()
    if cfg.engine == "noop":
        return NoOpOCREngine()
    if cfg.engine == "paddleocr":
        if PaddleOCREngine.is_available():
            return PaddleOCREngine(lang=cfg.lang, min_confidence=cfg.min_box_confidence)
        logger.warning("PaddleOCR requested but not installed; falling back to Tesseract/NoOp.")
    if cfg.engine == "tesseract":
        if TesseractOCREngine.is_available():
            return TesseractOCREngine(lang=cfg.lang, min_confidence=cfg.min_box_confidence)
        logger.warning("Tesseract requested but unavailable; falling back to NoOpOCREngine.")
        return NoOpOCREngine()

    # auto order: PaddleOCR -> Tesseract -> NoOp
    if PaddleOCREngine.is_available():
        return PaddleOCREngine(lang=cfg.lang, min_confidence=cfg.min_box_confidence)
    if TesseractOCREngine.is_available():
        return TesseractOCREngine(lang=cfg.lang, min_confidence=cfg.min_box_confidence)
    logger.warning(
        "Neither PaddleOCR nor Tesseract is installed on this host; falling back to NoOpOCREngine."
    )
    return NoOpOCREngine()


def run_ocr_on_slides(slides: Sequence[SlideFrame], engine: OCRProvider) -> list[SlideOCR]:
    return [engine.extract_slide_ocr(s) for s in slides]


def attach_candidate_frames(
    candidates: Sequence[GapCandidate],
    frames: Sequence[tuple[float, str]],
    slides: Sequence[SlideFrame],
    engine: OCRProvider,
) -> list[GapCandidate]:
    """Read the latest sampled frame already visible at each speech cue."""
    ordered = sorted(frames)
    times = [t for t, _ in ordered]
    by_index = {slide.index: slide for slide in slides}
    text_by_path: dict[str, str] = {}
    result = []
    for cue in candidates:
        index = bisect_right(times, cue.t) - 1
        slide = by_index.get(cue.slide_index)
        if index < 0 or slide is None:
            result.append(replace(cue, slide_ocr_text="", slide_index=None))
            continue
        t, path = ordered[index]
        if path not in text_by_path:
            frame = replace(slide, t=t, source_frame_path=path)
            text_by_path[path] = engine.extract_slide_ocr(frame).text
        result.append(replace(cue, slide_ocr_text=text_by_path[path],
                              evidence_frame_path=path, evidence_frame_t=t))
    return result
