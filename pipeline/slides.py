"""Slide-change detection (block SSIM + RGB histogram intersection + optional PySceneDetect),
stable representative frame selection, and JPEG thumbnail generation.
"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

import numpy as np
from PIL import Image

from pipeline.config import SlidesConfig
from pipeline.schemas import SlideFrame

_ANALYSIS_SIZE = (160, 90)


def _load_rgb_array(image_path: str | Path, size: tuple[int, int] = _ANALYSIS_SIZE) -> np.ndarray:
    with Image.open(image_path) as img:
        rgb = img.convert("RGB").resize(size, Image.Resampling.BILINEAR)
        return np.asarray(rgb, dtype=np.float32)


def compute_ssim(arr_a: np.ndarray, arr_b: np.ndarray) -> float:
    """Computes mean block Structural Similarity Index (SSIM) in [0, 1] over 10x10 luminance blocks."""
    gray_a = 0.299 * arr_a[:, :, 0] + 0.587 * arr_a[:, :, 1] + 0.114 * arr_a[:, :, 2]
    gray_b = 0.299 * arr_b[:, :, 0] + 0.587 * arr_b[:, :, 1] + 0.114 * arr_b[:, :, 2]

    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2

    h, w = gray_a.shape
    bh, bw = 10, 10
    scores: list[float] = []
    for y in range(0, h - bh + 1, bh):
        for x in range(0, w - bw + 1, bw):
            pa = gray_a[y : y + bh, x : x + bw]
            pb = gray_b[y : y + bh, x : x + bw]
            mu_a = float(np.mean(pa))
            mu_b = float(np.mean(pb))
            var_a = float(np.var(pa))
            var_b = float(np.var(pb))
            cov = float(np.mean((pa - mu_a) * (pb - mu_b)))
            num = (2.0 * mu_a * mu_b + c1) * (2.0 * cov + c2)
            den = (mu_a**2 + mu_b**2 + c1) * (var_a + var_b + c2)
            scores.append(num / den if den > 0 else 1.0)

    if not scores:
        return 1.0
    mean_ssim = float(np.mean(scores))
    return max(0.0, min(1.0, mean_ssim))


def compute_histogram_similarity(arr_a: np.ndarray, arr_b: np.ndarray, bins: int = 32) -> float:
    """Computes normalized 3-channel RGB histogram intersection in [0, 1]."""
    sims: list[float] = []
    for ch in range(3):
        ha, _ = np.histogram(arr_a[:, :, ch], bins=bins, range=(0.0, 256.0))
        hb, _ = np.histogram(arr_b[:, :, ch], bins=bins, range=(0.0, 256.0))
        na = ha.astype(np.float32) / max(1.0, float(np.sum(ha)))
        nb = hb.astype(np.float32) / max(1.0, float(np.sum(hb)))
        sims.append(float(np.sum(np.minimum(na, nb))))
    return max(0.0, min(1.0, float(np.mean(sims))))


def _try_scenedetect_timestamps(video_path: str | Path | None) -> list[float] | None:
    if video_path is None or not Path(video_path).is_file():
        return None
    try:
        from scenedetect import ContentDetector, detect  # type: ignore[import-not-found]
    except ImportError:
        return None
    try:
        scenes = detect(str(video_path), ContentDetector(threshold=18.0))
        return [round(float(start.get_seconds()), 3) for start, _ in scenes]
    except Exception:
        return None


def save_slide_thumbnail(
    source_path: str | Path,
    dest_path: str | Path,
    *,
    max_width: int = 960,
    jpeg_quality: int = 82,
) -> Path:
    dst = Path(dest_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(source_path) as img:
        rgb = img.convert("RGB")
        if max_width > 0 and rgb.width > max_width:
            new_height = max(1, int(round(rgb.height * (max_width / rgb.width))))
            rgb = rgb.resize((max_width, new_height), Image.Resampling.LANCZOS)
        rgb.save(dst, format="JPEG", quality=int(jpeg_quality), optimize=True)
    return dst


def _choose_stable_frame(
    segment_indices: list[int],
    frames: Sequence[tuple[float, str]],
    arrays: list[np.ndarray],
    settle_offset_s: float,
) -> int:
    """Selects the most stable frame inside a slide interval after transition settle_offset_s."""
    if len(segment_indices) == 1:
        return segment_indices[0]
    first_t = frames[segment_indices[0]][0]
    settled = [i for i in segment_indices if frames[i][0] >= first_t + settle_offset_s]
    candidates = settled if settled else segment_indices[1:]
    if len(candidates) == 1:
        return candidates[0]

    best_idx = candidates[len(candidates) // 2]
    best_stability = -1.0
    for idx in candidates:
        neighbors = [n for n in (idx - 1, idx + 1) if n in segment_indices]
        if not neighbors:
            stability = 1.0
        else:
            stability = float(np.mean([compute_ssim(arrays[idx], arrays[n]) for n in neighbors]))
        if stability > best_stability:
            best_stability = stability
            best_idx = idx
    return best_idx


def detect_slides(
    frame_paths: Sequence[tuple[float, str]],
    out_pack_dir: str | Path,
    config: SlidesConfig | None = None,
    *,
    video_path: str | Path | None = None,
) -> list[SlideFrame]:
    """Detects slide changes, selects one stable representative frame per slide, and writes JPEGs."""
    cfg = config or SlidesConfig()
    if not frame_paths:
        return []

    sorted_frames = sorted(frame_paths, key=lambda item: item[0])
    arrays = [_load_rgb_array(p) for _, p in sorted_frames]

    scene_cuts: set[int] = set()
    if cfg.backend in ("auto", "scenedetect"):
        cut_times = _try_scenedetect_timestamps(video_path)
        if cut_times:
            for ct in cut_times:
                nearest = min(
                    range(len(sorted_frames)),
                    key=lambda idx: abs(sorted_frames[idx][0] - ct),
                )
                if nearest > 0:
                    scene_cuts.add(nearest)

    # Identify slide start indices via SSIM + histogram change thresholds & min_slide_duration_s
    boundary_indices: list[tuple[int, float]] = [(0, 1.0)]
    anchor_idx = 0
    for idx in range(1, len(sorted_frames)):
        t_now = sorted_frames[idx][0]
        t_last_slide = sorted_frames[boundary_indices[-1][0]][0]
        if t_now - t_last_slide < cfg.min_slide_duration_s:
            # Advance anchor inside the post-cut settle window so wipe/fade frames don't trigger a duplicate cut
            anchor_idx = idx
            continue

        ssim_prev = compute_ssim(arrays[idx - 1], arrays[idx])
        ssim_anchor = compute_ssim(arrays[anchor_idx], arrays[idx])
        hist_anchor = compute_histogram_similarity(arrays[anchor_idx], arrays[idx])

        changed = (
            idx in scene_cuts
            or ssim_anchor < cfg.ssim_change_threshold
            or (ssim_prev < cfg.ssim_change_threshold and hist_anchor < cfg.hist_change_threshold)
            or hist_anchor < (cfg.hist_change_threshold - 0.10)
        )
        if changed:
            diff_score = round(1.0 - min(ssim_anchor, hist_anchor), 4)
            boundary_indices.append((idx, diff_score))
            anchor_idx = idx
        else:
            # Update anchor gradually inside settled slide
            anchor_idx = idx

    pack_dir = Path(out_pack_dir)
    slides_subdir = cfg.slides_subdir.strip("/") or "slides"
    results: list[SlideFrame] = []

    for slide_num, (start_idx, diff_score) in enumerate(boundary_indices):
        end_idx = (
            boundary_indices[slide_num + 1][0]
            if slide_num + 1 < len(boundary_indices)
            else len(sorted_frames)
        )
        seg_indices = list(range(start_idx, end_idx))
        rep_idx = _choose_stable_frame(seg_indices, sorted_frames, arrays, cfg.settle_offset_s)
        first_t = round(float(sorted_frames[start_idx][0]), 3)
        rep_path = sorted_frames[rep_idx][1]
        filename = f"slide_{slide_num + 1:03d}.jpg"
        rel_path = f"{slides_subdir}/{filename}"
        abs_path = save_slide_thumbnail(
            rep_path,
            pack_dir / rel_path,
            max_width=cfg.thumb_width,
            jpeg_quality=cfg.thumb_jpeg_quality,
        )
        results.append(
            SlideFrame(
                index=slide_num,
                t=first_t,
                source_frame_path=rep_path,
                thumb_rel_path=rel_path,
                thumb_abs_path=str(abs_path),
                diff_score=diff_score,
            )
        )

    return results
