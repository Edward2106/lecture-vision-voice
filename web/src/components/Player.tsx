import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorNotice, StatusNotice } from "@/components/Notices";
import { useSettings } from "@/context/SettingsContext";
import { useAnnouncer } from "@/hooks/useAnnouncer";
import { useDescriptionEngine } from "@/hooks/useDescriptionEngine";
import { useI18n, type TranslationKey } from "@/i18n";
import { activeSlideIndex, computeBandwidthSavings } from "@/lib/low-bandwidth";
import { assetExists, formatTime, packUrl } from "@/lib/packs";
import { DESCRIPTION_MODES, effectiveVolume, type DescriptionMode } from "@/lib/scheduler";
import {
  MAX_EDIT_LENGTH, buildExport, effectiveDescriptions, loadEdits, saveEdits,
  type DescriptionSettings, type EffectiveDescription,
} from "@/lib/storage";
import { resolveCueSlideLink, splitTextWithHighlights } from "@/lib/transcript-links";
import { activeCueIndex, parseVtt, type Cue } from "@/lib/vtt";
import type { PackManifest } from "@/types/pack";

type Check = "checking" | "present" | "missing";
type CaptionsErrorKind = "missing" | "invalid" | null;

interface MediaRestoreSnapshot {
  token: number;
  time: number;
  wasPlaying: boolean;
  rate: number;
  volume: number;
  muted: boolean;
}

