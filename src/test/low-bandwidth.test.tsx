import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Player } from "@/components/Player";
import { SettingsProvider, useSettings } from "@/context/SettingsContext";
import { activeSlideIndex, computeBandwidthSavings } from "@/lib/low-bandwidth";
import { parseManifest } from "@/lib/packs";
import { saveGlobalSettings, DEFAULT_GLOBAL_SETTINGS } from "@/lib/settings";
import type { PackManifest, Slide } from "@/types/pack";

const baseRawManifest = {
  lecture: {
    id: "lowbw-pack",
    title: "Low Bandwidth Test Lecture",
    lang: "en",
    duration_s: 120,
    license: "CC BY 4.0 (TEST FIXTURE)",
    mock: true,
  },
  files: {
    video: "video.mp4",
    captions: "captions.vtt",
  },
  descriptions: [],
  slides: [
    { t: 10, thumb: "slides/s1.svg", ocr_text: "Slide One OCR" },
    { t: 30, thumb: "slides/s2.svg", ocr_text: "Slide Two OCR" },
  ],
};

function ModeToggler() {
  const { settings, updateSettings } = useSettings();
  return (
    <button
      type="button"
      onClick={() => updateSettings({ lowBandwidth: !settings.lowBandwidth })}
    >
      Toggle low-bw ({settings.lowBandwidth ? "on" : "off"})
    </button>
  );
}

