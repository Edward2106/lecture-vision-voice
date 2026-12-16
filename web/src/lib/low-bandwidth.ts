import type { Language } from "@/lib/settings";
import type { PackSizes, Slide } from "@/types/pack";

/**
 * Returns the index of the active slide at playback time `t`:
 * - The last slide whose timestamp `slide.t <= t` (assuming slides sorted ascending by `t`;
 *   handles unsorted arrays defensively as well).
 * - Before the first slide (`t < firstSlide.t`) or when `slides` is empty, returns `-1`.
 */
export function activeSlideIndex(slides: readonly Slide[], t: number): number {
  if (slides.length === 0 || !Number.isFinite(t)) return -1;
  let bestIdx = -1;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    if (s && s.t <= t && s.t >= bestTime) {
      bestTime = s.t;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function formatByteSize(bytes: number, lang: Language): string {
  const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const gb = 1024 * 1024 * 1024;
  const mb = 1024 * 1024;
  const kb = 1024;
  if (bytes >= gb) return `${nf.format(bytes / gb)} GB`;
  if (bytes >= mb) return `${nf.format(bytes / mb)} MB`;
  if (bytes >= kb) return `${nf.format(bytes / kb)} KB`;
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(bytes)} B`;
}

export interface BandwidthSavingsEstimate {
  percent: string;
  savedBytes: number;
  savedFormatted: string;
  audioFormatted: string;
  videoFormatted: string;
}

/**
 * Computes estimated data savings ONLY when both `video_bytes` and `audio_bytes` exist,
 * are finite positive numbers, and `video_bytes > audio_bytes`. Otherwise returns `null`.
 */
export function computeBandwidthSavings(
  sizes: PackSizes | undefined,
  lang: Language,
): BandwidthSavingsEstimate | null {
  if (!sizes) return null;
  const { video_bytes: v, audio_bytes: a } = sizes;
  if (typeof v !== "number" || typeof a !== "number") return null;
  if (!Number.isFinite(v) || !Number.isFinite(a)) return null;
  if (v <= 0 || a <= 0 || v <= a) return null;

  const savedBytes = v - a;
  return {
    percent: new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 1 }).format(savedBytes / v),
    savedBytes,
    savedFormatted: formatByteSize(savedBytes, lang),
    audioFormatted: formatByteSize(a, lang),
    videoFormatted: formatByteSize(v, lang),
  };
}