function bindCaptionTrack(element: HTMLTrackElement | null) {
  if (!element) return;
  const separateTouchingCues = () => {
    // Chromium can retain the preceding caption after a seek to a shared cue boundary.
    const cues = Array.from(element.track.cues ?? []);
    for (const [i, cue] of cues.entries()) {
      if (cue.endTime === cues[i + 1]?.startTime && cue.endTime - cue.startTime > 0.001) {
        cue.endTime -= 0.001;
      }
    }
  };
  if (element.readyState === HTMLTrackElement.LOADED) separateTouchingCues();
  else element.addEventListener("load", separateTouchingCues, { once: true });
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const btn = "min-h-11 min-w-11 rounded-md border-2 border-border bg-background px-3 py-2 font-bold disabled:opacity-60";

const MODE_KEY_MAP: Record<DescriptionMode, TranslationKey> = {
  off: "player.mode.off",
  audio: "player.mode.audio",
  pause: "player.mode.pause",
  text: "player.mode.text",
};

export function Player({
  id,
  manifest,
  onOpenSettings,
  resolveAsset,
}: {
  id: string;
  manifest: PackManifest;
  onOpenSettings?: () => void;
  resolveAsset?: (file: string) => string;
}) {
  const { lecture, files, slides, sizes } = manifest;
  const asset = useCallback((file: string) => resolveAsset ? resolveAsset(file) : packUrl(id, file), [id, resolveAsset]);
  const mediaRef = useRef<HTMLMediaElement | null>(null);

  const [videoCheck, setVideoCheck] = useState<Check>("checking");
  const [videoError, setVideoError] = useState(false);
  const [audioCheck, setAudioCheck] = useState<Check>("checking");
  const [audioError, setAudioError] = useState(false);

  const [cues, setCues] = useState<Cue[] | null>(null);
  const [captionsErrorKind, setCaptionsErrorKind] = useState<CaptionsErrorKind>(null);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [announceSlides, setAnnounceSlides] = useState(false);
  const [slideLinked, setSlideLinked] = useState(true);

  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(lecture.duration_s);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);

  const { settings: globalSettings, hydrated, updateSettings: patchGlobalSettings, openSettings } = useSettings();
  const { lang, t } = useI18n();
  const lowBandwidth = globalSettings.lowBandwidth;

  const settings: DescriptionSettings = useMemo(
    () => ({ mode: globalSettings.descriptionMode, level: globalSettings.detailLevel }),
    [globalSettings.descriptionMode, globalSettings.detailLevel],
  );
  const large = globalSettings.captionSize === "large" || globalSettings.captionSize === "xlarge";
  const lastMode = useRef<DescriptionMode>("audio");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [editing, setEditing] = useState<EffectiveDescription | null>(null);
  const [draft, setDraft] = useState("");
  const helpOpenerRef = useRef<HTMLElement | null>(null);
  const editOpenerRef = useRef<HTMLElement | null>(null);
  const announcer = useAnnouncer();

  // Track live playback state so switching between video and low-bandwidth audio preserves state cleanly.
  const liveStateRef = useRef({ time: 0, playing: false, rate: 1, volume: 1, muted: false });
  liveStateRef.current = { time, playing, rate, volume, muted };
  const switchTokenRef = useRef(0);
  const pendingRestoreRef = useRef<MediaRestoreSnapshot | null>(null);


  const spokenTime = useCallback(
    (seconds: number) => {
      const total = Math.max(0, Math.round(seconds));
      const m = Math.floor(total / 60);
      const s = total % 60;
      return t("player.spokenDuration", { m, s });
    },
    [t],
  );

  const openHelp = () => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      helpOpenerRef.current = document.activeElement;
    }
    setHelpOpen(true);
  };

  useEffect(() => {
    if (globalSettings.descriptionMode !== "off") {
      lastMode.current = globalSettings.descriptionMode;
    }
  }, [globalSettings.descriptionMode]);

  useEffect(() => {
    setEdits(loadEdits(id));
  }, [id]);

  // Captions fetch (needed in both video and low-bandwidth modes).
  useEffect(() => {
    let live = true;
    setCues(null);
    setCaptionsErrorKind(null);
    void (async () => {
      try {
        const res = await fetch(asset(files.captions));
        const text = await res.text();
        if (!res.ok || text.trimStart().startsWith("<")) throw new Error("missing");
        const r = parseVtt(text);
        if (!live) return;
        if (r.ok) {
          setCaptionsErrorKind(null);
          setCues(r.cues);
        } else {
          setCues([]);
          setCaptionsErrorKind("invalid");
        }
      } catch {
        if (live) {
          setCues([]);
          setCaptionsErrorKind("missing");
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [id, files.captions, asset]);

  // Media existence check: NEVER send any request (even HEAD) for the video file when lowBandwidth is true!
  useEffect(() => {
    if (!hydrated) return;
    let live = true;
    if (lowBandwidth) {
      setVideoCheck("checking");
      setVideoError(false);
      setAudioError(false);
      const audioFile = files.audio;
      if (!audioFile) {
        setAudioCheck("missing");
        return () => {
          live = false;
        };
      }
      setAudioCheck("checking");
      void assetExists(asset(audioFile)).then((ok) => {
        if (live) setAudioCheck(ok ? "present" : "missing");
      });
    } else {
      setAudioCheck("checking");
      setVideoCheck("checking");
      setVideoError(false);
      void assetExists(asset(files.video)).then((ok) => {
        if (live) setVideoCheck(ok ? "present" : "missing");
      });
    }
    return () => {
      live = false;
    };
  }, [id, files.video, files.audio, lowBandwidth, hydrated, asset]);

  const captionsError =
    captionsErrorKind === "missing"
      ? t("player.captionsMissing", { url: asset(files.captions) })
      : captionsErrorKind === "invalid"
        ? t("player.captionsInvalidVtt")
        : null;

  const descriptions = useMemo(() => effectiveDescriptions(manifest.descriptions, edits), [manifest.descriptions, edits]);
  const videoOk = !lowBandwidth && videoCheck === "present" && !videoError;
  const audioOk = lowBandwidth && Boolean(files.audio) && audioCheck === "present" && !audioError;
  const mediaOk = lowBandwidth ? audioOk : videoOk;

  const engineMessages = useMemo(
    () => ({
      noLocalVoice: () => t("player.status.noLocalVoice"),
      autoplayBlocked: () => t("player.status.autoplayBlocked"),
      audioFallbackTts: (seconds: number) => t("player.status.audioFallbackTts", { seconds }),
      resumeFailed: () => t("player.status.resumeFailed"),
    }),
    [t],
  );

  const engine = useDescriptionEngine({
    videoRef: mediaRef,
    enabled: mediaOk,
    packId: id,
    mediaSource: lowBandwidth ? files.audio ?? "" : files.video,
    volume,
    speechRate: globalSettings.speechRate,
    messages: engineMessages,
    descriptions,
    mode: settings.mode,
    level: settings.level,
    lang: lecture.lang,
    resolveAudioUrl: (f) => asset(f),
    announce: announcer.say,
    cancelAnnouncements: announcer.cancel,
    onStatus: setStatus,
    onError: setStatus,
  });

  const resumeAfterDescription = engine.resumeAfterDescription;
  const detachedMedia = useRef<HTMLMediaElement | null>(null);
  const bindMedia = useCallback((next: HTMLMediaElement | null) => {
    const previous = mediaRef.current;
    if (previous && previous !== next) {
      const pending = pendingRestoreRef.current;
      pendingRestoreRef.current = {
        token: ++switchTokenRef.current,
        time: pending?.time ?? previous.currentTime,
        wasPlaying: pending?.wasPlaying ?? ((!previous.paused || resumeAfterDescription.current) && !previous.ended),
        rate: liveStateRef.current.rate,
        volume: liveStateRef.current.volume,
        muted: liveStateRef.current.muted,
      };
      mediaRef.current = null;
      detachedMedia.current = previous;
      queueMicrotask(() => {
        // StrictMode can reattach the same node before this commit finishes.
        if (previous.isConnected || previous === mediaRef.current) return;
        previous.removeAttribute("src");
        previous.load();
      });
    }
    if (next && next === detachedMedia.current) pendingRestoreRef.current = null;
    if (next) detachedMedia.current = null;
    mediaRef.current = next;
  }, [resumeAfterDescription]);

  const applyPendingRestore = useCallback(
    (el: HTMLMediaElement) => {
      const snap = pendingRestoreRef.current;
      if (el !== mediaRef.current || !snap || snap.token !== switchTokenRef.current) return;
      pendingRestoreRef.current = null;
      const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
      const targetTime = Math.min(Math.max(0, snap.time), maxDur > 0 ? maxDur : Math.max(0, snap.time));
      el.playbackRate = snap.rate;
      el.muted = snap.muted;
      el.volume = effectiveVolume(snap.volume, engine.ducked);
      el.currentTime = targetTime;
      setTime(targetTime);
      setRate(snap.rate);
      setMuted(snap.muted);
      if (snap.wasPlaying) {
        el.play().catch(() => {
          if (mediaRef.current !== el || snap.token !== switchTokenRef.current) return;
          setPlaying(false);
          setStatus(t("player.status.playFailed"));
        });
      } else {
        el.pause();
        setPlaying(false);
      }
    },
    [duration, engine.ducked, t],
  );

  // If the newly mounted media element already has metadata ready (e.g. cached or jsdom), restore immediately.
  useEffect(() => {
    const el = mediaRef.current;
    if (el && mediaOk && el.readyState >= 1 && pendingRestoreRef.current) {
      applyPendingRestore(el);
    }
  }, [mediaOk, lowBandwidth, applyPendingRestore]);

  useEffect(() => {
    const el = mediaRef.current;
    if (el) el.volume = effectiveVolume(volume, engine.ducked);
  }, [volume, engine.ducked, mediaOk]);

  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !("textTracks" in el) || !el.textTracks) return;
    for (const track of Array.from(el.textTracks)) track.mode = captionsOn ? "showing" : "hidden";
  }, [captionsOn, videoOk]);

  const slideIdx = useMemo(() => activeSlideIndex(slides, time), [slides, time]);
  const prevAnnouncedSlideRef = useRef<number>(-1);
  useEffect(() => {
    if (!lowBandwidth || !announceSlides) {
      prevAnnouncedSlideRef.current = slideIdx;
      return;
    }
    if (slideIdx >= 0 && slideIdx !== prevAnnouncedSlideRef.current) {
      prevAnnouncedSlideRef.current = slideIdx;
      const s = slides[slideIdx];
      if (s && !engine.active) {
        announcer.say(t("lowBw.slideAnnouncement", { index: slideIdx + 1, text: s.ocr_text }));
      }
    } else if (slideIdx < 0) {
      prevAnnouncedSlideRef.current = -1;
    }
  }, [lowBandwidth, announceSlides, slideIdx, slides, engine.active, announcer, t]);

  const savings = useMemo(() => computeBandwidthSavings(sizes, lang), [sizes, lang]);

  const updateSettings = (s: DescriptionSettings) => {
    if (s.mode !== "off") lastMode.current = s.mode;
    patchGlobalSettings({ descriptionMode: s.mode, detailLevel: s.level });
  };
  const toggleDescriptions = () => {
    const mode = settings.mode === "off" ? lastMode.current : "off";
    updateSettings({ ...settings, mode });
    setStatus(t("player.status.descriptionsMode", { mode: t(MODE_KEY_MAP[mode]) }));
  };

  const seek = useCallback(
    (targetTime: number) => {
      const el = mediaRef.current;
      if (!el) return;
      const upper = Number.isFinite(el.duration)
        ? el.duration
        : Number.isFinite(duration) && duration > 0
          ? duration
          : Math.max(0, targetTime);
      const clamped = Math.min(Math.max(0, targetTime), upper);
      el.currentTime = clamped;
      setTime(clamped);
    },
    [duration],
  );
  const seekBy = useCallback(
    (delta: number) => {
      const current = mediaRef.current ? mediaRef.current.currentTime : time;
      seek(current + delta);
    },
    [seek, time],
  );
  const togglePlay = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => setStatus(t("player.status.playFailed")));
    else el.pause();
  };
  const toggleMute = () => {
    const el = mediaRef.current;
    if (!el) return;
    const next = !el.muted;
    el.muted = next;
    setMuted(next);
    setStatus(next ? t("player.status.muted") : t("player.status.unmuted"));
  };
  const toggleCaptions = () => {
    if (captionsError) {
      setStatus(t("player.status.captionsUnavailable"));
      return;
    }
    setCaptionsOn((c) => {
      setStatus(c ? t("player.status.captionsOff") : t("player.status.captionsOn"));
      return !c;
    });
  };
  const fullscreen = () => {
    const el = document.getElementById("player-region");
    if (document.fullscreenElement) void document.exitFullscreen();
    else el?.requestFullscreen?.().catch(() => setStatus(t("player.status.fullscreenUnavailable")));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    const el = e.target as HTMLElement;
    if (!e.currentTarget.contains(el)) return;
    if (
      el.closest(
        "textarea, select, [contenteditable='true'], [role='slider'], [role='dialog'], input:not([type='radio']):not([type='checkbox']):not([type='button'])",
      )
    ) {
      return;
    }
    const k = e.key;
    if (k === " " && el.closest("button, a, [role='tab'], input[type='radio'], input[type='checkbox']")) return;
    const actions: Record<string, () => void> = {
      " ": togglePlay,
      k: togglePlay,
      j: () => seekBy(-10),
      l: () => seekBy(10),
      m: toggleMute,
      c: toggleCaptions,
      d: toggleDescriptions,
      "?": openHelp,
    };
    const key = k === "?" ? "?" : k.toLowerCase();
    const a = actions[key];
    if (!a) return;
    if (!mediaOk && key !== "d" && key !== "?") return;
    e.preventDefault();
    a();
  };

  const openEdit = (d: EffectiveDescription) => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      editOpenerRef.current = document.activeElement;
    }
    setEditing(d);
    setDraft(d.text);
  };
  const saveEdit = () => {
    if (!editing) return;
    const text = draft.trim();
    const next = { ...edits };
    if (text === "" || text === editing.original_text) delete next[editing.id];
    else next[editing.id] = text.slice(0, MAX_EDIT_LENGTH);
    setEdits(next);
    const ok = saveEdits(id, next);
    setStatus(ok ? t("player.status.editSaved") : t("player.status.editSaveFailed"));
    setEditing(null);
  };
  const download = () => {
    const blob = new Blob([JSON.stringify(buildExport(manifest, descriptions), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${lecture.id}-descriptions.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(t("player.status.downloaded"));
  };
  const setLargeText = (v: boolean) => {
    patchGlobalSettings({ captionSize: v ? "large" : "medium" });
  };

  const cueIdx = cues ? activeCueIndex(cues, time) : -1;
  const activeCue = cues && cueIdx >= 0 ? cues[cueIdx] : null;
  const currentSlide = slideIdx >= 0 ? slides[slideIdx] : null;
  const shown = descriptions.filter((d) => settings.level === "all" || d.priority === 1);

  const handleLoadedMetadata = (el: HTMLMediaElement) => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration);
    }
    applyPendingRestore(el);
  };

  return (
    <>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="player-heading" className="min-w-0">
          <h2 id="player-heading" className="sr-only">
            {t("player.heading")}
          </h2>
          <div
            id="player-region"
            role="group"
            aria-label={t("player.regionAria")}
            tabIndex={0}
            onKeyDown={onKeyDown}
            className="min-w-0 rounded-md border-2 border-border bg-background p-3"
          >
            {lowBandwidth ? (
              <div className="space-y-3">
                <div className="rounded-md border-2 border-border bg-secondary px-3 py-2">
                  <p className="font-bold">{t("lowBw.badge")}</p>
                  {savings && (
                    <p className="mt-1 text-sm">
                      {t("lowBw.savingsEstimate", {
                        saved: savings.savedFormatted,
                        percent: savings.percent,
                        audioSize: savings.audioFormatted,
                        videoSize: savings.videoFormatted,
                      })}
                    </p>
                  )}
                </div>

                {files.audio && audioCheck === "checking" && (
                  <StatusNotice>{t("player.checkingAudio")}</StatusNotice>
                )}

                {(!files.audio || audioCheck === "missing" || audioError) && (
                  <ErrorNotice title={t("lowBw.missingAudioTitle")}>
                    <p>{t("lowBw.missingAudioBody")}</p>
                    <button
                      type="button"
                      className={`${btn} mt-3`}
                      onClick={() => patchGlobalSettings({ lowBandwidth: false })}
                    >
                      {t("lowBw.switchToVideo")}
                    </button>
                  </ErrorNotice>
                )}

                {files.audio && audioCheck === "present" && !audioError && (
                  <>
                    <audio
                      ref={bindMedia}
                      src={asset(files.audio)}
                      preload="metadata"
                      muted={muted}
                      aria-label={t("player.audioAria", { title: lecture.title })}
                      onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                      onSeeked={(e) => setTime(e.currentTarget.currentTime)}
                      onLoadedMetadata={(e) => handleLoadedMetadata(e.currentTarget)}
                      onPlay={() => setPlaying(true)}
                      onPause={() => setPlaying(false)}
                      onEnded={() => setPlaying(false)}
                      onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
                      onRateChange={(e) => setRate(e.currentTarget.playbackRate)}
                      onError={() => setAudioError(true)}
                    />

                    <div className="rounded-md border-2 border-border bg-card p-3 text-card-foreground">
                      <h3 className="font-bold">{t("lowBw.slideSyncHeading")}</h3>
                      {slides.length === 0 ? (
                        <p className="mt-2">{t("player.noSlides")}</p>
                      ) : currentSlide === null || currentSlide === undefined ? (
                        <p className="mt-2">
                          {t("lowBw.beforeFirstSlide", { time: formatTime(slides[0]?.t ?? 0) })}
                        </p>
                      ) : (
                        <div className="mt-2 space-y-2">
                          {currentSlide.thumb && <img
                            key={currentSlide.thumb}
                            src={asset(currentSlide.thumb)}
                            onError={e => { e.currentTarget.hidden = true; }}
                            alt={currentSlide.ocr_text ? "" : t("lowBw.thumbnail", {index:slideIdx+1})}
                            className="w-full rounded-sm border border-border"
                          />}
                          <p>
                            <span className="font-bold">
                              {t("lowBw.currentSlideLabel", {
                                index: slideIdx + 1,
                                total: slides.length,
                                time: formatTime(currentSlide.t),
                              })}
                            </span>{" "}
                            {currentSlide.ocr_text || t("lowBw.noOcr")}
                          </p>
                        </div>
                      )}

                      {slides.length > 0 && (
                        <label className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            className="size-5 shrink-0"
                            checked={announceSlides}
                            onChange={(e) => setAnnounceSlides(e.target.checked)}
                          />
                          <span>{t("lowBw.announceSlidesCheckbox")}</span>
                        </label>
                      )}
                    </div>

                    {captionsOn && activeCue && (
                      <p className="caption-sized rounded-md border-2 border-border bg-secondary p-2">
                        {activeCue.text}
                      </p>
                    )}
                  </>
                )}
              </div>
            ) : (
              <>
                {videoCheck === "checking" && <StatusNotice>{t("player.checkingVideo")}</StatusNotice>}
                {(videoCheck === "missing" || videoError) && (
                  <ErrorNotice title={t("player.videoUnavailableTitle")}>
                    <p>{t("player.videoUnavailableBody", { url: asset(files.video) })}</p>
                  </ErrorNotice>
                )}
                {videoCheck === "present" && !videoError && (
                  <video
                    ref={bindMedia}
                    src={asset(files.video)}
                    preload="metadata"
                    playsInline
                    muted={muted}
                    className="aspect-video w-full bg-black"
                    aria-label={t("player.videoAria", { title: lecture.title })}
                    onClick={togglePlay}
                    onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                    onSeeked={(e) => setTime(e.currentTarget.currentTime)}
                    onLoadedMetadata={(e) => handleLoadedMetadata(e.currentTarget)}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onEnded={() => setPlaying(false)}
                    onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
                    onRateChange={(e) => setRate(e.currentTarget.playbackRate)}
                    onError={() => setVideoError(true)}
                  >
                    {cues && !captionsError && (
                      <track
                        kind="captions"
                        src={asset(files.captions)}
                        srcLang={lecture.lang}
                        label={t("player.captionsTrackLabel")}
                        ref={bindCaptionTrack}
                        default
                      />
                    )}
                  </video>
                )}
              </>
            )}

            {engine.active && settings.mode !== "text" && (
              <p className="caption-sized mt-2 rounded-md border-2 border-border p-2">
                <span className="font-bold">{t("player.describingLabel")}</span>{" "}
                {engine.active.confidence_label === "uncertain" && (
                  <span className="mr-1.5 inline-block rounded border border-border px-1.5 py-0.5 text-xs font-bold">
                    {t("player.uncertainBadge")}
                  </span>
                )}
                {engine.active.confidence_label === "uncertain" ? t("player.possiblyPrefix") + " " : ""}
                {engine.active.text}
              </p>
            )}

            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="font-bold">{t("player.position")}</span>
                <input
                  type="range"
                  className="mt-1 block min-h-11 w-full"
                  min={0}
                  max={duration || 0}
                  step={1}
                  value={Math.min(time, duration)}
                  disabled={!mediaOk}
                  onChange={(e) => seek(Number(e.target.value))}
                  aria-valuetext={t("player.positionValuetext", {
                    current: spokenTime(time),
                    total: spokenTime(duration),
                  })}
                />
              </label>
              <p aria-hidden="true" className="tabular-nums">
                {formatTime(time)} / {formatTime(duration)}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={togglePlay} disabled={!mediaOk}>
                  {playing ? t("player.pause") : t("player.play")}
                </button>
                <button type="button" className={btn} onClick={() => seekBy(-10)} disabled={!mediaOk}>
                  {t("player.back10")}
                </button>
                <button type="button" className={btn} onClick={() => seekBy(10)} disabled={!mediaOk}>
                  {t("player.forward10")}
                </button>
                <button type="button" className={btn} onClick={toggleMute} disabled={!mediaOk} aria-pressed={muted}>
                  {t("player.mute")}
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={toggleCaptions}
                  disabled={!mediaOk || !!captionsError}
                  aria-pressed={captionsOn}
                >
                  {t("player.captions")}
                </button>
                <button type="button" className={btn} onClick={fullscreen} disabled={!mediaOk}>
                  {t("player.fullscreen")}
                </button>
                <button type="button" className={btn} onClick={openHelp}>
                  {t("player.shortcuts")}
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={(e) => (onOpenSettings ? onOpenSettings() : openSettings(e.currentTarget))}
                >
                  {t("player.settings")}
                </button>
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <label className="block max-w-full">
                  <span className="font-bold">{t("player.volume")}</span>
                  <input
                    type="range"
                    className="mt-1 block min-h-11 w-40 max-w-full"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    disabled={!mediaOk}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    aria-valuetext={t("player.volumeValuetext", { percent: Math.round(volume * 100) })}
                  />
                </label>
                <label className="block max-w-full">
                  <span className="font-bold">{t("player.speed")}</span>
                  <select
                    className={`${btn} mt-1 block max-w-full`}
                    value={rate}
                    disabled={!mediaOk}
                    onChange={(e) => {
                      const nextRate = Number(e.target.value);
                      setRate(nextRate);
                      const el = mediaRef.current;
                      if (el) el.playbackRate = nextRate;
                    }}
                  >
                    {SPEEDS.map((s) => (
                      <option key={s} value={s}>
                        {s}×
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <fieldset className="mt-4 min-w-0 rounded-md border-2 border-border p-3">
              <legend className="px-1 font-bold">{t("player.descriptionsLegend")}</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("player.modeGroupAria")}>
                {DESCRIPTION_MODES.map((m) => (
                  <label key={m} className={`${btn} inline-flex max-w-full cursor-pointer items-center gap-2`}>
                    <input
                      type="radio"
                      name="desc-mode"
                      checked={settings.mode === m}
                      onChange={() => updateSettings({ ...settings, mode: m })}
                      className="size-5 shrink-0"
                    />
                    {t(MODE_KEY_MAP[m])}
                  </label>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={`${btn} max-w-full`}
                  onClick={toggleDescriptions}
                  aria-pressed={settings.mode !== "off"}
                >
                  {t("player.toggleDescriptionsBtn")}
                </button>
                <label className="inline-flex max-w-full flex-wrap items-center gap-2">
                  <span className="font-bold">{t("player.detailLabel")}</span>
                  <select
                    className={`${btn} max-w-full`}
                    value={settings.level}
                    onChange={(e) =>
                      updateSettings({
                        ...settings,
                        level: e.target.value === "essential" ? "essential" : "all",
                      })
                    }
                  >
                    <option value="all">{t("player.detail.all")}</option>
                    <option value="essential">{t("player.detail.essential")}</option>
                  </select>
                </label>
              </div>
              {!mediaOk && <p className="mt-2">{t("player.noMediaDescriptionsNote")}</p>}
            </fieldset>
          </div>
          <p role="status" className="mt-2 min-h-6">
            {status}
          </p>
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {announcer.message}
          </div>
          {settings.mode === "text" && announcer.message && (
            <p aria-hidden="true" className="caption-sized mt-2 rounded-md border-2 border-border p-2">
              {announcer.message}
            </p>
          )}
        </section>

        <section aria-labelledby="panels-heading" className="min-w-0">
          <h2 id="panels-heading" className="sr-only">
            {t("player.panelsHeading")}
          </h2>
          <Tabs defaultValue="transcript">
            <TabsList className="h-auto max-w-full flex-wrap">
              <TabsTrigger value="transcript" className="min-h-11">
                {t("player.tab.transcript")}
              </TabsTrigger>
              <TabsTrigger value="log" className="min-h-11">
                {t("player.tab.log")}
              </TabsTrigger>
              <TabsTrigger value="slides" className="min-h-11">
                {t("player.tab.slides")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="transcript">
              <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
                <label className="inline-flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={large}
                    onChange={(e) => setLargeText(e.target.checked)}
                  />
                  {t("player.largeTextCheckbox")}
                </label>
                {(slides.length > 0 || (manifest.transcript_segments?.length ?? 0) > 0) && (
                  <label className="inline-flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-5"
                      checked={slideLinked}
                      onChange={(e) => setSlideLinked(e.target.checked)}
                    />
                    {t("player.slideLinkedCheckbox")}
                  </label>
                )}
              </div>
              {cues === null ? (
                <StatusNotice>{t("player.loadingCaptions")}</StatusNotice>
              ) : captionsError ? (
                <ErrorNotice title={t("player.transcriptUnavailableTitle")}>
                  <p>{captionsError}</p>
                </ErrorNotice>
              ) : cues.length === 0 ? (
                <p>{t("player.noCues")}</p>
              ) : (
                <ol className={`caption-sized max-h-[32rem] space-y-1.5 overflow-y-auto ${large ? "transcript-large" : ""}`}>
                  {cues.map((c, i) => {
                    const link = slideLinked
                      ? resolveCueSlideLink(c, i, slides, manifest.transcript_segments)
                      : null;
                    const textParts =
                      link && link.highlightedTerms.length > 0
                        ? splitTextWithHighlights(c.text, link.highlightedTerms)
                        : null;
                    const hasLinkedSlide = link !== null && link.slideIndex !== null;

                    return (
                      <li
                        key={`${c.start}-${i}`}
                        className={
                          hasLinkedSlide
                            ? "flex items-start gap-2 rounded-md border border-border/60 p-1.5"
                            : undefined
                        }
                      >
                        {hasLinkedSlide && link.slideIndex !== null && (
                          <div className="w-20 shrink-0 space-y-1 pt-1">
                            {link.slide?.thumb && (
                              <img
                                src={asset(link.slide.thumb)}
                                onError={(e) => {
                                  e.currentTarget.hidden = true;
                                }}
                                alt=""
                                aria-hidden="true"
                                loading="lazy"
                                onClick={() => {
                                  if (mediaOk) seek(c.start);
                                }}
                                className={`w-full rounded-sm border border-border ${mediaOk ? "cursor-pointer" : ""}`}
                              />
                            )}
                            <span className="block text-xs font-bold text-muted-foreground">
                              {t("player.transcriptSlideBadge", { index: link.slideIndex + 1 })}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          className="cue min-h-11 min-w-0 flex-1 rounded-md p-2 text-left"
                          aria-current={i === cueIdx ? "true" : undefined}
                          disabled={!mediaOk}
                          onClick={() => seek(c.start)}
                        >
                          <span className="font-bold tabular-nums">{formatTime(c.start)}</span>{" "}
                          {textParts
                            ? textParts.map((part, pIdx) =>
                                part.highlighted ? (
                                  <mark
                                    key={pIdx}
                                    className="transcript-term"
                                    style={{ display: "inline" }}
                                  >
                                    {part.text}
                                  </mark>
                                ) : (
                                  <Fragment key={pIdx}>{part.text}</Fragment>
                                ),
                              )
                            : c.text}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </TabsContent>

            <TabsContent value="log">
              <button type="button" className={btn} onClick={download}>
                {t("player.downloadJson")}
              </button>
              <ol className="mt-3 space-y-3">
                {shown.map((d) => (
                  <li
                    key={d.id}
                    className="rounded-md border-2 border-border p-3"
                    aria-current={engine.active?.id === d.id ? "true" : undefined}
                  >
                    <p>
                      <span className="font-bold">{t("player.atTime", { time: formatTime(d.t) })}</span>{" "}
                      {d.confidence_label === "uncertain" && (
                        <span className="mr-1.5 inline-block rounded border border-border px-1.5 py-0.5 text-xs font-bold">
                          {t("player.uncertainBadge")}
                        </span>
                      )}
                      {d.confidence_label === "uncertain" ? t("player.possiblyPrefix") + " " : ""}
                      {d.text}
                    </p>
                    <p className="mt-1 text-sm">
                      {d.priority === 1 ? t("player.priorityEssential") : t("player.priorityExtra")} ·{" "}
                      {d.placement === "pause" ? t("player.placementPause") : t("player.placementGap")}
                      {d.confidence_label === "uncertain" && ` · ${t("player.metaUncertain")}`}
                      {d.edited && ` · ${t("player.metaEdited")}`}
                      {!d.edited && d.audio === null && ` · ${t("player.metaNoAudio")}`}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={btn}
                        disabled={!mediaOk}
                        onClick={() => seek(d.t)}
                        aria-label={t("player.goToTime", { time: formatTime(d.t) })}
                      >
                        {t("player.goToTime", { time: formatTime(d.t) })}
                      </button>
                      <button
                        type="button"
                        className={btn}
                        onClick={() => openEdit(d)}
                        aria-label={t("player.editAria", { time: formatTime(d.t) })}
                      >
                        {t("player.edit")}
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            </TabsContent>

            <TabsContent value="slides">
              {slides.length === 0 ? (
                <p>{t("player.noSlides")}</p>
              ) : (
                <ol className="space-y-3">
                  {slides.map((s, i) => (
                    <li key={`${s.t}-${i}`} className="rounded-md border-2 border-border p-3">
                      {s.thumb && <img
                        src={asset(s.thumb)}
                        onError={e => { e.currentTarget.hidden = true; }}
                        alt={s.ocr_text ? "" : t("lowBw.thumbnail", {index:i+1})}
                        className="w-full rounded-sm border border-border"
                        loading="lazy"
                      />}
                      <p className="mt-2">
                        <span className="font-bold">
                          {t("player.slideHeading", { index: i + 1, time: formatTime(s.t) })}
                        </span>{" "}
                        {s.ocr_text || t("lowBw.noOcr")}
                      </p>
                      <button
                        type="button"
                        className={`${btn} mt-2`}
                        disabled={!mediaOk}
                        onClick={() => seek(s.t)}
                        aria-label={t("player.goToSlideAria", { time: formatTime(s.t), index: i + 1 })}
                      >
                        {t("player.goToTime", { time: formatTime(s.t) })}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </TabsContent>
          </Tabs>
        </section>
      </div>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            if (helpOpenerRef.current && document.contains(helpOpenerRef.current)) {
              e.preventDefault();
              helpOpenerRef.current.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("player.shortcutsTitle")}</DialogTitle>
            <DialogDescription>{t("player.shortcutsDesc")}</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-bold">{t("player.shortcut.spaceK")}</dt>
            <dd>{t("player.shortcut.spaceKDesc")}</dd>
            <dt className="font-bold">{t("player.shortcut.jl")}</dt>
            <dd>{t("player.shortcut.jlDesc")}</dd>
            <dt className="font-bold">{t("player.shortcut.m")}</dt>
            <dd>{t("player.shortcut.mDesc")}</dd>
            <dt className="font-bold">{t("player.shortcut.c")}</dt>
            <dd>{t("player.shortcut.cDesc")}</dd>
            <dt className="font-bold">{t("player.shortcut.d")}</dt>
            <dd>{t("player.shortcut.dDesc")}</dd>
            <dt className="font-bold">{t("player.shortcut.help")}</dt>
            <dd>{t("player.shortcut.helpDesc")}</dd>
          </dl>
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            if (editOpenerRef.current && document.contains(editOpenerRef.current)) {
              e.preventDefault();
              editOpenerRef.current.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {editing ? t("player.editTitleAt", { time: formatTime(editing.t) }) : t("player.editTitle")}
            </DialogTitle>
            <DialogDescription>{t("player.editDesc")}</DialogDescription>
          </DialogHeader>
          <label className="block">
            <span className="font-bold">{t("player.editFieldLabel")}</span>
            <textarea
              className="mt-1 block min-h-32 w-full rounded-md border-2 border-border bg-background p-2"
              value={draft}
              maxLength={MAX_EDIT_LENGTH}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          {editing?.edited && (
            <p className="text-sm">
              <span className="font-bold">{t("player.editOriginalLabel")}</span> {editing.original_text}
            </p>
          )}
          <DialogFooter className="gap-2">
            {editing?.edited && (
              <button type="button" className={btn} onClick={() => setDraft(editing.original_text)}>
                {t("player.editRestore")}
              </button>
            )}
            <button type="button" className={btn} onClick={() => setEditing(null)}>
              {t("player.editCancel")}
            </button>
            <button type="button" className={`${btn} bg-primary text-primary-foreground`} onClick={saveEdit}>
              {t("player.editSave")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
