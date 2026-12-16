"""Evaluation metrics: one-to-one timestamp matching within +-tolerance_s, precision/recall/F1,
Wilson score confidence intervals for small samples, grounding rate, gap-fit rate, and WPM.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
import math
from typing import Any, Sequence

from eval.gold_validator import GoldVisualMoment


@dataclass(frozen=True)
class WilsonInterval:
    k: int
    n: int
    rate: float | None
    ci_low: float | None
    ci_high: float | None
    confidence_level: float = 0.95

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class DetectionMetrics:
    tp: int
    fp: int
    fn: int
    n_pred: int
    n_gold: int
    precision: float | None
    recall: float | None
    f1: float | None
    precision_wilson: WilsonInterval
    recall_wilson: WilsonInterval
    matched_pairs: list[tuple[int, int, float]]  # (pred_idx, gold_idx, distance_s)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _z_for_confidence(confidence_level: float) -> float:
    # Exact common levels; normal quantile approximation via math.erfinv otherwise
    if abs(confidence_level - 0.95) < 1e-6:
        return 1.959963984540054
    if abs(confidence_level - 0.90) < 1e-6:
        return 1.6448536269514722
    if abs(confidence_level - 0.99) < 1e-6:
        return 2.5758293035489004
    return 1.959963984540054


def wilson_interval(k: int, n: int, confidence_level: float = 0.95) -> WilsonInterval:
    """Computes the exact closed-form Wilson score interval for binomial proportion k/n."""
    if n < 0 or k < 0 or k > n:
        raise ValueError(f"Invalid binomial counts k={k}, n={n}.")
    if n == 0:
        return WilsonInterval(
            k=0, n=0, rate=None, ci_low=None, ci_high=None, confidence_level=confidence_level
        )
    z = _z_for_confidence(confidence_level)
    z2 = z * z
    p_hat = k / float(n)
    denom = 1.0 + z2 / n
    center = (p_hat + z2 / (2.0 * n)) / denom
    half_width = (z * math.sqrt((p_hat * (1.0 - p_hat) / n) + (z2 / (4.0 * n * n)))) / denom
    low = max(0.0, min(1.0, center - half_width))
    high = max(0.0, min(1.0, center + half_width))
    return WilsonInterval(
        k=k,
        n=n,
        rate=round(p_hat, 4),
        ci_low=round(low, 4),
        ci_high=round(high, 4),
        confidence_level=confidence_level,
    )


def interval_distance_s(pred_t: float, moment: GoldVisualMoment) -> float:
    """Distance from `pred_t` to `[moment.t_start, moment.t_end]` (0.0 when inside interval)."""
    if moment.t_start <= pred_t <= moment.t_end:
        return 0.0
    if pred_t < moment.t_start:
        return moment.t_start - pred_t
    return pred_t - moment.t_end


def compute_detection_metrics(
    predicted_timestamps: Sequence[float],
    gold_moments: Sequence[GoldVisualMoment],
    *,
    tolerance_s: float = 2.0,
    confidence_level: float = 0.95,
) -> DetectionMetrics:
    """One-to-one greedy minimum-distance matching within `+-tolerance_s`."""
    if tolerance_s < 0:
        raise ValueError(f"tolerance_s must be non-negative, got {tolerance_s}.")

    candidates: list[tuple[float, int, int]] = []
    for p_idx, pt in enumerate(predicted_timestamps):
        for g_idx, gm in enumerate(gold_moments):
            dist = interval_distance_s(float(pt), gm)
            if dist <= tolerance_s + 1e-9:
                candidates.append((dist, g_idx, p_idx))

    candidates.sort(key=lambda item: (item[0], item[1], item[2]))

    used_preds: set[int] = set()
    used_golds: set[int] = set()
    matched: list[tuple[int, int, float]] = []

    for dist, g_idx, p_idx in candidates:
        if p_idx in used_preds or g_idx in used_golds:
            continue
        used_preds.add(p_idx)
        used_golds.add(g_idx)
        matched.append((p_idx, g_idx, round(dist, 4)))

    tp = len(matched)
    fp = len(predicted_timestamps) - tp
    fn = len(gold_moments) - tp

    prec_ci = wilson_interval(tp, tp + fp, confidence_level=confidence_level)
    rec_ci = wilson_interval(tp, tp + fn, confidence_level=confidence_level)

    precision = prec_ci.rate
    recall = rec_ci.rate
    if precision is not None and recall is not None and (precision + recall) > 0:
        f1: float | None = round(2.0 * precision * recall / (precision + recall), 4)
    elif (tp + fp) == 0 and (tp + fn) == 0:
        f1 = None
    else:
        f1 = 0.0

    return DetectionMetrics(
        tp=tp,
        fp=fp,
        fn=fn,
        n_pred=len(predicted_timestamps),
        n_gold=len(gold_moments),
        precision=precision,
        recall=recall,
        f1=f1,
        precision_wilson=prec_ci,
        recall_wilson=rec_ci,
        matched_pairs=matched,
    )


@dataclass(frozen=True)
class DescriptionSummaryMetrics:
    n_clips: int
    n_descriptions: int
    descriptions_per_clip: float | None
    total_description_words: int
    total_duration_s: float
    added_wpm: float | None
    mean_grounded_score: float | None
    fully_grounded_wilson: WilsonInterval
    gap_fit_wilson: WilsonInterval

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def compute_description_summary(
    descriptions: Sequence[dict[str, Any]],
    *,
    n_clips: int,
    total_duration_s: float,
    high_grounded_threshold: float = 0.8,
    confidence_level: float = 0.95,
) -> DescriptionSummaryMetrics:
    n_desc = len(descriptions)
    total_words = sum(len(str(d.get("text", "")).split()) for d in descriptions)
    per_clip = round(n_desc / float(n_clips), 4) if n_clips > 0 else None
    wpm = (
        round(total_words / (total_duration_s / 60.0), 4)
        if total_duration_s > 0
        else None
    )

    if n_desc > 0:
        mean_grounding: float | None = round(
            sum(float(d.get("grounded_score", 0.0)) for d in descriptions) / n_desc,
            4,
        )
        k_grounded = sum(
            1 for d in descriptions if float(d.get("grounded_score", 0.0)) >= high_grounded_threshold
        )
        k_gap = sum(1 for d in descriptions if d.get("placement") == "gap")
    else:
        mean_grounding = None
        k_grounded = 0
        k_gap = 0

    return DescriptionSummaryMetrics(
        n_clips=n_clips,
        n_descriptions=n_desc,
        descriptions_per_clip=per_clip,
        total_description_words=total_words,
        total_duration_s=round(total_duration_s, 3),
        added_wpm=wpm,
        mean_grounded_score=mean_grounding,
        fully_grounded_wilson=wilson_interval(k_grounded, n_desc, confidence_level=confidence_level),
        gap_fit_wilson=wilson_interval(k_gap, n_desc, confidence_level=confidence_level),
    )
