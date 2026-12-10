import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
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
import type { EffectiveDescription } from "@/lib/storage";

type StepResult = "done" | "aborted" | "failed" | "unavailable";

function waitAbortable(ms: number, signal: AbortSignal): Promise<StepResult> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve("aborted");
    const id = setTimeout(() => resolve("done"), ms);
    signal.addEventListener("abort", () => {
      clearTimeout(id);
      resolve("aborted");
    }, { once: true });
  });
}

function speak(text: string, lang: string, signal: AbortSignal): Promise<StepResult> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve("aborted");
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return resolve("unavailable");
    const voice = pickLocalVoice(window.speechSynthesis.getVoices(), lang);
    if (!voice) return resolve("unavailable");
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    let settled = false;
    const finish = (r: StepResult) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    u.onend = () => finish("done");
    u.onerror = () => finish(signal.aborted ? "aborted" : "failed");
    signal.addEventListener("abort", () => {
      window.speechSynthesis.cancel();
      finish("aborted");
    }, { once: true });
    window.speechSynthesis.speak(u);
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
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      resolve(r);
    };
    audio.addEventListener("ended", () => finish("done"));
    audio.addEventListener("error", () => finish("failed"));
    signal.addEventListener("abort", () => finish("aborted"), { once: true });
    audio.play().catch(() => finish(signal.aborted ? "aborted" : "failed"));
  });
}

export interface EngineOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** False when no playable video: the engine then stays idle. */
  enabled: boolean;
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

  const cursor = useRef<Cursor>(initialCursor());
  const queue = useRef<EffectiveDescription[]>([]);
  const busy = useRef(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const seeking = useRef(false);
  const internalPause = useRef(false);
  const resumeAllowed = useRef(false);

  const cancelAll = useCallback(() => {
    generation.current += 1;
    controller.current?.abort();
    controller.current = null;
    queue.current = [];
    busy.current = false;
    resumeAllowed.current = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    opts.current.cancelAnnouncements();
    setDucked(false);
    setActive(null);
  }, []);

  const run = useCallback(async (d: EffectiveDescription, signal: AbortSignal) => {
    const { mode, lang, resolveAudioUrl, announce, onStatus, onError } = opts.current;
    const video = opts.current.videoRef.current;
    const plan = planDescription(d, mode, { edited: d.edited });
    if (!plan || !video) return;
    if (plan.announce !== null) {
      announce(plan.announce);
      return;
    }
    setActive(d);
    let resume = false;
    if (plan.pauseVideo && !video.paused) {
      internalPause.current = true;
      video.pause();
      resume = true;
      resumeAllowed.current = true;
    }
    if (plan.duck) setDucked(true);
    const label = spokenText(d);
    const speakOrShow = async (text: string): Promise<StepResult> => {
      const r = await speak(text, lang, signal);
      if (r === "unavailable" || r === "failed") {
        onStatus("No on-device voice is available, so the description is shown as text.");
        announce(text);
        return waitAbortable(Math.max(2, d.duration_s) * 1000, signal);
      }
      return r;
    };
    try {
      if (plan.speechPrefix !== null) {
        const r = await speak(plan.speechPrefix, lang, signal);
        if (r === "aborted") return;
        if (r !== "done") announce(label);
      }
      if (plan.useAudio && d.audio !== null) {
        const r = await playAudio(resolveAudioUrl(d.audio), signal);
        if (r === "aborted") return;
        if (r === "failed") {
          onStatus(`Audio for the description at ${Math.round(d.t)} seconds could not play; using the on-device voice instead.`);
          await speakOrShow(label);
        }
      } else if (plan.speechText !== null) {
        await speakOrShow(plan.speechText);
      }
    } finally {
      setDucked(false);
      if (!signal.aborted) {
        setActive(null);
        if (resume && resumeAllowed.current && video.paused && !video.ended) {
          video.play().catch(() => onError("The video could not resume. Press Play to continue."));
        }
        resumeAllowed.current = false;
      }
    }
  }, []);

  const pump = useCallback(() => {
    const { next, rest } = takeNext(queue.current, busy.current);
    if (!next) return;
    queue.current = rest as EffectiveDescription[];
    busy.current = true;
    const gen = generation.current;
    const ctrl = new AbortController();
    controller.current = ctrl;
    void run(next as EffectiveDescription, ctrl.signal).finally(() => {
      if (gen !== generation.current) return;
      busy.current = false;
      controller.current = null;
      pump();
    });
  }, [run]);

  // Media events.
  useEffect(() => {
    const video = o.videoRef.current;
    if (!video || !o.enabled) return;
    const onTime = () => {
      if (seeking.current || video.paused) return;
      const eligible = eligibleDescriptions(opts.current.descriptions, opts.current.mode, opts.current.level);
      const r = tick(cursor.current, video.currentTime, eligible);
      cursor.current = r.cursor;
      if (r.due.length === 0) return;
      queue.current = enqueue(queue.current, r.due, null) as EffectiveDescription[];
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
    };
    const onPause = () => {
      if (internalPause.current) internalPause.current = false;
      else resumeAllowed.current = false;
    };
    const onEnded = () => cancelAll();
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
    };
  }, [o.videoRef, o.enabled, cancelAll, pump]);

  // Mode or filter change: drop pending work, and start crossing from here.
  useEffect(() => {
    cancelAll();
    // At t=0 (initial mount or before playback) keep an inclusive cursor so a description at 0 still fires.
    const now = o.videoRef.current?.currentTime ?? 0;
    cursor.current = now <= 0 ? initialCursor() : resetCursor(now);
  }, [o.mode, o.level, o.videoRef, cancelAll]);

  // Unmount or lecture change.
  useEffect(() => cancelAll, [cancelAll]);

  return { ducked, active, cancelAll };
}
