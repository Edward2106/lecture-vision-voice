import { activeSlideIndex } from "@/lib/low-bandwidth";
import type { Cue } from "@/lib/vtt";
import type { Slide, TranscriptSegmentMeta } from "@/types/pack";

export interface CueSlideLink {
  slideIndex: number | null;
  slide: Slide | null;
  highlightedTerms: string[];
}

export interface TextHighlightPart {
  text: string;
  highlighted: boolean;
}

const WORD_CHAR_CLASS = "A-Za-z0-9_\\u00C0-\\u024F\\u1E00-\\u1EFF";

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchTranscriptSegment(
  cue: Cue,
  cueIndex: number,
  segments: readonly TranscriptSegmentMeta[],
): TranscriptSegmentMeta | null {
  const direct = segments[cueIndex];
  if (
    direct !== undefined &&
    Math.abs(direct.start - cue.start) <= 0.15 &&
    Math.abs(direct.end - cue.end) <= 0.15
  ) {
    return direct;
  }

  let best: TranscriptSegmentMeta | null = null;
  let bestOverlap = 0;
  for (const seg of segments) {
    const overlap = Math.min(cue.end, seg.end) - Math.max(cue.start, seg.start);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = seg;
    }
  }
  if (best !== null) return best;

  const cueMid = (cue.start + cue.end) / 2;
  let nearest: TranscriptSegmentMeta | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (const seg of segments) {
    const dist = Math.abs((seg.start + seg.end) / 2 - cueMid);
    if (dist <= 0.5 && dist < nearestDist) {
      nearestDist = dist;
      nearest = seg;
    }
  }
  return nearest;
}

/**
 * Resolves the slide thumbnail/index and highlighted slide-OCR domain terms for a WebVTT cue.
 * - Uses offline-computed `transcriptSegments` when present in `manifest.json`.
 * - Falls back backward-compatibly to `activeSlideIndex(slides, cue.start)` for legacy packs.
 */
export function resolveCueSlideLink(
  cue: Cue,
  cueIndex: number,
  slides: readonly Slide[],
  transcriptSegments?: readonly TranscriptSegmentMeta[],
): CueSlideLink {
  if (transcriptSegments !== undefined && transcriptSegments.length > 0) {
    const matched = matchTranscriptSegment(cue, cueIndex, transcriptSegments);
    if (matched !== null) {
      const idx =
        matched.slide_index !== null &&
        matched.slide_index >= 0 &&
        matched.slide_index < slides.length
          ? matched.slide_index
          : null;
      return {
        slideIndex: idx,
        slide: idx !== null ? (slides[idx] ?? null) : null,
        highlightedTerms: matched.highlighted_terms,
      };
    }
  }

  const fallbackIdx = activeSlideIndex(slides as Slide[], cue.start);
  const idx = fallbackIdx >= 0 ? fallbackIdx : null;
  return {
    slideIndex: idx,
    slide: idx !== null ? (slides[idx] ?? null) : null,
    highlightedTerms: [],
  };
}

/**
 * Splits `text` into plain and highlighted runs matching `terms` case-insensitively on word boundaries.
 * Pure string splitting — never uses HTML injection.
 */
export function splitTextWithHighlights(
  text: string,
  terms: readonly string[],
): TextHighlightPart[] {
  if (!text) return [];
  const cleaned = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    ),
  ).sort((a, b) => b.length - a.length);

  if (cleaned.length === 0) {
    return [{ text, highlighted: false }];
  }

  const alternation = cleaned.map(escapeRegExp).join("|");
  const pattern = new RegExp(
    `(^|[^${WORD_CHAR_CLASS}])(${alternation})(?=$|[^${WORD_CHAR_CLASS}])`,
    "giu",
  );

  const parts: TextHighlightPart[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const prefix = match[1] ?? "";
    const matchedTerm = match[2] ?? "";
    if (!matchedTerm) continue;
    const termStart = match.index + prefix.length;
    const termEnd = termStart + matchedTerm.length;
    if (termStart > cursor) {
      parts.push({ text: text.slice(cursor, termStart), highlighted: false });
    }
    parts.push({ text: text.slice(termStart, termEnd), highlighted: true });
    cursor = termEnd;
  }
  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor), highlighted: false });
  }
  return parts.length > 0 ? parts : [{ text, highlighted: false }];
}
