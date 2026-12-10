/**
 * Pure description scheduling. No DOM, timers or media here: the orchestration hook
 * (src/hooks/useDescriptionEngine.ts) feeds it media times and acts on its output.
 */
import type { Description } from "@/types/pack";

export type DescriptionMode = "off" | "audio" | "pause" | "text";
export type DescriptionLevel = "essential" | "all";

export const DESCRIPTION_MODES: readonly DescriptionMode[] = ["off", "audio", "pause", "text"];
export const MODE_LABELS: Record<DescriptionMode, string> = {
  off: "Off",
  audio: "Audio (mixed)",
  pause: "Pause and describe",
  text: "Text only",
};

/**
 * Largest forward jump (in media seconds) between two `timeupdate` ticks still treated
 * as continuous playback when no `seeking`/`seeked` event fired.
 *
 * Policy: authoritative `HTMLMediaElement` `seeking`/`seeked` events (and `video.seeking`)
 * are the primary seek signal for seeks of any size. This delta threshold exists solely as
 * a defensive fallback for anomalous unannounced jumps. At the maximum supported 2x speed
 * in a 1 Hz background-throttled tab, normal `timeupdate` deltas reach ~2.0–2.5 s, so 5 s
 * provides safe headroom without dropping descriptions while still catching large jumps.
 */
export const MAX_TICK_GAP_S = 5;

/** Lower bound of the next crossing interval. inclusive=true lets a description at exactly t fire. */
export interface Cursor {
  t: number;
  inclusive: boolean;
}

export const initialCursor = (): Cursor => ({ t: 0, inclusive: true });

/**
 * After a seek to `target`, descriptions at or after `target` may fire once playback
 * runs at or crosses them (`inclusive: true`). Seeking to the exact timestamp `d.t` of a
 * description therefore fires `d` once when playback is active at `target`.
 */
export const seekCursor = (target: number): Cursor => ({ t: Math.max(0, target), inclusive: true });

/** After a mode change, nothing at the current time fires; only later crossings do. */
export const resetCursor = (now: number): Cursor => ({ t: Math.max(0, now), inclusive: false });

export const compareDescriptions = (a: Description, b: Description) =>
  a.t - b.t || a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function eligibleDescriptions(
  descriptions: readonly Description[],
  mode: DescriptionMode,
  level: DescriptionLevel,
): Description[] {
  if (mode === "off") return [];
  return descriptions.filter((d) => level === "all" || d.priority === 1).sort(compareDescriptions);
}

export interface TickResult {
  cursor: Cursor;
  due: Description[];
}

/** Returns descriptions crossed between the cursor and now, in deterministic order. */
export function tick(cursor: Cursor, now: number, eligible: readonly Description[]): TickResult {
  if (!Number.isFinite(now)) return { cursor, due: [] };
  // A backward jump that bypassed the seek events: treat it as a seek.
  if (now < cursor.t) return { cursor: seekCursor(now), due: [] };
  // A large forward jump that bypassed the seek events: skip over, fire nothing.
  if (now - cursor.t > MAX_TICK_GAP_S) return { cursor: resetCursor(now), due: [] };
  const due = eligible
    .filter((d) => (cursor.inclusive ? d.t >= cursor.t : d.t > cursor.t) && d.t <= now)
    .sort(compareDescriptions);
  return { cursor: { t: now, inclusive: false }, due };
}

/** Adds due items to the queue, dropping any already queued or currently playing. */
export function enqueue(
  queue: readonly Description[],
  due: readonly Description[],
  activeId: string | null,
): Description[] {
  const seen = new Set(queue.map((d) => d.id));
  if (activeId !== null) seen.add(activeId);
  const next = [...queue];
  for (const d of due) {
    if (!seen.has(d.id)) {
      seen.add(d.id);
      next.push(d);
    }
  }
  return next.sort(compareDescriptions);
}

/** Only one description runs at a time: nothing is taken while busy. */
export function takeNext(
  queue: readonly Description[],
  busy: boolean,
): { next: Description | null; rest: Description[] } {
  if (busy || queue.length === 0) return { next: null, rest: [...queue] };
  const [next, ...rest] = queue;
  return { next: next ?? null, rest };
}

export interface DescriptionPlan {
  pauseVideo: boolean;
  duck: boolean;
  /** Play the prerecorded file. False when absent, stale after an edit, or in text mode. */
  useAudio: boolean;
  /** Spoken with the local voice before the audio file (uncertain items). */
  speechPrefix: string | null;
  /** Full text to speak with the local voice when no usable audio. */
  speechText: string | null;
  /** Text for the polite live region (text-only mode). */
  announce: string | null;
}

export const spokenText = (d: Pick<Description, "text" | "confidence_label">) =>
  d.confidence_label === "uncertain" ? `Possibly: ${d.text}` : d.text;

export function planDescription(
  d: Description,
  mode: DescriptionMode,
  opts: { edited: boolean },
): DescriptionPlan | null {
  if (mode === "off") return null;
  const label = spokenText(d);
  if (mode === "text") {
    return { pauseVideo: false, duck: false, useAudio: false, speechPrefix: null, speechText: null, announce: label };
  }
  const useAudio = d.audio !== null && !opts.edited;
  const pauseVideo = mode === "pause" || d.placement === "pause";
  return {
    pauseVideo,
    duck: !pauseVideo,
    useAudio,
    speechPrefix: useAudio && d.confidence_label === "uncertain" ? "Possibly:" : null,
    speechText: useAudio ? null : label,
    announce: null,
  };
}

export const DUCK_FACTOR = 0.3;

export function effectiveVolume(userVolume: number, ducked: boolean): number {
  const v = Math.min(1, Math.max(0, Number.isFinite(userVolume) ? userVolume : 1));
  return ducked ? v * DUCK_FACTOR : v;
}

export interface VoiceLike {
  lang: string;
  localService: boolean;
  default?: boolean;
}

/** Only on-device voices: network voices would send text to an outside service. */
export function pickLocalVoice<V extends VoiceLike>(voices: readonly V[], lang: string): V | null {
  const local = voices.filter((v) => v.localService);
  const base = lang.toLowerCase().split("-")[0] ?? "";
  const match = local.filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === base);
  return match.find((v) => v.default) ?? match[0] ?? null;
}
