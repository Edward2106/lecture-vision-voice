import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  effectiveVolume,
  enqueue,
  eligibleDescriptions,
  initialCursor,
  pickLocalVoice,
  planDescription,
  resetCursor,
  seekCursor,
  spokenText,
  takeNext,
  tick,
  type Cursor,
  type DescriptionLevel,
  type DescriptionMode,
} from "@/lib/scheduler";
import { validateSpeechRate } from "@/lib/settings";
import type { EffectiveDescription } from "@/lib/storage";

/**
 * Playback & scheduling policies enforced by `useDescriptionEngine`:
 *
 * 1. `t = 0`: `initialCursor()` starts at `{ t: 0, inclusive: true }`, so a description at `t = 0`
 *    fires immediately once playback starts (`playing` / `timeupdate`), then advances to `inclusive: false`.
 * 2. Exact seek target: `seekCursor(target)` uses `{ t: target, inclusive: true }`. Seeking to `d.t`
 *    fires `d` once when playback runs at or crosses `target` (immediately if seeking while playing,
 *    or upon pressing Play if seeking while paused).
 * 3. Forward / backward seek: `seeking` and `seeked` cancel active/queued work and reset the cursor to
 *    `seekCursor(video.currentTime)`. Forward seeks never replay skipped items; backward seeks allow
 *    later crossings to fire again.
 * 4. Duplicate suppression: `enqueue` excludes IDs already in `queue` OR currently active (`activeId`),
 *    and `tick` sets `inclusive: false` at `now` so repeated `timeupdate` events at the same timestamp
 *    never double-fire.
 * 5. Overlap & collision serialization: only one description runs at a time (`busy`). Consecutive
 *    `pauseVideo` items keep the video paused across the batch without play/pause thrashing; `gap` and
 *    `pause` collisions run FIFO without speaking simultaneously.
 * 6. Queue cancellation: `cancelAll()` aborts active audio/speech/timers, clears `queue`, clears polite
 *    announcements, and restores volume on seek, user pause, video ended, mode change, detail-level
 *    change, pack change, disable, and unmount.
 * 7. Mid-description user Play / Pause: automatic resume occurs only if the video was playing before the
 *    engine paused it and the user neither paused nor sought. Pressing Play mid-description switches to
 *    ducked playback while finishing; pressing Pause mid-description cancels active/queued descriptions
 *    and keeps the video paused.
 * 8. Volume ducking: `video.volume` is always derived from the user's latest chosen `volume` (including
 *    changes made while ducked) and synchronously restored on completion, error, cancel, and unmount.
 * 9. Autoplay & local TTS fallbacks: `NotAllowedError` from `audio.play()` degrades directly to the
 *    polite text-announcement path with a status notice. Missing/failed audio degrades to local-only
 *    `speechSynthesis` (`localService === true`, waiting briefly for late `voiceschanged`), which in
 *    turn degrades to text announcement if unavailable or failed.
 */

type StepResult = "done" | "aborted" | "failed" | "unavailable" | "not-allowed";

const VOICE_LOAD_TIMEOUT_MS = 500;

function waitAbortable(ms: number, signal: AbortSignal): Promise<StepResult> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve("aborted");
    const onAbort = () => {
      clearTimeout(id);
      resolve("aborted");
    };
    const id = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve("done");
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function loadVoices(synth: SpeechSynthesis, signal: AbortSignal): Promise<SpeechSynthesisVoice[]> {
  const initial = synth.getVoices();
  if (initial.length > 0 || signal.aborted) return Promise.resolve(initial);
  if (typeof synth.addEventListener !== "function") return Promise.resolve(initial);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      synth.removeEventListener("voiceschanged", onVoices);
      signal.removeEventListener("abort", finish);
      resolve(synth.getVoices());
    };
    const onVoices = () => {
      if (synth.getVoices().length > 0) finish();
    };
    const timer = setTimeout(finish, VOICE_LOAD_TIMEOUT_MS);
    synth.addEventListener("voiceschanged", onVoices);
    signal.addEventListener("abort", finish, { once: true });
  });
}

