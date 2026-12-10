import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorNotice, StatusNotice } from "@/components/Notices";
import { useSettings } from "@/context/SettingsContext";
import { useAnnouncer } from "@/hooks/useAnnouncer";
import { useDescriptionEngine } from "@/hooks/useDescriptionEngine";
import { useI18n, type TranslationKey } from "@/i18n";
import { assetExists, formatTime, packUrl } from "@/lib/packs";
import { DESCRIPTION_MODES, effectiveVolume, type DescriptionMode } from "@/lib/scheduler";
import {
  MAX_EDIT_LENGTH, buildExport, effectiveDescriptions, loadEdits, saveEdits,
  type DescriptionSettings, type EffectiveDescription,
} from "@/lib/storage";
import { activeCueIndex, parseVtt, type Cue } from "@/lib/vtt";
import type { PackManifest } from "@/types/pack";

type Check = "checking" | "present" | "missing";
type CaptionsErrorKind = "missing" | "invalid" | null;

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
}: {
  id: string;
  manifest: PackManifest;
  onOpenSettings?: () => void;
}) {
  const { lecture, files, slides } = manifest;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoCheck, setVideoCheck] = useState<Check>("checking");
  const [videoError, setVideoError] = useState(false);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [captionsErrorKind, setCaptionsErrorKind] = useState<CaptionsErrorKind>(null);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(lecture.duration_s);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const { settings: globalSettings, updateSettings: patchGlobalSettings, openSettings } = useSettings();
  const { t } = useI18n();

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

  useEffect(() => {
    let live = true;
    setVideoCheck("checking");
    setVideoError(false);
    setCues(null);
    setCaptionsErrorKind(null);
    void assetExists(packUrl(id, files.video)).then((ok) => live && setVideoCheck(ok ? "present" : "missing"));
    void (async () => {
      try {
        const res = await fetch(packUrl(id, files.captions));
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
  }, [id, files.video, files.captions]);

  const captionsError =
    captionsErrorKind === "missing"
      ? t("player.captionsMissing", { url: packUrl(id, files.captions) })
      : captionsErrorKind === "invalid"
        ? t("player.captionsInvalidVtt")
        : null;

  const descriptions = useMemo(() => effectiveDescriptions(manifest.descriptions, edits), [manifest.descriptions, edits]);
  const videoOk = videoCheck === "present" && !videoError;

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
    videoRef,
    enabled: videoOk,
    packId: id,
    volume,
    speechRate: globalSettings.speechRate,
    messages: engineMessages,
    descriptions,
    mode: settings.mode,
    level: settings.level,
    lang: lecture.lang,
    resolveAudioUrl: (f) => packUrl(id, f),
    announce: announcer.say,
    cancelAnnouncements: announcer.cancel,
    onStatus: setStatus,
    onError: setStatus,
  });

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.volume = effectiveVolume(volume, engine.ducked);
  }, [volume, engine.ducked, videoOk]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    for (const track of Array.from(v.textTracks)) track.mode = captionsOn ? "showing" : "hidden";
  }, [captionsOn, videoOk]);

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
      const v = videoRef.current;
      if (!v) return;
      const upper = Number.isFinite(v.duration)
        ? v.duration
        : Number.isFinite(duration) && duration > 0
          ? duration
          : Math.max(0, targetTime);
      const clamped = Math.min(Math.max(0, targetTime), upper);
      v.currentTime = clamped;
      setTime(clamped);
    },
    [duration],
  );
  const seekBy = useCallback(
    (delta: number) => {
      const current = videoRef.current ? videoRef.current.currentTime : time;
      seek(current + delta);
    },
    [seek, time],
  );
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => setStatus(t("player.status.playFailed")));
    else v.pause();
  };
  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    const next = !v.muted;
    v.muted = next;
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
    const media = videoOk;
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
    if (!media && key !== "d" && key !== "?") return;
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
  const shown = descriptions.filter((d) => settings.level === "all" || d.priority === 1);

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
            {videoCheck === "checking" && <StatusNotice>{t("player.checkingVideo")}</StatusNotice>}
            {(videoCheck === "missing" || videoError) && (
              <ErrorNotice title={t("player.videoUnavailableTitle")}>
                <p>{t("player.videoUnavailableBody", { url: packUrl(id, files.video) })}</p>
              </ErrorNotice>
            )}
            {videoCheck === "present" && !videoError && (
              <video
                ref={videoRef}
                src={packUrl(id, files.video)}
                preload="metadata"
                playsInline
                muted={muted}
                className="aspect-video w-full bg-black"
                aria-label={t("player.videoAria", { title: lecture.title })}
                onClick={togglePlay}
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onSeeked={(e) => setTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) =>
                  Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)
                }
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
                    src={packUrl(id, files.captions)}
                    srcLang={lecture.lang}
                    label={t("player.captionsTrackLabel")}
                    default
                  />
                )}
              </video>
            )}
            {engine.active && settings.mode !== "text" && (
              <p className="caption-sized mt-2 rounded-md border-2 border-border p-2">
                <span className="font-bold">{t("player.describingLabel")}</span>{" "}
                {engine.active.confidence_label === "uncertain" && (
                  <span className="mr-1.5 inline-block rounded border border-border px-1.5 py-0.5 text-xs font-bold">
                    {t("player.uncertainBadge")}
                  </span>
                )}
                {engine.active.confidence_label === "uncertain" ? "Possibly: " : ""}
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
                  disabled={!videoOk}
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
                <button type="button" className={btn} onClick={togglePlay} disabled={!videoOk}>
                  {playing ? t("player.pause") : t("player.play")}
                </button>
                <button type="button" className={btn} onClick={() => seekBy(-10)} disabled={!videoOk}>
                  {t("player.back10")}
                </button>
                <button type="button" className={btn} onClick={() => seekBy(10)} disabled={!videoOk}>
                  {t("player.forward10")}
                </button>
                <button type="button" className={btn} onClick={toggleMute} disabled={!videoOk} aria-pressed={muted}>
                  {t("player.mute")}
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={toggleCaptions}
                  disabled={!videoOk || !!captionsError}
                  aria-pressed={captionsOn}
                >
                  {t("player.captions")}
                </button>
                <button type="button" className={btn} onClick={fullscreen} disabled={!videoOk}>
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
                    disabled={!videoOk}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    aria-valuetext={t("player.volumeValuetext", { percent: Math.round(volume * 100) })}
                  />
                </label>
                <label className="block max-w-full">
                  <span className="font-bold">{t("player.speed")}</span>
                  <select
                    className={`${btn} mt-1 block max-w-full`}
                    value={rate}
                    disabled={!videoOk}
                    onChange={(e) => {
                      const v = videoRef.current;
                      if (v) v.playbackRate = Number(e.target.value);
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
              {!videoOk && <p className="mt-2">{t("player.noMediaDescriptionsNote")}</p>}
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
              <label className="mb-2 inline-flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={large}
                  onChange={(e) => setLargeText(e.target.checked)}
                />
                {t("player.largeTextCheckbox")}
              </label>
              {cues === null ? (
                <StatusNotice>{t("player.loadingCaptions")}</StatusNotice>
              ) : captionsError ? (
                <ErrorNotice title={t("player.transcriptUnavailableTitle")}>
                  <p>{captionsError}</p>
                </ErrorNotice>
              ) : cues.length === 0 ? (
                <p>{t("player.noCues")}</p>
              ) : (
                <ol className={`caption-sized max-h-[32rem] space-y-1 overflow-y-auto ${large ? "transcript-large" : ""}`}>
                  {cues.map((c, i) => (
                    <li key={`${c.start}-${i}`}>
                      <button
                        type="button"
                        className="cue min-h-11 w-full rounded-md p-2 text-left"
                        aria-current={i === cueIdx ? "true" : undefined}
                        disabled={!videoOk}
                        onClick={() => seek(c.start)}
                      >
                        <span className="font-bold tabular-nums">{formatTime(c.start)}</span> {c.text}
                      </button>
                    </li>
                  ))}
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
                      {d.confidence_label === "uncertain" ? "Possibly: " : ""}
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
                        disabled={!videoOk}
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
                      <img
                        src={packUrl(id, s.thumb)}
                        alt=""
                        className="w-full rounded-sm border border-border"
                        loading="lazy"
                      />
                      <p className="mt-2">
                        <span className="font-bold">
                          {t("player.slideHeading", { index: i + 1, time: formatTime(s.t) })}
                        </span>{" "}
                        {s.ocr_text}
                      </p>
                      <button
                        type="button"
                        className={`${btn} mt-2`}
                        disabled={!videoOk}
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