describe("Low-bandwidth mode & manifest extensions (Subphase 3.4)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, "paused", { configurable: true, value: false });
      this.dispatchEvent(new Event("play"));
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, "paused", { configurable: true, value: true });
      this.dispatchEvent(new Event("pause"));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("parses old manifests unchanged, accepts valid files.audio and sizes, and ignores invalid optional fields with a warning", () => {
    const oldRes = parseManifest(baseRawManifest);
    expect(oldRes.ok).toBe(true);
    if (oldRes.ok) {
      expect(oldRes.data.manifest.files.audio).toBeUndefined();
      expect(oldRes.data.manifest.sizes).toBeUndefined();
    }

    const newRes = parseManifest({
      ...baseRawManifest,
      files: { ...baseRawManifest.files, audio: "lecture.mp3" },
      sizes: { video_bytes: 50_000_000, audio_bytes: 5_000_000 },
    });
    expect(newRes.ok).toBe(true);
    if (newRes.ok) {
      expect(newRes.data.manifest.files.audio).toBe("lecture.mp3");
      expect(newRes.data.manifest.sizes).toEqual({ video_bytes: 50_000_000, audio_bytes: 5_000_000 });
    }

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const invalidOptional = parseManifest({
      ...baseRawManifest,
      files: { ...baseRawManifest.files, audio: "   " },
      sizes: { video_bytes: -10, audio_bytes: "big" },
    });
    expect(invalidOptional.ok).toBe(true);
    if (invalidOptional.ok) {
      expect(invalidOptional.data.manifest.files.audio).toBeUndefined();
      expect(invalidOptional.data.manifest.sizes).toBeUndefined();
    }
    expect(warnSpy).toHaveBeenCalled();
  });

  it.each(["../outside", "%2e%2e/out", "https://outside.example/a", "//outside/a", "dir\\\\file"])("confines every manifest asset to the pack: %s", path => {
    const files = { ...baseRawManifest.files, audio: path };
    const parsed = parseManifest({ ...baseRawManifest, files });
    expect(parsed.ok && parsed.data.manifest.files.audio).toBeUndefined();
    expect(parseManifest({ ...baseRawManifest, files: { ...files, video: path } }).ok).toBe(false);
  });

  it("computes activeSlideIndex accurately before first slide, on exact boundaries, and after backward seeks", () => {
    const slides: Slide[] = [
      { t: 10, thumb: "s1.svg", ocr_text: "First" },
      { t: 25, thumb: "s2.svg", ocr_text: "Second" },
      { t: 50, thumb: "s3.svg", ocr_text: "Third" },
    ];
    expect(activeSlideIndex([slides[0]!, slides[0]!], 10)).toBe(1);
    expect(activeSlideIndex([], 5)).toBe(-1);
    expect(activeSlideIndex(slides, 0)).toBe(-1);
    expect(activeSlideIndex(slides, 9.99)).toBe(-1);
    expect(activeSlideIndex(slides, 10)).toBe(0);
    expect(activeSlideIndex(slides, 24.9)).toBe(0);
    expect(activeSlideIndex(slides, 25)).toBe(1);
    expect(activeSlideIndex(slides, 75)).toBe(2);
    // Backward seek
    expect(activeSlideIndex(slides, 12)).toBe(0);
    expect(activeSlideIndex(slides, 4)).toBe(-1);
  });

  it("shows estimated data savings only when both sizes are positive finite numbers and video > audio", () => {
    expect(computeBandwidthSavings(undefined, "en")).toBeNull();
    expect(computeBandwidthSavings({ video_bytes: 1000 }, "en")).toBeNull();
    expect(computeBandwidthSavings({ video_bytes: 1000, audio_bytes: 0 }, "en")).toBeNull();
    expect(computeBandwidthSavings({ video_bytes: 1000, audio_bytes: -5 }, "en")).toBeNull();
    expect(computeBandwidthSavings({ video_bytes: 1000, audio_bytes: 1000 }, "en")).toBeNull();
    expect(computeBandwidthSavings({ video_bytes: 500, audio_bytes: 1000 }, "en")).toBeNull();
    expect(computeBandwidthSavings({ video_bytes: Number.POSITIVE_INFINITY, audio_bytes: 1000 }, "en")).toBeNull();

    const valid = computeBandwidthSavings({ video_bytes: 52_428_800, audio_bytes: 4_194_304 }, "en");
    expect(valid).not.toBeNull();
    expect(valid?.savedFormatted).toBe("46 MB");
    expect(valid?.videoFormatted).toBe("50 MB");
    expect(valid?.audioFormatted).toBe("4 MB");
  });

  it("makes ZERO video requests in low-bandwidth mode, syncs slides, and handles missing audio gracefully", async () => {
    saveGlobalSettings({ ...DEFAULT_GLOBAL_SETTINGS, lowBandwidth: true });

    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requestedUrls.push(`${init?.method ?? "GET"} ${url}`);
        if (init?.method === "HEAD" && url.endsWith("/lecture.wav")) {
          return new Response(null, { status: 200, headers: { "content-type": "audio/wav" } });
        }
        if (url.endsWith("/captions.vtt")) {
          return new Response("WEBVTT\n\n00:00.000 --> 00:20.000\nHello audio mode.", {
            status: 200,
            headers: { "content-type": "text/vtt" },
          });
        }
        return new Response("Not found", { status: 404 });
      }),
    );

    const manifestWithAudio: PackManifest = {
      ...(baseRawManifest as PackManifest),
      files: { video: "video.mp4", audio: "lecture.wav", captions: "captions.vtt" },
      sizes: { video_bytes: 52_428_800, audio_bytes: 4_194_304 },
    };

    const { unmount } = render(
      <SettingsProvider>
        <Player id="lowbw-pack" manifest={manifestWithAudio} />
      </SettingsProvider>,
    );

    const audioEl = (await screen.findByLabelText("Lecture audio: Low Bandwidth Test Lecture")) as HTMLAudioElement;
    expect(document.querySelector("video")).toBeNull();
    expect(requestedUrls.some((r) => r.includes("video.mp4"))).toBe(false);

    // Estimated savings shown
    expect(screen.getByText(/Estimated lecture-media savings 46 MB/i)).toBeInTheDocument();

    // Before first slide (t=0 < 10)
    expect(screen.getByText(/Before slide 1 \(starts at 0:10\)\./)).toBeInTheDocument();

    // Advance time to t=12 -> Slide 1 OCR displayed; t=35 -> Slide 2 OCR displayed; seek back to t=5 -> Before slide 1
    act(() => {
      audioEl.currentTime = 12;
      fireEvent.timeUpdate(audioEl);
    });
    expect(screen.getByText(/Slide One OCR/)).toBeInTheDocument();

    act(() => {
      audioEl.currentTime = 35;
      fireEvent.timeUpdate(audioEl);
    });
    expect(screen.getByText(/Slide Two OCR/)).toBeInTheDocument();

    act(() => {
      audioEl.currentTime = 5;
      fireEvent.timeUpdate(audioEl);
    });
    expect(screen.getByText(/Before slide 1 \(starts at 0:10\)\./)).toBeInTheDocument();

    unmount();

    // Missing audio-only source: clear notice + switch-back action, still ZERO video requests until user switches!
    requestedUrls.length = 0;
    const manifestNoAudio: PackManifest = baseRawManifest as PackManifest;
    render(
      <SettingsProvider>
        <Player id="lowbw-pack" manifest={manifestNoAudio} />
      </SettingsProvider>,
    );

    expect(await screen.findByText("Audio-only file not available")).toBeInTheDocument();
    expect(requestedUrls.some((r) => r.includes("video.mp4"))).toBe(false);
    expect(screen.getByRole("button", { name: "Switch back to video mode" })).toBeInTheDocument();
  });

  it("preserves position, playing state, volume, and playbackRate when switching between video and audio-only modes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "HEAD" && (url.endsWith("/video.mp4") || url.endsWith("/lecture.wav"))) {
          return new Response(null, { status: 200, headers: { "content-type": "audio/wav" } });
        }
        if (url.endsWith("/captions.vtt")) {
          return new Response("WEBVTT\n\n00:00.000 --> 01:00.000\nCue.", { status: 200 });
        }
        return new Response("Not found", { status: 404 });
      }),
    );

    const manifestWithAudio: PackManifest = {
      ...(baseRawManifest as PackManifest),
      files: { video: "video.mp4", audio: "lecture.wav", captions: "captions.vtt" },
    };

    render(
      <SettingsProvider>
        <ModeToggler />
        <Player id="lowbw-pack" manifest={manifestWithAudio} />
      </SettingsProvider>,
    );

    const videoEl = (await screen.findByLabelText("Video: Low Bandwidth Test Lecture")) as HTMLVideoElement;
    Object.defineProperty(videoEl, "duration", { configurable: true, value: 120 });
    fireEvent.loadedMetadata(videoEl);

    // Play video, seek to 42s, set speed to 1.5x, set volume to 0.65.
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    fireEvent.change(screen.getByLabelText("Speed"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "0.65" } });
    act(() => {
      videoEl.currentTime = 42;
      fireEvent.timeUpdate(videoEl);
    });

    // Switch to low-bandwidth audio-only mode -> audio mounts -> loadedmetadata restores t=42, rate=1.5, volume=0.65, playing=true!
    fireEvent.click(screen.getByRole("button", { name: /Toggle low-bw/i }));
    const audioEl = (await screen.findByLabelText("Lecture audio: Low Bandwidth Test Lecture")) as HTMLAudioElement;
    // Switch away and back before either replacement has metadata.
    fireEvent.click(screen.getByRole("button", { name: /Toggle low-bw/i }));
    await screen.findByLabelText("Video: Low Bandwidth Test Lecture");
    fireEvent.click(screen.getByRole("button", { name: /Toggle low-bw/i }));
    const finalAudio = await screen.findByLabelText("Lecture audio: Low Bandwidth Test Lecture") as HTMLAudioElement;
    fireEvent.loadedMetadata(audioEl);
    Object.defineProperty(finalAudio, "duration", { configurable: true, value: 120 });
    fireEvent.loadedMetadata(finalAudio);

    await waitFor(() => {
      expect(finalAudio.currentTime).toBe(42);
      expect(finalAudio.playbackRate).toBe(1.5);
      expect(finalAudio.volume).toBeCloseTo(0.65);
      expect(finalAudio.muted).toBe(true);
      expect(finalAudio.paused).toBe(false);
    });

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(screen.getByRole("button", { name: /Toggle low-bw/i }));
    const pausedVideo = await screen.findByLabelText("Video: Low Bandwidth Test Lecture") as HTMLVideoElement;
    fireEvent.loadedMetadata(pausedVideo);
    expect(pausedVideo.paused).toBe(true);
    expect(pausedVideo.currentTime).toBe(42);
    expect(pausedVideo.muted).toBe(true);
  });
});