async function speak(text: string, lang: string, rate: number, signal: AbortSignal): Promise<StepResult> {
  if (signal.aborted) return "aborted";
  if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
    return "unavailable";
  }
  const synth = window.speechSynthesis;
  const voices = await loadVoices(synth, signal);
  if (signal.aborted) return "aborted";
  const voice = pickLocalVoice(voices, lang);
  if (!voice) return "unavailable";

  return new Promise((resolve) => {
    if (signal.aborted) return resolve("aborted");
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = validateSpeechRate(rate);
    let settled = false;
    const maxSpeechMs = Math.max(8000, text.length * 150 + 4000);
    const finish = (r: StepResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      signal.removeEventListener("abort", onAbort);
      resolve(r);
    };
    const onAbort = () => {
      synth.cancel();
      finish("aborted");
    };
    const safetyTimer = setTimeout(() => {
      synth.cancel();
      finish("failed");
    }, maxSpeechMs);
    u.onend = () => finish("done");
    u.onerror = () => finish(signal.aborted ? "aborted" : "failed");
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      synth.speak(u);
    } catch {
      finish(signal.aborted ? "aborted" : "failed");
    }
  });
}

function playAudio(url: string, signal: AbortSignal): Promise<StepResult> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve("aborted");
    const audio = new Audio(url);
    let settled = false;
    const finish = (r: StepResult) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      audio.pause();
      audio.removeAttribute("src");
      try {
        audio.load();
      } catch {
        /* ignore cleanup errors in non-browser/mocked Audio */
      }
      resolve(r);
    };
    const onAbort = () => finish("aborted");
    audio.addEventListener("ended", () => finish("done"), { once: true });
    audio.addEventListener("error", () => finish(signal.aborted ? "aborted" : "failed"), { once: true });
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      const p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch((err: unknown) => {
          if (signal.aborted) return finish("aborted");
          const name = typeof err === "object" && err !== null && "name" in err ? String((err as { name: unknown }).name) : "";
          finish(name === "NotAllowedError" ? "not-allowed" : "failed");
        });
      }
    } catch (err: unknown) {
      if (signal.aborted) finish("aborted");
      else {
        const name = typeof err === "object" && err !== null && "name" in err ? String((err as { name: unknown }).name) : "";
        finish(name === "NotAllowedError" ? "not-allowed" : "failed");
      }
    }
  });
}

export interface EngineMessages {
  noLocalVoice?: () => string;
  autoplayBlocked?: () => string;
  audioFallbackTts?: (seconds: number) => string;
  resumeFailed?: () => string;
}

export interface EngineOptions {
  mediaSource?: string;
  videoRef: RefObject<HTMLMediaElement | null>;
  /** False when no playable media: the engine then stays idle. */
  enabled: boolean;
  /** Optional pack identifier so switching packs resets cursor and cancels work even if mode/level stay the same. */
  packId?: string;
  /** User's chosen volume (0..1). When provided, the engine synchronously applies ducking and restores on cancel/unmount. */
  volume?: number;
  /** Speech rate (0.5..2.0) applied to local speechSynthesis fallback utterances. */
  speechRate?: number;
  /** Localized status/error message builders (defaults to English). */
  messages?: EngineMessages;
  descriptions: readonly EffectiveDescription[];
  mode: DescriptionMode;
  level: DescriptionLevel;
  lang: string;
  resolveAudioUrl: (file: string) => string;
  announce: (text: string) => void;
  cancelAnnouncements: () => void;
  onStatus: (text: string) => void;
  onError: (text: string) => void;
}

