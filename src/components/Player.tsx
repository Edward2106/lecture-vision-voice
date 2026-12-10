import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorNotice, StatusNotice } from "@/components/Notices";
import { useSettings } from "@/context/SettingsContext";
import { useAnnouncer } from "@/hooks/useAnnouncer";
import { useDescriptionEngine } from "@/hooks/useDescriptionEngine";
import { assetExists, formatTime, packUrl } from "@/lib/packs";
import { DESCRIPTION_MODES, MODE_LABELS, effectiveVolume, type DescriptionMode } from "@/lib/scheduler";
import {
  MAX_EDIT_LENGTH, buildExport, effectiveDescriptions, loadEdits, saveEdits,
  type DescriptionSettings, type EffectiveDescription,
} from "@/lib/storage";
import { activeCueIndex, parseVtt, type Cue } from "@/lib/vtt";
import type { PackManifest } from "@/types/pack";

type Check = "checking" | "present" | "missing";
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const btn = "min-h-11 min-w-11 rounded-md border-2 border-border bg-background px-3 py-2 font-bold disabled:opacity-60";

const spokenTime = (s: number) => {
  const t = Math.max(0, Math.round(s));
  const m = Math.floor(t / 60), sec = t % 60;
  return `${m} minute${m === 1 ? "" : "s"} ${sec} second${sec === 1 ? "" : "s"}`;
};

