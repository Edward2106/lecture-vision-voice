"""Description placement engine (`"gap"` vs `"pause"`).

Algorithm:
1. Convert ASR/VAD `SilenceInterval`s `[s.start, s.end]` into usable free windows
   `[s.start + pad, s.end - pad]` (keeping `pad = silence_padding_s` clear of adjacent speech).
2. Process verified descriptions in ascending order of their cue timestamp `t`:
   - Search free silence windows overlapping `[t - lookback_s, t + max_delay_s]`.
   - For a candidate window `[free_start, free_end]`, the earliest valid trigger timestamp is
     `slot_start = max(free_start, t - lookback_s)`.
   - If `slot_start <= t + max_delay_s` AND `slot_start + duration_s <= free_end`:
       * Assign `placement = "gap"` and `placed_t = round(slot_start, 3)`.
       * Advance `free_start = slot_start + duration_s + pad` so a subsequent back-to-back
         description cannot collide with the same audio segment.
   - Otherwise (no silence near `t`, description longer than every nearby silence, or prior
     back-to-back gap already consumed the silence):
       * Assign `placement = "pause"` at `placed_t = round(max(0.0, t), 3)`.
"""

from __future__ import annotations

from typing import Sequence

from pipeline.config import PlacementConfig
from pipeline.schemas import (
    GeneratedDescription,
    GroundingVerification,
    PlacedDescription,
    Placement,
    SilenceInterval,
    SynthesizedAudio,
)


def place_descriptions(
    descriptions: Sequence[GeneratedDescription],
    verifications: Sequence[GroundingVerification],
    synthesized_audios: Sequence[SynthesizedAudio],
    silences: Sequence[SilenceInterval],
    config: PlacementConfig | None = None,
) -> list[PlacedDescription]:
    cfg = config or PlacementConfig()
    pad = max(0.0, cfg.silence_padding_s)

    free_windows: list[list[float]] = []
    for iv in sorted(silences, key=lambda s: (s.start, s.end)):
        fs = iv.start + pad
        fe = iv.end - pad
        if fe > fs:
            free_windows.append([fs, fe])

    ver_by_id = {v.gap_id: v for v in verifications}
    aud_by_id = {a.description_id: a for a in synthesized_audios}

    ordered = sorted(descriptions, key=lambda d: (d.t, d.priority, d.gap_id))
    placed: list[PlacedDescription] = []

    for idx, desc in enumerate(ordered, start=1):
        ver = ver_by_id[desc.gap_id]
        if ver.dropped:
            continue
        aud = aud_by_id[desc.gap_id]
        dur = round(max(0.05, float(aud.duration_s)), 3)

        chosen_placement: Placement = "pause"
        chosen_t = round(max(0.0, float(desc.t)), 3)

        earliest_allowed = max(0.0, desc.t - cfg.lookback_s)
        latest_allowed = desc.t + cfg.max_delay_s

        for win in free_windows:
            free_start, free_end = win[0], win[1]
            if free_end < earliest_allowed or free_start > latest_allowed:
                continue
            slot_start = max(free_start, earliest_allowed)
            if slot_start <= latest_allowed and (slot_start + dur) <= free_end + 1e-6:
                chosen_placement = "gap"
                chosen_t = round(slot_start, 3)
                win[0] = slot_start + dur + pad
                break

        out_id = f"d{idx}"
        placed.append(
            PlacedDescription(
                id=out_id,
                t=chosen_t,
                text=ver.text,
                audio=aud.rel_path,
                duration_s=dur,
                placement=chosen_placement,
                priority=desc.priority,
                source=desc.source,
                grounded_score=round(ver.grounded_score, 4),
                confidence_label=ver.confidence_label,
            )
        )

    return placed