export function useDescriptionEngine(o: EngineOptions) {
  const opts = useRef(o);
  opts.current = o;

  const [ducked, setDucked] = useState(false);
  const [active, setActive] = useState<EffectiveDescription | null>(null);

  const duckedRef = useRef(false);
  const activeIdRef = useRef<string | null>(null);
  const userVolumeRef = useRef(o.volume ?? 1);
  userVolumeRef.current = o.volume ?? 1;

  const cursor = useRef<Cursor>(initialCursor());
  const queue = useRef<EffectiveDescription[]>([]);
  const busy = useRef(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const seeking = useRef(false);
  const internalPause = useRef(false);
  const internalPlay = useRef(false);
  const pausedByEngine = useRef(false);
  const resumeAllowed = useRef(false);

  const syncVolume = useCallback((isDucked: boolean) => {
    duckedRef.current = isDucked;
    setDucked(isDucked);
    const v = opts.current.videoRef.current;
    if (v && opts.current.volume !== undefined) {
      v.volume = effectiveVolume(userVolumeRef.current, isDucked);
    }
  }, []);

  // Keep video.volume in sync whenever user changes volume (including mid-ducking).
  useEffect(() => {
    const v = o.videoRef.current;
    if (v && o.volume !== undefined) {
      v.volume = effectiveVolume(o.volume, duckedRef.current);
    }
  }, [o.volume, o.enabled, o.videoRef]);

  // Prime local speechSynthesis voice discovery in browsers that load voices lazily.
  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        /* ignore */
      }
    }
  }, []);

  const setActiveItem = useCallback((item: EffectiveDescription | null) => {
    activeIdRef.current = item?.id ?? null;
    setActive(item);
  }, []);

  const cancelAll = useCallback(() => {
    generation.current += 1;
    controller.current?.abort();
    controller.current = null;
    queue.current = [];
    busy.current = false;
    internalPause.current = false;
    internalPlay.current = false;
    pausedByEngine.current = false;
    resumeAllowed.current = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    opts.current.cancelAnnouncements();
    syncVolume(false);
    setActiveItem(null);
  }, [syncVolume, setActiveItem]);

  const hasQueuedPauseItem = useCallback((): boolean => {
    const mode = opts.current.mode;
    return queue.current.some((item) => {
      const p = planDescription(item, mode, { edited: item.edited });
      return p !== null && p.pauseVideo;
    });
  }, []);

  const run = useCallback(async (d: EffectiveDescription, signal: AbortSignal, gen: number) => {
    const isStale = () => signal.aborted || gen !== generation.current;
    const { mode, lang, speechRate, messages, resolveAudioUrl, announce, onStatus, onError } = opts.current;
    const rate = validateSpeechRate(speechRate ?? 1);
    const video = opts.current.videoRef.current;
    const plan = planDescription(d, mode, { edited: d.edited });
    if (!plan || !video || isStale()) return;

    if (plan.announce !== null) {
      announce(plan.announce);
      return;
    }

    setActiveItem(d);
    if (plan.pauseVideo) {
      syncVolume(false);
      if (!video.paused) {
        internalPause.current = true;
        pausedByEngine.current = true;
        resumeAllowed.current = true;
        video.pause();
        setTimeout(() => {
          internalPause.current = false;
        }, 0);
      }
    } else if (plan.duck) {
      syncVolume(true);
    }

    const label = spokenText(d);
    const holdMs = Math.max(2, d.duration_s) * 1000;
    const announceAndHold = async (statusMsg: string): Promise<StepResult> => {
      if (isStale()) return "aborted";
      onStatus(statusMsg);
      announce(label);
      return waitAbortable(holdMs, signal);
    };
    const speakOrShow = async (ttsText: string): Promise<StepResult> => {
      const r = await speak(ttsText, lang, rate, signal);
      if (r === "unavailable" || r === "failed") {
        return announceAndHold(
          messages?.noLocalVoice?.() ?? "No on-device voice is available, so the description is shown as text.",
        );
      }
      return r;
    };

    try {
      let prefixSpoken = false;
      if (plan.speechPrefix !== null) {
        const r = await speak(plan.speechPrefix, lang, rate, signal);
        if (isStale() || r === "aborted") return;
        prefixSpoken = r === "done";
      }
      if (plan.useAudio && d.audio !== null) {
        const r = await playAudio(resolveAudioUrl(d.audio), signal);
        if (isStale() || r === "aborted") return;
        if (r === "not-allowed") {
          await announceAndHold(
            messages?.autoplayBlocked?.() ?? "Browser blocked description audio; showing the description as text.",
          );
        } else if (r === "failed") {
          const secs = Math.round(d.t);
          onStatus(
            messages?.audioFallbackTts?.(secs) ??
              `Audio for the description at ${secs} seconds could not play; using the on-device voice instead.`,
          );
          await speakOrShow(prefixSpoken ? d.text : label);
        } else if (plan.speechPrefix !== null && !prefixSpoken) {
          // Audio played, but no local voice could speak "Possibly:" ahead of it — convey uncertainty via live region.
          announce(label);
        }
      } else if (plan.speechText !== null) {
        await speakOrShow(plan.speechText);
      }
    } finally {
      if (!isStale()) {
        syncVolume(false);
        setActiveItem(null);
        const keepPausedForNext = plan.pauseVideo && hasQueuedPauseItem();
        if (!keepPausedForNext) {
          const shouldResume = pausedByEngine.current && resumeAllowed.current && video.paused && !video.ended;
          pausedByEngine.current = false;
          resumeAllowed.current = false;
          if (shouldResume) {
            internalPlay.current = true;
            const p = video.play();
            setTimeout(() => {
              internalPlay.current = false;
            }, 0);
            if (p && typeof p.catch === "function") {
              p.catch(() => {
                if (gen === generation.current) {
                  onError(
                    opts.current.messages?.resumeFailed?.() ?? "The video could not resume. Press Play to continue.",
                  );
                }
              });
            }
          }
        }
      }
    }
  }, [hasQueuedPauseItem, setActiveItem, syncVolume]);

  const pump = useCallback(() => {
    const { next, rest } = takeNext(queue.current, busy.current);
    if (!next) return;
    queue.current = rest as EffectiveDescription[];
    busy.current = true;
    const gen = generation.current;
    const ctrl = new AbortController();
    controller.current = ctrl;
    void run(next as EffectiveDescription, ctrl.signal, gen).finally(() => {
      if (gen !== generation.current) return;
      busy.current = false;
      controller.current = null;
      pump();
    });
  }, [run]);

  // Media events.
  useEffect(() => {
    const video = o.videoRef.current;
    if (!video || !o.enabled) {
      cancelAll();
      return;
    }
    const checkDue = () => {
      if (seeking.current || video.seeking || video.paused) return;
      const eligible = eligibleDescriptions(opts.current.descriptions, opts.current.mode, opts.current.level);
      const r = tick(cursor.current, video.currentTime, eligible);
      cursor.current = r.cursor;
      if (r.due.length === 0) return;
      queue.current = enqueue(queue.current, r.due, activeIdRef.current) as EffectiveDescription[];
      pump();
    };
    const onSeeking = () => {
      seeking.current = true;
      cancelAll();
      cursor.current = seekCursor(video.currentTime);
    };
    const onSeeked = () => {
      seeking.current = false;
      cursor.current = seekCursor(video.currentTime);
      if (!video.paused) checkDue();
    };
    const onPlay = () => {
      if (internalPlay.current) {
        internalPlay.current = false;
        return;
      }
      // User manually pressed Play while paused for a description: respect user play and duck remaining description.
      if (busy.current && pausedByEngine.current) {
        pausedByEngine.current = false;
        resumeAllowed.current = false;
        syncVolume(true);
      }
    };
    const onPlaying = () => {
      checkDue();
    };
    const onPause = () => {
      if (internalPause.current) {
        internalPause.current = false;
        return;
      }
      // User pause (or end-triggered pause): cancel pending queue and active description, never auto-resume.
      cancelAll();
    };
    const onEnded = () => cancelAll();

    video.addEventListener("timeupdate", checkDue);
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("play", onPlay);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("timeupdate", checkDue);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
    };
  }, [o.videoRef, o.enabled, o.mediaSource, cancelAll, pump, syncVolume]);

  // Mode, detail level, or lecture pack change: drop pending work and reset crossing cursor.
  const prevPackId = useRef(o.packId);
  useEffect(() => {
    const packChanged = prevPackId.current !== o.packId;
    prevPackId.current = o.packId;
    cancelAll();
    if (packChanged) {
      cursor.current = initialCursor();
      return;
    }
    // At t=0 (initial mount or before playback) keep an inclusive cursor so a description at 0 still fires.
    const now = o.videoRef.current?.currentTime ?? 0;
    cursor.current = now <= 0 ? initialCursor() : resetCursor(now);
  }, [o.mode, o.level, o.packId, o.mediaSource, o.videoRef, cancelAll]);

  // Unmount cleanup: cancel active/queued work and restore user volume synchronously.
  useEffect(() => cancelAll, [cancelAll]);

  return { ducked, active, cancelAll, resumeAfterDescription: resumeAllowed };
}
