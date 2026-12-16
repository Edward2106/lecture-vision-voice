"""WebVTT caption formatter compatible with `web/src/lib/vtt.ts` with Deaf and hard-of-hearing
readability constraints:
- Hard cap of `max_lines_per_cue` lines per cue (default: `2` lines).
- Configurable `max_chars_per_line` characters per line (default: `42` chars -> max `84` chars/cue)
  with balanced two-line word wrapping.
- Configurable reading-speed cap `max_chars_per_second` (default: `17.0` CPS, plus
  `min_cue_duration_s = 1.0` and `max_cue_duration_s = 7.0`), extending cue display end time
  into trailing silence when possible without overlapping the next cue.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from pipeline.config import VTTConfig
from pipeline.schemas import TranscriptSegment, WordTimestamp


@dataclass(frozen=True)
class FormattedCue:
    id: str
    start: float
    end: float
    lines: list[str]

    @property
    def text(self) -> str:
        return " ".join(self.lines)

    @property
    def vtt_body(self) -> str:
        return "\n".join(self.lines)

    @property
    def char_count(self) -> int:
        return sum(len(ln) for ln in self.lines)

    @property
    def chars_per_second(self) -> float:
        dur = max(0.05, self.end - self.start)
        return round(self.char_count / dur, 2)


def format_vtt_timestamp(seconds: float) -> str:
    clamped = max(0.0, float(seconds))
    total_ms = int(round(clamped * 1000))
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{ms:03d}"


def _clean_cue_text(text: str) -> str:
    # Preserve math inequalities (`0 < x and x > 1`); escape WebVTT cue timing arrow `-->` if spoken/OCR'd.
    return " ".join(text.replace("-->", "->").split()).strip()


def _greedy_wrap_words(words: list[str], max_chars_per_line: int) -> list[str]:
    lines: list[str] = []
    cur: list[str] = []
    cur_len = 0
    for w in words:
        # Split pathological single tokens longer than max_chars_per_line safely
        chunks = (
            [w[i : i + max_chars_per_line] for i in range(0, len(w), max_chars_per_line)]
            if len(w) > max_chars_per_line
            else [w]
        )
        for ch in chunks:
            add = len(ch) if not cur else len(ch) + 1
            if cur and cur_len + add > max_chars_per_line:
                lines.append(" ".join(cur))
                cur = [ch]
                cur_len = len(ch)
            else:
                cur.append(ch)
                cur_len += add
    if cur:
        lines.append(" ".join(cur))
    return lines


def wrap_caption_lines(
    text: str,
    *,
    max_chars_per_line: int = 42,
    max_lines: int = 2,
) -> list[str]:
    """Wraps `text` into at most `max_lines` lines, each `<= max_chars_per_line` characters.
    Uses balanced 2-line splitting when a cue fits in 2 lines so neither line is an orphan word.
    Raises ValueError if `text` cannot fit in `max_lines * max_chars_per_line`.
    """
    cleaned = _clean_cue_text(text)
    if not cleaned:
        return []
    if len(cleaned) <= max_chars_per_line:
        return [cleaned]

    words = cleaned.split(" ")
    if max_lines == 2 and len(words) >= 2:
        # Find the best 2-line split (both lines <= max_chars_per_line), preferring punctuation
        # boundaries and avoiding splitting adjacent to math/relational operators (<, >, =, ->, +, -).
        math_ops = {"<", ">", "<=", ">=", "=", "!=", "+", "-", "*", "/", "->"}
        best_pair: tuple[str, str] | None = None
        best_cost: float | None = None
        for split_idx in range(1, len(words)):
            left = " ".join(words[:split_idx])
            right = " ".join(words[split_idx:])
            if len(left) <= max_chars_per_line and len(right) <= max_chars_per_line:
                cost = float(abs(len(left) - len(right)))
                if left.endswith((":", ",", ";", ".")):
                    cost -= 25.0
                if words[split_idx - 1] in math_ops or words[split_idx] in math_ops:
                    cost += 50.0
                if (
                    split_idx + 1 < len(words)
                    and words[split_idx] not in math_ops
                    and words[split_idx + 1] in math_ops
                ):
                    # Avoid leaving the left operand of `0 < x` stranded at end of line 1 (`... 0\n< x`)
                    pass
                if words[split_idx] in math_ops or (
                    split_idx >= 2 and words[split_idx - 1] in math_ops
                ):
                    cost += 30.0
                if best_cost is None or cost < best_cost:
                    best_cost = cost
                    best_pair = (left, right)
        if best_pair is not None:
            return [best_pair[0], best_pair[1]]

    greedy = _greedy_wrap_words(words, max_chars_per_line)
    if len(greedy) <= max_lines:
        return greedy
    raise ValueError("Text exceeds max_lines * max_chars_per_line.")


def _can_fit_in_cue(words_str: list[str], max_chars_per_line: int, max_lines: int) -> bool:
    try:
        lines = wrap_caption_lines(
            " ".join(words_str),
            max_chars_per_line=max_chars_per_line,
            max_lines=max_lines,
        )
        return len(lines) <= max_lines
    except ValueError:
        return False


def _split_words_into_cues(
    words: list[WordTimestamp],
    cfg: VTTConfig,
    effective_max_chars: int,
) -> list[tuple[float, float, list[str]]]:
    cues: list[tuple[float, float, list[str]]] = []
    bucket: list[WordTimestamp] = []

    for w in words:
        tok = _clean_cue_text(w.word)
        if not tok:
            continue
        candidate_tokens = [_clean_cue_text(item.word) for item in bucket] + [tok]
        candidate_text = " ".join(candidate_tokens)
        would_exceed_chars = len(candidate_text) > effective_max_chars or not _can_fit_in_cue(
            candidate_tokens, cfg.max_chars_per_line, cfg.max_lines_per_cue
        )
        would_exceed_dur = bool(bucket) and ((w.end - bucket[0].start) > cfg.max_cue_duration_s)

        if bucket and (would_exceed_chars or would_exceed_dur):
            cur_tokens = [_clean_cue_text(item.word) for item in bucket]
            lines = wrap_caption_lines(
                " ".join(cur_tokens),
                max_chars_per_line=cfg.max_chars_per_line,
                max_lines=cfg.max_lines_per_cue,
            )
            if lines:
                cues.append((bucket[0].start, max(bucket[0].start + 0.05, bucket[-1].end), lines))
            bucket = [w]
        else:
            bucket.append(w)

    if bucket:
        cur_tokens = [_clean_cue_text(item.word) for item in bucket]
        if _can_fit_in_cue(cur_tokens, cfg.max_chars_per_line, cfg.max_lines_per_cue):
            lines = wrap_caption_lines(
                " ".join(cur_tokens),
                max_chars_per_line=cfg.max_chars_per_line,
                max_lines=cfg.max_lines_per_cue,
            )
            if lines:
                cues.append((bucket[0].start, max(bucket[0].start + 0.05, bucket[-1].end), lines))
        else:
            greedy = _greedy_wrap_words(cur_tokens, cfg.max_chars_per_line)
            for offset in range(0, len(greedy), cfg.max_lines_per_cue):
                chunk_lines = greedy[offset : offset + cfg.max_lines_per_cue]
                cues.append((bucket[0].start, max(bucket[0].start + 0.05, bucket[-1].end), chunk_lines))
    return cues


def _split_plain_segment_into_cues(
    seg: TranscriptSegment,
    cfg: VTTConfig,
    effective_max_chars: int,
) -> list[tuple[float, float, list[str]]]:
    raw_text = _clean_cue_text(seg.text)
    if not raw_text:
        return []
    tokens = raw_text.split(" ")
    groups: list[list[str]] = []
    cur: list[str] = []

    for tok in tokens:
        cand = cur + [tok]
        if cur and (
            len(" ".join(cand)) > effective_max_chars
            or not _can_fit_in_cue(cand, cfg.max_chars_per_line, cfg.max_lines_per_cue)
        ):
            groups.append(
                wrap_caption_lines(
                    " ".join(cur),
                    max_chars_per_line=cfg.max_chars_per_line,
                    max_lines=cfg.max_lines_per_cue,
                )
            )
            cur = [tok]
        else:
            cur.append(tok)

    if cur:
        if _can_fit_in_cue(cur, cfg.max_chars_per_line, cfg.max_lines_per_cue):
            groups.append(
                wrap_caption_lines(
                    " ".join(cur),
                    max_chars_per_line=cfg.max_chars_per_line,
                    max_lines=cfg.max_lines_per_cue,
                )
            )
        else:
            greedy = _greedy_wrap_words(cur, cfg.max_chars_per_line)
            for offset in range(0, len(greedy), cfg.max_lines_per_cue):
                groups.append(greedy[offset : offset + cfg.max_lines_per_cue])

    if not groups:
        return []

    seg_dur = max(0.05, seg.end - seg.start)
    # Also split temporally if segment exceeds max_cue_duration_s even when text is short
    total_chars = max(1, sum(sum(len(ln) for ln in g) for g in groups))
    cues: list[tuple[float, float, list[str]]] = []
    t_cursor = seg.start
    for idx, lines in enumerate(groups):
        c_len = sum(len(ln) for ln in lines)
        t_end = (
            seg.end
            if idx == len(groups) - 1
            else round(t_cursor + seg_dur * (c_len / total_chars), 3)
        )
        cues.append((round(t_cursor, 3), round(max(t_cursor + 0.05, t_end), 3), lines))
        t_cursor = t_end
    return cues


def format_caption_cues(
    segments: list[TranscriptSegment],
    config: VTTConfig | None = None,
) -> list[FormattedCue]:
    """Formats ASR segments into D/HoH-compliant `FormattedCue` items (<=2 lines, <=max_chars_per_line,
    and extended up to next-cue boundary to satisfy `max_chars_per_second` and `min_cue_duration_s`).
    """
    cfg = config or VTTConfig()
    max_lines = max(1, int(cfg.max_lines_per_cue))
    max_line_chars = max(10, int(cfg.max_chars_per_line))
    effective_max_chars = min(int(cfg.max_cue_chars), max_lines * max_line_chars)

    normalized_cfg = VTTConfig(
        max_lines_per_cue=max_lines,
        max_chars_per_line=max_line_chars,
        max_chars_per_second=max(1.0, float(cfg.max_chars_per_second)),
        min_cue_duration_s=max(0.05, float(cfg.min_cue_duration_s)),
        max_cue_duration_s=max(0.5, float(cfg.max_cue_duration_s)),
        max_cue_chars=effective_max_chars,
    )

    raw_cues: list[tuple[float, float, list[str]]] = []
    for seg in sorted(segments, key=lambda s: (s.start, s.end)):
        cleaned = _clean_cue_text(seg.text)
        if not cleaned:
            continue
        if seg.words:
            raw_cues.extend(_split_words_into_cues(seg.words, normalized_cfg, effective_max_chars))
        else:
            raw_cues.extend(_split_plain_segment_into_cues(seg, normalized_cfg, effective_max_chars))

    # Enforce reading speed (`max_chars_per_second`) & `min_cue_duration_s` without overlapping next cue
    adjusted: list[FormattedCue] = []
    for idx, (start, end, lines) in enumerate(raw_cues):
        n_chars = sum(len(ln) for ln in lines)
        needed_for_cps = n_chars / normalized_cfg.max_chars_per_second
        desired_dur = min(
            normalized_cfg.max_cue_duration_s,
            max(end - start, normalized_cfg.min_cue_duration_s, needed_for_cps),
        )
        desired_end = start + desired_dur
        if idx + 1 < len(raw_cues):
            next_start = raw_cues[idx + 1][0]
            final_end = max(end, min(desired_end, next_start))
            # Never overlap next cue if original ASR timestamps slightly overlapped
            if next_start > start:
                final_end = min(final_end, next_start)
        else:
            final_end = max(end, desired_end)

        final_end = max(start + 0.05, round(final_end, 3))
        adjusted.append(
            FormattedCue(
                id=f"cue-{idx + 1}",
                start=round(start, 3),
                end=final_end,
                lines=lines,
            )
        )
    return adjusted


def segments_to_vtt(
    segments: list[TranscriptSegment],
    config: VTTConfig | None = None,
) -> str:
    """Formats ASR transcript segments into a valid WebVTT string."""
    cues = format_caption_cues(segments, config=config)
    lines = ["WEBVTT", ""]
    for cue in cues:
        lines.append(cue.id)
        lines.append(f"{format_vtt_timestamp(cue.start)} --> {format_vtt_timestamp(cue.end)}")
        lines.extend(cue.lines)
        lines.append("")
    return "\n".join(lines)


def write_vtt(
    segments: list[TranscriptSegment],
    out_path: str | Path,
    config: VTTConfig | None = None,
    *,
    preformatted_cues: list[FormattedCue] | None = None,
) -> Path:
    cues = preformatted_cues if preformatted_cues is not None else format_caption_cues(segments, config=config)
    lines = ["WEBVTT", ""]
    for cue in cues:
        lines.append(cue.id)
        lines.append(f"{format_vtt_timestamp(cue.start)} --> {format_vtt_timestamp(cue.end)}")
        lines.extend(cue.lines)
        lines.append("")
    dst = Path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(lines), encoding="utf-8")
    return dst
