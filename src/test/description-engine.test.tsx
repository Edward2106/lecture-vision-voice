import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAnnouncer } from "@/hooks/useAnnouncer";
import { useDescriptionEngine, type EngineOptions } from "@/hooks/useDescriptionEngine";
import type { EffectiveDescription } from "@/lib/storage";

function makeDesc(id: string, t: number, extra: Partial<EffectiveDescription> = {}): EffectiveDescription {
  const text = extra.text ?? `Description ${id}`;
  return {
    id,
    t,
    text,
    original_text: extra.original_text ?? text,
    edited: false,
    audio: "audio/test.mp3",
    duration_s: 2,
    placement: "gap",
    priority: 1,
    source: "ocr",
    grounded_score: 0.8,
    confidence_label: "high",
    ...extra,
  };
}

interface MockVideo {
  el: HTMLVideoElement;
  setTime: (t: number) => void;
  setSeeking: (s: boolean) => void;
  playMock: ReturnType<typeof vi.fn>;
  pauseMock: ReturnType<typeof vi.fn>;
  emit: (event: string) => void;
}

function createMockVideo(initialPaused = false): MockVideo {
  const target = new EventTarget();
  let currentTime = 0;
  let paused = initialPaused;
  let seeking = false;
  let ended = false;
  let volume = 1;

  const emit = (event: string) => {
    target.dispatchEvent(new Event(event));
  };

  const playMock = vi.fn(() => {
    paused = false;
    emit("play");
    emit("playing");
    return Promise.resolve();
  });

  const pauseMock = vi.fn(() => {
    paused = true;
    emit("pause");
  });

  const el = {
    get currentTime() {
      return currentTime;
    },
    set currentTime(v: number) {
      currentTime = v;
    },
    get paused() {
      return paused;
    },
    get seeking() {
      return seeking;
    },
    get ended() {
      return ended;
    },
    set ended(v: boolean) {
      ended = v;
    },
    get volume() {
      return volume;
    },
    set volume(v: number) {
      volume = v;
    },
    play: playMock,
    pause: pauseMock,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  } as unknown as HTMLVideoElement;

  return {
    el,
    setTime: (t: number) => {
      currentTime = t;
    },
    setSeeking: (s: boolean) => {
      seeking = s;
    },
    playMock,
    pauseMock,
    emit,
  };
}

class FakeAudio {
  static instances: FakeAudio[] = [];
  static nextPlayError: Error | null = null;

  url: string;
  paused = true;
  private listeners = new Map<string, Set<() => void>>();

  constructor(url: string) {
    this.url = url;
    FakeAudio.instances.push(this);
  }

  addEventListener(type: string, cb: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(cb);
  }

  removeAttribute() {}
  load() {}

  pause() {
    this.paused = true;
  }

  play(): Promise<void> {
    if (FakeAudio.nextPlayError) {
      const err = FakeAudio.nextPlayError;
      FakeAudio.nextPlayError = null;
      return Promise.reject(err);
    }
    this.paused = false;
    return Promise.resolve();
  }

  trigger(type: "ended" | "error") {
    for (const cb of this.listeners.get(type) ?? []) cb();
  }
}

class FakeUtterance {
  text: string;
  voice: SpeechSynthesisVoice | null = null;
  lang = "";
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

interface FakeSpeechController {
  utterances: FakeUtterance[];
  cancelMock: ReturnType<typeof vi.fn>;
  setVoices: (voices: Partial<SpeechSynthesisVoice>[]) => void;
  emitVoicesChanged: () => void;
}

function installFakeSpeech(initialVoices: Partial<SpeechSynthesisVoice>[] = []): FakeSpeechController {
  let voices = initialVoices as SpeechSynthesisVoice[];
  const utterances: FakeUtterance[] = [];
  const target = new EventTarget();
  const cancelMock = vi.fn();

  const synth = {
    getVoices: () => voices,
    cancel: cancelMock,
    speak: (u: FakeUtterance) => {
      utterances.push(u);
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  };

  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    writable: true,
    value: synth,
  });
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", {
    configurable: true,
    writable: true,
    value: FakeUtterance,
  });

  return {
    utterances,
    cancelMock,
    setVoices: (next) => {
      voices = next as SpeechSynthesisVoice[];
    },
    emitVoicesChanged: () => {
      target.dispatchEvent(new Event("voiceschanged"));
    },
  };
}