export function Player({ id, manifest }: { id: string; manifest: PackManifest }) {
  const { lecture, files, slides } = manifest;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoCheck, setVideoCheck] = useState<Check>("checking");
  const [videoError, setVideoError] = useState(false);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [captionsError, setCaptionsError] = useState<string | null>(null);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(lecture.duration_s);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const { settings: globalSettings, updateSettings: patchGlobalSettings } = useSettings();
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
    setCaptionsError(null);
    void assetExists(packUrl(id, files.video)).then((ok) => live && setVideoCheck(ok ? "present" : "missing"));
    void (async () => {
      try {
        const res = await fetch(packUrl(id, files.captions));
        const text = await res.text();
        if (!res.ok || text.trimStart().startsWith("<")) throw new Error("missing");
        const r = parseVtt(text);
        if (!live) return;
        if (r.ok) {
          setCaptionsError(null);
          setCues(r.cues);
        } else {
          setCues([]);
          setCaptionsError(r.error);
        }
      } catch {
        if (live) { setCues([]); setCaptionsError(`No captions were found at ${packUrl(id, files.captions)}.`); }
      }
    })();
    return () => { live = false; };
  }, [id, files.video, files.captions]);

  const descriptions = useMemo(() => effectiveDescriptions(manifest.descriptions, edits), [manifest.descriptions, edits]);
  const videoOk = videoCheck === "present" && !videoError;

  const engine = useDescriptionEngine({
    videoRef, enabled: videoOk, packId: id, volume, speechRate: globalSettings.speechRate,
    descriptions, mode: settings.mode, level: settings.level, lang: lecture.lang,
    resolveAudioUrl: (f) => packUrl(id, f), announce: announcer.say, cancelAnnouncements: announcer.cancel,
    onStatus: setStatus, onError: setStatus,
  });

  // Ducking: volume is always derived, so it is restored whenever ducked returns to false.
  useEffect(() => {
    const v = videoRef.current;
    if (v) v.volume = effectiveVolume(volume, engine.ducked);
  }, [volume, engine.ducked, videoOk]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    for (const t of Array.from(v.textTracks)) t.mode = captionsOn ? "showing" : "hidden";
  }, [captionsOn, videoOk]);

  const updateSettings = (s: DescriptionSettings) => {
    if (s.mode !== "off") lastMode.current = s.mode;
    patchGlobalSettings({ descriptionMode: s.mode, detailLevel: s.level });
  };
  const toggleDescriptions = () => {
    const mode = settings.mode === "off" ? lastMode.current : "off";
    updateSettings({ ...settings, mode });
    setStatus(`Descriptions: ${MODE_LABELS[mode]}.`);
  };

  const seek = useCallback((t: number) => {
    const v = videoRef.current;
    if (!v) return;
    const upper = Number.isFinite(v.duration) ? v.duration : Number.isFinite(duration) && duration > 0 ? duration : Math.max(0, t);
    const clamped = Math.min(Math.max(0, t), upper);
    v.currentTime = clamped;
    setTime(clamped);
  }, [duration]);
  const seekBy = useCallback((delta: number) => {
    const current = videoRef.current ? videoRef.current.currentTime : time;
    seek(current + delta);
  }, [seek, time]);
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => setStatus("The video could not start playing."));
    else v.pause();
  };
  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    const next = !v.muted;
    v.muted = next;
    setMuted(next);
    setStatus(next ? "Muted." : "Unmuted.");
  };
  const toggleCaptions = () => {
    if (captionsError) {
      setStatus("Captions are not available for this lecture.");
      return;
    }
    setCaptionsOn((c) => { setStatus(c ? "Captions off." : "Captions on."); return !c; });
  };
  const fullscreen = () => {
    const el = document.getElementById("player-region");
    if (document.fullscreenElement) void document.exitFullscreen();
    else el?.requestFullscreen?.().catch(() => setStatus("Fullscreen is not available."));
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
    if (k === " " && el.closest("button, a, [role='tab'], input[type='radio'], input[type='checkbox']")) return; // let native activation happen
    const media = videoOk;
    const actions: Record<string, () => void> = {
      " ": togglePlay, k: togglePlay, j: () => seekBy(-10), l: () => seekBy(10),
      m: toggleMute, c: toggleCaptions, d: toggleDescriptions, "?": openHelp,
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
    setStatus(ok ? "Description saved on this device." : "The edit could not be saved in this browser.");
    setEditing(null);
  };
  const download = () => {
    const blob = new Blob([JSON.stringify(buildExport(manifest, descriptions), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${lecture.id}-descriptions.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("Descriptions file downloaded.");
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
          <h2 id="player-heading" className="sr-only">Video player</h2>
          <div id="player-region" role="group" aria-label="Lecture player. Press question mark for shortcuts." tabIndex={0}
            onKeyDown={onKeyDown} className="min-w-0 rounded-md border-2 border-border bg-background p-3">
            {videoCheck === "checking" && <StatusNotice>Checking video file…</StatusNotice>}
            {(videoCheck === "missing" || videoError) && (
              <ErrorNotice title="Video not available">
                <p>No playable video was found at {packUrl(id, files.video)}. The transcript, descriptions and slides below still work as text.</p>
              </ErrorNotice>
            )}
            {videoCheck === "present" && !videoError && (
              <video ref={videoRef} src={packUrl(id, files.video)} preload="metadata" playsInline muted={muted}
                className="aspect-video w-full bg-black" aria-label={`Video: ${lecture.title}`}
                onClick={togglePlay}
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onSeeked={(e) => setTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
                onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
                onRateChange={(e) => setRate(e.currentTarget.playbackRate)}
                onError={() => setVideoError(true)}>
                {cues && !captionsError && <track kind="captions" src={packUrl(id, files.captions)} srcLang={lecture.lang} label="Captions" default />}
              </video>
            )}
            {engine.active && settings.mode !== "text" && (
              <p className="caption-sized mt-2 rounded-md border-2 border-border p-2">
                <span className="font-bold">Describing:</span>{" "}
                {engine.active.confidence_label === "uncertain" && (
                  <span className="mr-1.5 inline-block rounded border border-border px-1.5 py-0.5 text-xs font-bold">
                    Uncertain
                  </span>
                )}
                {engine.active.confidence_label === "uncertain" ? "Possibly: " : ""}
                {engine.active.text}
              </p>
            )}

            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="font-bold">Position</span>
                <input type="range" className="mt-1 block min-h-11 w-full" min={0} max={duration || 0} step={1} value={Math.min(time, duration)}
                  disabled={!videoOk} onChange={(e) => seek(Number(e.target.value))}
                  aria-valuetext={`${spokenTime(time)} of ${spokenTime(duration)}`} />
              </label>
              <p aria-hidden="true" className="tabular-nums">{formatTime(time)} / {formatTime(duration)}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={togglePlay} disabled={!videoOk}>{playing ? "Pause" : "Play"}</button>
                <button type="button" className={btn} onClick={() => seekBy(-10)} disabled={!videoOk}>Back 10 s</button>
                <button type="button" className={btn} onClick={() => seekBy(10)} disabled={!videoOk}>Forward 10 s</button>
                <button type="button" className={btn} onClick={toggleMute} disabled={!videoOk} aria-pressed={muted}>Mute</button>
                <button type="button" className={btn} onClick={toggleCaptions} disabled={!videoOk || !!captionsError} aria-pressed={captionsOn}>Captions</button>
                <button type="button" className={btn} onClick={fullscreen} disabled={!videoOk}>Fullscreen</button>
                <button type="button" className={btn} onClick={openHelp}>Shortcuts</button>
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <label className="block max-w-full">
                  <span className="font-bold">Volume</span>
                  <input type="range" className="mt-1 block min-h-11 w-40 max-w-full" min={0} max={1} step={0.05} value={volume} disabled={!videoOk}
                    onChange={(e) => setVolume(Number(e.target.value))} aria-valuetext={`${Math.round(volume * 100)} percent`} />
                </label>
                <label className="block max-w-full">
                  <span className="font-bold">Speed</span>
                  <select className={`${btn} mt-1 block max-w-full`} value={rate} disabled={!videoOk}
                    onChange={(e) => { const v = videoRef.current; if (v) v.playbackRate = Number(e.target.value); }}>
                    {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
                  </select>
                </label>
              </div>
            </div>

            <fieldset className="mt-4 min-w-0 rounded-md border-2 border-border p-3">
              <legend className="px-1 font-bold">Audio descriptions</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Description mode">
                {DESCRIPTION_MODES.map((m) => (
                  <label key={m} className={`${btn} inline-flex max-w-full cursor-pointer items-center gap-2`}>
                    <input type="radio" name="desc-mode" checked={settings.mode === m} onChange={() => updateSettings({ ...settings, mode: m })} className="size-5 shrink-0" />
                    {MODE_LABELS[m]}
                  </label>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" className={`${btn} max-w-full`} onClick={toggleDescriptions} aria-pressed={settings.mode !== "off"}>Descriptions on/off (D)</button>
                <label className="inline-flex max-w-full flex-wrap items-center gap-2">
                  <span className="font-bold">Detail</span>
                  <select className={`${btn} max-w-full`} value={settings.level} onChange={(e) => updateSettings({ ...settings, level: e.target.value === "essential" ? "essential" : "all" })}>
                    <option value="all">All descriptions</option>
                    <option value="essential">Essential only</option>
                  </select>
                </label>
              </div>
              {!videoOk && <p className="mt-2">Descriptions play only when the video is available.</p>}
            </fieldset>
          </div>
          <p role="status" className="mt-2 min-h-6">{status}</p>
          <div aria-live="polite" aria-atomic="true" className="sr-only">{announcer.message}</div>
          {settings.mode === "text" && announcer.message && <p aria-hidden="true" className="caption-sized mt-2 rounded-md border-2 border-border p-2">{announcer.message}</p>}
        </section>

        <section aria-labelledby="panels-heading" className="min-w-0">
          <h2 id="panels-heading" className="sr-only">Lecture panels</h2>
          <Tabs defaultValue="transcript">
            <TabsList className="h-auto max-w-full flex-wrap">
              <TabsTrigger value="transcript" className="min-h-11">Transcript</TabsTrigger>
              <TabsTrigger value="log" className="min-h-11">Description log</TabsTrigger>
              <TabsTrigger value="slides" className="min-h-11">Slides</TabsTrigger>
            </TabsList>

            <TabsContent value="transcript">
              <label className="mb-2 inline-flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-5" checked={large} onChange={(e) => setLargeText(e.target.checked)} />
                Large text and spacing
              </label>
              {cues === null ? <StatusNotice>Loading captions…</StatusNotice> : captionsError ? (
                <ErrorNotice title="Transcript not available"><p>{captionsError}</p></ErrorNotice>
              ) : cues.length === 0 ? <p>The captions file has no cues.</p> : (
                <ol className={`caption-sized max-h-[32rem] space-y-1 overflow-y-auto ${large ? "transcript-large" : ""}`}>
                  {cues.map((c, i) => (
                    <li key={`${c.start}-${i}`}>
                      <button type="button" className="cue min-h-11 w-full rounded-md p-2 text-left" aria-current={i === cueIdx ? "true" : undefined}
                        disabled={!videoOk} onClick={() => seek(c.start)}>
                        <span className="font-bold tabular-nums">{formatTime(c.start)}</span> {c.text}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </TabsContent>

            <TabsContent value="log">
              <button type="button" className={btn} onClick={download}>Download descriptions (JSON)</button>
              <ol className="mt-3 space-y-3">
                {shown.map((d) => (
                  <li key={d.id} className="rounded-md border-2 border-border p-3" aria-current={engine.active?.id === d.id ? "true" : undefined}>
                    <p>
                      <span className="font-bold">At {formatTime(d.t)}:</span>{" "}
                      {d.confidence_label === "uncertain" && (
                        <span className="mr-1.5 inline-block rounded border border-border px-1.5 py-0.5 text-xs font-bold">
                          Uncertain
                        </span>
                      )}
                      {d.confidence_label === "uncertain" ? "Possibly: " : ""}
                      {d.text}
                    </p>
                    <p className="mt-1 text-sm">
                      {d.priority === 1 ? "Essential" : "Extra detail"} · {d.placement === "pause" ? "pauses video" : "plays in a gap"}
                      {d.confidence_label === "uncertain" && " · Marked uncertain (spoken with “Possibly:”)"}
                      {d.edited && " · Edited on this device; original audio not used"}
                      {!d.edited && d.audio === null && " · No recorded audio; on-device voice used"}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={btn} disabled={!videoOk} onClick={() => seek(d.t)} aria-label={`Go to ${formatTime(d.t)}`}>Go to {formatTime(d.t)}</button>
                      <button type="button" className={btn} onClick={() => openEdit(d)} aria-label={`Edit description at ${formatTime(d.t)}`}>Edit</button>
                    </div>
                  </li>
                ))}
              </ol>
            </TabsContent>

            <TabsContent value="slides">
              {slides.length === 0 ? <p>This pack has no slides.</p> : (
                <ol className="space-y-3">
                  {slides.map((s, i) => (
                    <li key={`${s.t}-${i}`} className="rounded-md border-2 border-border p-3">
                      <img src={packUrl(id, s.thumb)} alt="" className="w-full rounded-sm border border-border" loading="lazy" />
                      <p className="mt-2"><span className="font-bold">Slide {i + 1}, at {formatTime(s.t)}. Text on slide:</span> {s.ocr_text}</p>
                      <button type="button" className={`${btn} mt-2`} disabled={!videoOk} onClick={() => seek(s.t)} aria-label={`Go to ${formatTime(s.t)}, slide ${i + 1}`}>Go to {formatTime(s.t)}</button>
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
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>These work while focus is inside the player area, except in text fields and sliders.</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-bold">Space or K</dt><dd>Play or pause</dd>
            <dt className="font-bold">J / L</dt><dd>Back or forward 10 seconds</dd>
            <dt className="font-bold">M</dt><dd>Mute</dd>
            <dt className="font-bold">C</dt><dd>Captions on or off</dd>
            <dt className="font-bold">D</dt><dd>Descriptions on or off</dd>
            <dt className="font-bold">?</dt><dd>This help</dd>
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
            <DialogTitle>Edit description{editing ? ` at ${formatTime(editing.t)}` : ""}</DialogTitle>
            <DialogDescription>Saved only in this browser. An edited description is spoken with the on-device voice because its recorded audio no longer matches.</DialogDescription>
          </DialogHeader>
          <label className="block">
            <span className="font-bold">Description text</span>
            <textarea className="mt-1 block min-h-32 w-full rounded-md border-2 border-border bg-background p-2" value={draft}
              maxLength={MAX_EDIT_LENGTH} onChange={(e) => setDraft(e.target.value)} />
          </label>
          {editing?.edited && <p className="text-sm"><span className="font-bold">Original:</span> {editing.original_text}</p>}
          <DialogFooter className="gap-2">
            {editing?.edited && <button type="button" className={btn} onClick={() => setDraft(editing.original_text)}>Restore original</button>}
            <button type="button" className={btn} onClick={() => setEditing(null)}>Cancel</button>
            <button type="button" className={`${btn} bg-primary text-primary-foreground`} onClick={saveEdit}>Save</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
