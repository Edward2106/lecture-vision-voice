"""WebVTT caption formatter compatible with `web/src/lib/vtt.ts`.
Splits long ASR segments along word timestamps so cues stay readable on screen and in transcripts.
"""

from __future__ import annotations

from pathlib import Path

from pipeline.config import VTTConfig
from pipeline.schemas import TranscriptSegment, WordTimestamp


def format_vtt_timestamp(seconds: float) -> str:
    clamped = max(0.0, float(seconds))
    total_ms = int(round(clamped * 1000))
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{ms:03d}"


def _clean_cue_text(text: str) -> str:
    # Preserve math inequalities (`0 < x and x > 1`); escape WebVTT cue timing arrow `-->` if spoken/OCR'd.
    cleaned = " ".join(text.replace("-->", "->").split())
    return cleaned.strip()


def _split_words_into_cues(
    words: list[WordTimestamp],
    max_duration_s: float,
    max_chars: int,
) -> list[tuple[float, float, str]]:
    cues: list[tuple[float, float, str]] = []
    bucket: list[WordTimestamp] = []
    bucket_len = 0

    for w in words:
        token = w.word.strip()
        if not token:
            continue
        added_len = len(token) if not bucket else len(token) + 1
        would_exceed_chars = bool(bucket) and (bucket_len + added_len > max_chars)
        would_exceed_dur = bool(bucket) and ((w.end - bucket[0].start) > max_duration_s)
        if would_exceed_chars or would_exceed_dur:
            text = _clean_cue_text(" ".join(item.word.strip() for item in bucket))
            if text:
                cues.append((bucket[0].start, max(bucket[0].start + 0.05, bucket[-1].end), text))
            bucket = [w]
            bucket_len = len(token)
        else:
            bucket.append(w)
            bucket_len += added_len

    if bucket:
        text = _clean_cue_text(" ".join(item.word.strip() for item in bucket))
        if text:
            cues.append((bucket[0].start, max(bucket[0].start + 0.05, bucket[-1].end), text))
    return cues


def segments_to_vtt(
    segments: list[TranscriptSegment],
    config: VTTConfig | None = None,
) -> str:
    """Formats ASR transcript segments into a valid WebVTT string."""
    cfg = config or VTTConfig()
    cues: list[tuple[float, float, str]] = []

    for seg in sorted(segments, key=lambda s: (s.start, s.end)):
        raw_text = _clean_cue_text(seg.text)
        if not raw_text:
            continue
        seg_dur = max(0.05, seg.end - seg.start)
        if seg.words and (seg_dur > cfg.max_cue_duration_s or len(raw_text) > cfg.max_cue_chars):
            cues.extend(
                _split_words_into_cues(seg.words, cfg.max_cue_duration_s, cfg.max_cue_chars)
            )
        elif len(raw_text) > cfg.max_cue_chars:
            # Proportional word-split fallback when word timestamps are absent
            tokens = raw_text.split(" ")
            chunks: list[str] = []
            cur: list[str] = []
            cur_len = 0
            for tok in tokens:
                add = len(tok) if not cur else len(tok) + 1
                if cur and cur_len + add > cfg.max_cue_chars:
                    chunks.append(" ".join(cur))
                    cur = [tok]
                    cur_len = len(tok)
                else:
                    cur.append(tok)
                    cur_len += add
            if cur:
                chunks.append(" ".join(cur))
            total_chars = max(1, sum(len(c) for c in chunks))
            t_cursor = seg.start
            for idx, chunk in enumerate(chunks):
                frac = len(chunk) / total_chars
                t_end = seg.end if idx == len(chunks) - 1 else round(t_cursor + seg_dur * frac, 3)
                cues.append((t_cursor, max(t_cursor + 0.05, t_end), chunk))
                t_cursor = t_end
        else:
            cues.append((seg.start, max(seg.start + 0.05, seg.end), raw_text))

    lines = ["WEBVTT", ""]
    for idx, (start, end, text) in enumerate(cues, start=1):
        lines.append(f"cue-{idx}")
        lines.append(f"{format_vtt_timestamp(start)} --> {format_vtt_timestamp(end)}")
        lines.append(text)
        lines.append("")
    return "\n".join(lines)


def write_vtt(
    segments: list[TranscriptSegment],
    out_path: str | Path,
    config: VTTConfig | None = None,
) -> Path:
    dst = Path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(segments_to_vtt(segments, config=config), encoding="utf-8")
    return dst