const flushMicrotasks = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("useAnnouncer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("serializes messages, clears after hold duration, allows later repeats, and cancels immediately", () => {
    const { result } = renderHook(() => useAnnouncer());

    act(() => {
      result.current.say("First message");
      result.current.say("First message"); // duplicate while active ignored
      result.current.say("Second message");
      result.current.say("   "); // empty ignored
    });

    expect(result.current.message).toBe("First message");

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(result.current.message).toBe("Second message");

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    // Cleared once queue drains so banner disappears and later identical message re-announces.
    expect(result.current.message).toBe("");

    act(() => {
      result.current.say("First message");
    });
    expect(result.current.message).toBe("First message");

    act(() => {
      result.current.cancel();
    });
    expect(result.current.message).toBe("");
  });
});

describe("useDescriptionEngine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeAudio.instances = [];
    FakeAudio.nextPlayError = null;
    vi.stubGlobal("Audio", FakeAudio);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function setup(overrides: Partial<EngineOptions> = {}, initialPaused = false) {
    const video = createMockVideo(initialPaused);
    const videoRef = { current: video.el };
    const announce = vi.fn();
    const cancelAnnouncements = vi.fn();
    const onStatus = vi.fn();
    const onError = vi.fn();

    const baseProps: EngineOptions = {
      videoRef,
      enabled: true,
      packId: "pack-1",
      volume: 0.8,
      descriptions: [
        makeDesc("d0", 0),
        makeDesc("d5", 5),
        makeDesc("d10", 10, { placement: "pause" }),
      ],
      mode: "audio",
      level: "all",
      lang: "en",
      resolveAudioUrl: (f) => `/packs/pack-1/${f}`,
      announce,
      cancelAnnouncements,
      onStatus,
      onError,
      ...overrides,
    };

    const hook = renderHook((props: EngineOptions) => useDescriptionEngine(props), {
      initialProps: baseProps,
    });

    return { video, videoRef, announce, cancelAnnouncements, onStatus, onError, baseProps, ...hook };
  }

  it("fires a description at t=0 immediately at playback start and does not double-fire on repeated ticks", async () => {
    installFakeSpeech();
    const { video, result } = setup();

    act(() => {
      video.setTime(0);
      video.emit("playing");
    });
    await flushMicrotasks();

    expect(FakeAudio.instances).toHaveLength(1);
    expect(result.current.active?.id).toBe("d0");

    // Repeated timeupdate at t=0 and t=0.2 must not double-enqueue d0.
    act(() => {
      video.emit("timeupdate");
      video.setTime(0.2);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(1);
  });

  it("handles seeking to the exact timestamp of a description consistently (playing and paused)", async () => {
    installFakeSpeech();
    const { video } = setup({ descriptions: [makeDesc("d5", 5), makeDesc("d10", 10)] });

    // Seek directly to t=5 while playing -> fires once immediately on seeked.
    act(() => {
      video.setSeeking(true);
      video.setTime(5);
      video.emit("seeking");
      video.setSeeking(false);
      video.emit("seeked");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(1);

    // Finish d5, pause video, seek to t=10 while paused -> must NOT fire while paused, then fires once on Play.
    act(() => {
      FakeAudio.instances[0]?.trigger("ended");
    });
    await flushMicrotasks();

    act(() => {
      video.pauseMock();
      video.setSeeking(true);
      video.setTime(10);
      video.emit("seeking");
      video.setSeeking(false);
      video.emit("seeked");
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(1);

    act(() => {
      void video.playMock();
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(2);
  });

  it("skips descriptions on forward seek and allows replay after backward seek", async () => {
    installFakeSpeech();
    const { video } = setup({ descriptions: [makeDesc("d5", 5), makeDesc("d10", 10)] });

    // Forward seek to t=7 skips d5.
    act(() => {
      video.setSeeking(true);
      video.setTime(7);
      video.emit("seeking");
      video.setSeeking(false);
      video.emit("seeked");
      video.setTime(7.25);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(0);

    // Cross t=10 -> fires d10.
    act(() => {
      video.setTime(8.5);
      video.emit("timeupdate");
      video.setTime(10.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(1);
    act(() => {
      FakeAudio.instances[0]?.trigger("ended");
    });
    await flushMicrotasks();

    // Backward seek to t=4.8 -> crossing t=5 fires d5.
    act(() => {
      video.setSeeking(true);
      video.setTime(4.8);
      video.emit("seeking");
      video.setSeeking(false);
      video.emit("seeked");
      video.setTime(5.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(2);
  });

  it("serializes overlapping gap and pause collisions and keeps video paused across consecutive pause items", async () => {
    installFakeSpeech();
    const descriptions = [
      makeDesc("g1", 5, { placement: "gap", priority: 1, audio: "g1.mp3" }),
      makeDesc("p1", 5, { placement: "pause", priority: 2, audio: "p1.mp3" }),
      makeDesc("p2", 5.2, { placement: "pause", priority: 1, audio: "p2.mp3" }),
    ];
    const { video, result } = setup({ descriptions, mode: "audio", volume: 1 });

    // Cross t=5 -> g1 starts (ducked, video still playing), p1 queued.
    act(() => {
      video.setTime(4.5);
      video.emit("timeupdate");
      video.setTime(5.05);
      video.emit("timeupdate");
    });
    await flushMicrotasks();

    expect(result.current.active?.id).toBe("g1");
    expect(video.el.paused).toBe(false);
    expect(video.el.volume).toBeCloseTo(0.3);
    expect(FakeAudio.instances).toHaveLength(1);

    // While g1 is playing, video advances across 5.2 -> p2 is also queued (never plays simultaneously).
    act(() => {
      video.setTime(5.25);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(1);

    // g1 finishes -> p1 starts immediately, unducks volume, and pauses video.
    act(() => {
      FakeAudio.instances[0]?.trigger("ended");
    });
    await flushMicrotasks();

    expect(result.current.active?.id).toBe("p1");
    expect(video.el.paused).toBe(true);
    expect(video.el.volume).toBe(1);
    expect(video.pauseMock).toHaveBeenCalledTimes(1);
    expect(video.playMock).toHaveBeenCalledTimes(0);

    // p1 finishes -> p2 is next and ALSO pauses video, so video stays paused without play/pause thrashing!
    act(() => {
      FakeAudio.instances[1]?.trigger("ended");
    });
    await flushMicrotasks();

    expect(result.current.active?.id).toBe("p2");
    expect(video.el.paused).toBe(true);
    expect(video.playMock).toHaveBeenCalledTimes(0);

    // p2 finishes -> no more pause items -> video resumes cleanly ONCE!
    act(() => {
      FakeAudio.instances[2]?.trigger("ended");
    });
    await flushMicrotasks();

    expect(result.current.active).toBeNull();
    expect(video.el.paused).toBe(false);
    expect(video.playMock).toHaveBeenCalledTimes(1);
  });

  it("ducks to 30%, respects mid-duck user volume change, and restores on completion, cancel, and unmount", async () => {
    installFakeSpeech();
    const { video, rerender, baseProps, unmount } = setup({
      descriptions: [makeDesc("d1", 1), makeDesc("d2", 3)],
      mode: "audio",
      volume: 0.8,
    });

    expect(video.el.volume).toBeCloseTo(0.8);

    // Trigger d1 -> ducks to 0.24.
    act(() => {
      video.setTime(1.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(video.el.volume).toBeCloseTo(0.24);

    // User changes volume to 0.5 mid-ducking -> updates ducked volume to 0.15 and restores to 0.5 on completion.
    rerender({ ...baseProps, descriptions: [makeDesc("d1", 1), makeDesc("d2", 3)], volume: 0.5 });
    expect(video.el.volume).toBeCloseTo(0.15);

    act(() => {
      FakeAudio.instances[0]?.trigger("ended");
    });
    await flushMicrotasks();
    expect(video.el.volume).toBeCloseTo(0.5);

    // Trigger d2 -> ducks to 0.15, then unmount while still ducked -> synchronously restores 0.5!
    act(() => {
      video.setTime(3.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(video.el.volume).toBeCloseTo(0.15);

    unmount();
    expect(video.el.volume).toBeCloseTo(0.5);
  });

  it("handles mid-description user Play and user Pause without unexpected auto-resume or leaked queue", async () => {
    installFakeSpeech();
    const descriptions = [
      makeDesc("p1", 1, { placement: "pause" }),
      makeDesc("p2", 1, { placement: "pause", priority: 2 }),
    ];
    const { video, result } = setup({ descriptions, mode: "pause", volume: 1 });

    // Cross t=1 -> engine pauses video for p1 (p2 queued).
    act(() => {
      video.setTime(1.1);
      video.emit("timeupdate");
      vi.advanceTimersByTime(1);
    });
    await flushMicrotasks();
    expect(video.el.paused).toBe(true);
    expect(result.current.active?.id).toBe("p1");

    // User manually presses Play mid-description -> video plays ducked to 0.3.
    act(() => {
      void video.playMock();
    });
    expect(video.el.paused).toBe(false);
    expect(video.el.volume).toBeCloseTo(0.3);

    // User then manually presses Pause mid-description -> cancels active + queued p2, restores volume, stays paused!
    act(() => {
      video.pauseMock();
    });
    await flushMicrotasks();

    expect(result.current.active).toBeNull();
    expect(video.el.volume).toBe(1);
    expect(video.el.paused).toBe(true);

    // Late ended callback on old audio must be completely ignored (generation guard).
    const playCallsBefore = video.playMock.mock.calls.length;
    act(() => {
      FakeAudio.instances[0]?.trigger("ended");
    });
    await flushMicrotasks();
    expect(video.playMock).toHaveBeenCalledTimes(playCallsBefore);
    expect(FakeAudio.instances).toHaveLength(1); // p2 never started
  });

  it("cancels active and queued work on mode change, detail-level change, and packId change", async () => {
    const speech = installFakeSpeech([{ lang: "en-US", localService: true, default: true }]);
    const descriptions = [
      makeDesc("d1", 1, { audio: null }),
      makeDesc("d2", 1, { audio: null, priority: 2 }),
    ];
    const { video, result, rerender, baseProps } = setup({ descriptions, mode: "audio", level: "all" });

    act(() => {
      video.setTime(1.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(speech.utterances).toHaveLength(1);
    expect(result.current.active?.id).toBe("d1");

    // Mode change mid-description -> cancels speech and queue, restores volume, does not replay d1/d2 at t=1.1.
    rerender({ ...baseProps, descriptions, mode: "pause", level: "all" });
    await flushMicrotasks();
    expect(speech.cancelMock).toHaveBeenCalled();
    expect(result.current.active).toBeNull();
    expect(video.el.volume).toBeCloseTo(0.8);

    act(() => {
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(speech.utterances).toHaveLength(1); // nothing re-fired at t=1.1

    // Pack change resets cursor back to initialCursor() so t=0 in the new pack fires.
    const pack2Descs = [makeDesc("new0", 0, { audio: "new.mp3" })];
    video.setTime(0);
    rerender({ ...baseProps, packId: "pack-2", descriptions: pack2Descs, mode: "audio", level: "essential" });
    act(() => {
      video.emit("playing");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(1);
  });

  it("degrades directly to text announcement on NotAllowedError and resumes paused video after hold", async () => {
    installFakeSpeech();
    const autoplayErr = new Error("Autoplay blocked");
    autoplayErr.name = "NotAllowedError";
    FakeAudio.nextPlayError = autoplayErr;

    const { video, announce, onStatus } = setup({
      descriptions: [makeDesc("p1", 1, { text: "Chart axes", duration_s: 2 })],
      mode: "pause",
    });

    act(() => {
      video.setTime(1.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();

    expect(onStatus).toHaveBeenCalledWith(expect.stringMatching(/blocked description audio/i));
    expect(announce).toHaveBeenCalledWith("Chart axes");
    expect(video.el.paused).toBe(true);

    // Advance past reading hold (2000 ms) -> resumes video cleanly, never stuck paused!
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    await flushMicrotasks();
    expect(video.el.paused).toBe(false);
    expect(video.playMock).toHaveBeenCalledTimes(1);
  });

  it("degrades to text announcement when local speechSynthesis errors or only network voices exist, and filters detail level", async () => {
    // Only network voices -> unavailable -> announces text and holds.
    const speech = installFakeSpeech([{ lang: "en-US", localService: false, default: true }]);
    const descriptions = [
      makeDesc("p2", 1, { text: "Extra detail", audio: null, priority: 2, duration_s: 2 }),
      makeDesc("p1", 2, { text: "Core equation", audio: null, priority: 1, duration_s: 2 }),
    ];
    const { video, announce, onStatus } = setup({ descriptions, mode: "audio", level: "essential" });

    // t=1.1 crosses priority 2 only -> filtered out in "essential" level.
    act(() => {
      video.setTime(1.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(announce).not.toHaveBeenCalled();

    // Wait past VOICE_LOAD_TIMEOUT_MS isn't even needed because voices.length > 0 (just localService: false).
    // Cross t=2.1 -> priority 1 runs, sees no localService voice, announces text.
    act(() => {
      video.setTime(2.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(onStatus).toHaveBeenCalledWith(expect.stringMatching(/no on-device voice/i));
    expect(announce).toHaveBeenCalledWith("Core equation");

    act(() => {
      vi.advanceTimersByTime(2100);
    });
    await flushMicrotasks();

    // Now install a local voice that fires onerror -> also degrades to text announcement cleanly.
    speech.setVoices([{ lang: "en-US", localService: true, default: true }]);
    act(() => {
      video.setSeeking(true);
      video.setTime(1.8);
      video.emit("seeking");
      video.setSeeking(false);
      video.emit("seeked");
      video.setTime(2.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(speech.utterances).toHaveLength(1);
    act(() => {
      speech.utterances[0]?.onerror?.();
    });
    await flushMicrotasks();
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it("waits for late voiceschanged loading, uses only localService voices, and avoids double 'Possibly:' on audio fallback", async () => {
    const speech = installFakeSpeech([]); // initially empty!
    const { video, onStatus, announce } = setup({
      descriptions: [makeDesc("u1", 1, { text: "Sloping red line", audio: "missing.mp3", confidence_label: "uncertain" })],
      mode: "audio",
    });

    act(() => {
      video.setTime(1.1);
      video.emit("timeupdate");
    });
    await flushMicrotasks();
    // Waiting for voiceschanged...
    expect(speech.utterances).toHaveLength(0);

    // Browser finishes loading a cloud voice and a local voice 120 ms later.
    act(() => {
      speech.setVoices([
        { lang: "en-US", localService: false, default: true, name: "Network Voice" },
        { lang: "en-US", localService: true, default: false, name: "Local Voice" },
      ]);
      speech.emitVoicesChanged();
    });
    await flushMicrotasks();

    // First speaks "Possibly:" prefix with the local voice.
    expect(speech.utterances).toHaveLength(1);
    expect(speech.utterances[0]?.text).toBe("Possibly:");
    expect((speech.utterances[0]?.voice as unknown as { localService: boolean }).localService).toBe(true);

    act(() => {
      speech.utterances[0]?.onend?.();
    });
    await flushMicrotasks();

    // Now tries missing.mp3 -> fails -> falls back to local TTS WITHOUT repeating "Possibly:" twice!
    expect(FakeAudio.instances).toHaveLength(1);
    act(() => {
      FakeAudio.instances[0]?.trigger("error");
    });
    await flushMicrotasks();

    expect(onStatus).toHaveBeenCalledWith(expect.stringMatching(/using the on-device voice/i));
    expect(speech.utterances).toHaveLength(2);
    expect(speech.utterances[1]?.text).toBe("Sloping red line");
    expect(announce).not.toHaveBeenCalled();

    act(() => {
      speech.utterances[1]?.onend?.();
    });
    await flushMicrotasks();
  });

  it("supports Off mode (silent) and Text-only mode (polite announcement only, no pause or duck)", async () => {
    const speech = installFakeSpeech([{ lang: "en-US", localService: true, default: true }]);
    const descriptions = [makeDesc("u1", 1, { text: "Formula x=1", placement: "pause", confidence_label: "uncertain" })];

    const off = setup({ descriptions, mode: "off", volume: 0.9 });
    act(() => {
      off.video.setTime(1.2);
      off.video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(0);
    expect(speech.utterances).toHaveLength(0);
    expect(off.announce).not.toHaveBeenCalled();
    expect(off.video.el.paused).toBe(false);
    expect(off.video.el.volume).toBeCloseTo(0.9);
    off.unmount();

    const textOnly = setup({ descriptions, mode: "text", volume: 0.9 });
    act(() => {
      textOnly.video.setTime(1.2);
      textOnly.video.emit("timeupdate");
    });
    await flushMicrotasks();
    expect(FakeAudio.instances).toHaveLength(0);
    expect(speech.utterances).toHaveLength(0);
    expect(textOnly.announce).toHaveBeenCalledWith("Possibly: Formula x=1");
    expect(textOnly.video.el.paused).toBe(false);
    expect(textOnly.video.el.volume).toBeCloseTo(0.9);
  });
});
