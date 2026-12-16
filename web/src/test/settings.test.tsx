import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { SettingsProvider, useSettings } from "@/context/SettingsContext";
import { useDescriptionEngine } from "@/hooks/useDescriptionEngine";
import {
  DEFAULT_GLOBAL_SETTINGS,
  LEGACY_KEYS,
  SETTINGS_SCHEMA_VERSION,
  SETTINGS_STORAGE_KEY,
  applySettingsToDom,
  loadGlobalSettings,
  saveGlobalSettings,
  validateGlobalSettings,
  validateSpeechRate,
} from "@/lib/settings";
import type { EffectiveDescription } from "@/lib/storage";

describe("Global settings store (Subphase 3.1)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.className = "";
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-font");
    document.documentElement.removeAttribute("data-caption-size");
    document.documentElement.removeAttribute("data-reduce-motion");
    document.documentElement.lang = "en";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("validates every field individually and falls back to defaults field-by-field", () => {
    expect(validateGlobalSettings(null)).toEqual(DEFAULT_GLOBAL_SETTINGS);
    expect(validateGlobalSettings(["invalid"])).toEqual(DEFAULT_GLOBAL_SETTINGS);

    const mixed = validateGlobalSettings({
      descriptionMode: "pause", // valid
      detailLevel: "invalid-level", // invalid -> "all"
      speechRate: 3.5, // out of [0.5, 2.0] -> 1.0
      captionSize: "xlarge", // valid
      font: "comic-sans", // invalid -> "atkinson"
      theme: "dark", // valid
      reduceMotion: "yes", // non-boolean -> false
      lowBandwidth: true, // valid
      language: "vi", // valid
    });

    expect(mixed).toEqual({
      descriptionMode: "pause",
      detailLevel: "all",
      speechRate: 1.0,
      captionSize: "xlarge",
      font: "atkinson",
      theme: "dark",
      reduceMotion: false,
      lowBandwidth: true,
      language: "vi",
    });

    expect(validateSpeechRate(0.5)).toBe(0.5);
    expect(validateSpeechRate(2.0)).toBe(2.0);
    expect(validateSpeechRate(1.25)).toBe(1.25);
    expect(validateSpeechRate(0.49)).toBe(1.0);
    expect(validateSpeechRate(2.01)).toBe(1.0);
    expect(validateSpeechRate(Number.NaN)).toBe(1.0);
    expect(validateSpeechRate(Number.POSITIVE_INFINITY)).toBe(1.0);
  });

  it("migrates Phase 1/2 legacy keys idempotently without losing user values or overwriting newer v1 saves", () => {
    window.localStorage.setItem(LEGACY_KEYS.description, JSON.stringify({ mode: "audio", level: "essential" }));
    window.localStorage.setItem(LEGACY_KEYS.theme, "dark");
    window.localStorage.setItem(LEGACY_KEYS.font, "lexend");
    window.localStorage.setItem(LEGACY_KEYS.transcriptLarge, "1");

    const first = loadGlobalSettings();
    expect(first).toEqual({
      ...DEFAULT_GLOBAL_SETTINGS,
      descriptionMode: "audio",
      detailLevel: "essential",
      theme: "dark",
      font: "lexend",
      captionSize: "large",
    });

    // Migration persisted versioned v1 record.
    const stored = JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY)!) as Record<string, unknown>;
    expect(stored["version"]).toBe(SETTINGS_SCHEMA_VERSION);

    // Subsequent v1 update is preserved even though legacy keys still exist (idempotent).
    saveGlobalSettings({ ...first, theme: "light", language: "vi" });
    const second = loadGlobalSettings();
    expect(second.theme).toBe("light");
    expect(second.language).toBe("vi");
  });

  it("handles corrupted JSON, unknown schema versions, and blocked localStorage (SecurityError) safely", () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, "{broken-json");
    expect(loadGlobalSettings()).toEqual(DEFAULT_GLOBAL_SETTINGS);

    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ version: 999, theme: "dark" }));
    expect(loadGlobalSettings()).toEqual(DEFAULT_GLOBAL_SETTINGS);

    vi.spyOn(Object.getPrototypeOf(window.localStorage), "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Object.getPrototypeOf(window.localStorage), "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });

    expect(loadGlobalSettings()).toEqual(DEFAULT_GLOBAL_SETTINGS);
    expect(saveGlobalSettings({ ...DEFAULT_GLOBAL_SETTINGS, theme: "dark" })).toBe(false);

    const wrapper = ({ children }: { children: ReactNode }) => <SettingsProvider>{children}</SettingsProvider>;
    const { result } = renderHook(() => useSettings(), { wrapper });
    act(() => {
      const ok = result.current.updateSettings({ theme: "dark", language: "vi", reduceMotion: true });
      expect(ok).toBe(false);
    });
    // In-memory UI state and DOM attributes still update cleanly even when storage is blocked!
    expect(result.current.settings.theme).toBe("dark");
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    expect(document.documentElement.lang).toBe("vi");
    expect(document.documentElement.dataset["reduceMotion"]).toBe("true");
  });

  it("applies theme, font CSS variable, caption size CSS variable, reduced motion, and lang to <html>", () => {
    applySettingsToDom({
      ...DEFAULT_GLOBAL_SETTINGS,
      theme: "dark",
      font: "system",
      captionSize: "xlarge",
      reduceMotion: true,
      lowBandwidth: true,
      language: "vi",
    });

    const root = document.documentElement;
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.dataset["theme"]).toBe("dark");
    expect(root.dataset["font"]).toBe("system");
    expect(root.style.getPropertyValue("--app-font-family")).toContain("system-ui");
    expect(root.dataset["captionSize"]).toBe("xlarge");
    expect(root.style.getPropertyValue("--caption-font-size")).toBe("1.625rem");
    expect(root.dataset["reduceMotion"]).toBe("true");
    expect(root.dataset["lowBandwidth"]).toBe("true");
    expect(root.lang).toBe("vi");
  });

  it("applies configured speechRate to fallback SpeechSynthesisUtterance", async () => {
    const utterances: Array<{ text: string; rate: number }> = [];
    class FakeUtterance {
      text: string;
      voice: unknown = null;
      lang = "";
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
        utterances.push(this);
      }
    }
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: {
        getVoices: () => [{ lang: "en-US", localService: true, default: true }],
        cancel: vi.fn(),
        speak: (u: FakeUtterance) => u.onend?.(),
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    Object.defineProperty(globalThis, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: FakeUtterance,
    });

    const target = new EventTarget();
    const fakeMedia = {
      currentTime: 0,
      paused: false,
      seeking: false,
      ended: false,
      volume: 1,
      play: () => Promise.resolve(),
      pause: () => {},
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    } as unknown as HTMLMediaElement;

    const desc: EffectiveDescription = {
      id: "d1",
      t: 1,
      text: "Rate test",
      original_text: "Rate test",
      edited: false,
      audio: null,
      duration_s: 2,
      placement: "gap",
      priority: 1,
      source: "ocr",
      grounded_score: 0.8,
      confidence_label: "high",
    };

    renderHook(() =>
      useDescriptionEngine({
        videoRef: { current: fakeMedia },
        enabled: true,
        speechRate: 1.4,
        descriptions: [desc],
        mode: "audio",
        level: "all",
        lang: "en",
        resolveAudioUrl: (f) => f,
        announce: () => {},
        cancelAnnouncements: () => {},
        onStatus: () => {},
        onError: () => {},
      }),
    );

    await act(async () => {
      fakeMedia.currentTime = 1.2;
      target.dispatchEvent(new Event("timeupdate"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(utterances).toHaveLength(1);
    expect(utterances[0]?.rate).toBe(1.4);
  });
});
