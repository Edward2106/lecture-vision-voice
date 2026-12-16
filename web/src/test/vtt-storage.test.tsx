import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Preferences } from "@/components/Preferences";
import {
  DEFAULT_SETTINGS,
  MAX_EDIT_LENGTH,
  buildExport,
  effectiveDescriptions,
  loadEdits,
  loadSettings,
  saveEdits,
  saveSettings,
  validateEdits,
  validateSettings,
} from "@/lib/storage";
import { activeCueIndex, cueText, parseVtt, parseVttTime } from "@/lib/vtt";
import type { PackManifest } from "@/types/pack";

const sampleManifest: PackManifest = {
  lecture: {
    id: "demo-mock",
    title: "Linear Regression",
    lang: "en",
    duration_s: 120,
    license: "CC BY 4.0",
    mock: true,
  },
  files: { video: "video.mp4", captions: "captions.vtt" },
  descriptions: [
    {
      id: "d1",
      t: 10,
      text: "Original slide title",
      audio: "audio/d1.mp3",
      duration_s: 3,
      placement: "gap",
      priority: 1,
      source: "ocr",
      grounded_score: 0.9,
      confidence_label: "high",
    },
    {
      id: "d2",
      t: 25,
      text: "Uncertain curve",
      audio: null,
      duration_s: 4,
      placement: "pause",
      priority: 2,
      source: "vlm",
      grounded_score: 0.5,
      confidence_label: "uncertain",
    },
  ],
  slides: [],
};

describe("WebVTT parser (src/lib/vtt.ts)", () => {
  it("parses mm:ss.mmm and hh:mm:ss.mmm timestamps and rejects invalid formats", () => {
    expect(parseVttTime("01:02.500")).toBeCloseTo(62.5);
    expect(parseVttTime("01:02:03.250")).toBeCloseTo(3723.25);
    expect(parseVttTime("61:00.000")).toBeNull();
    expect(parseVttTime("00:60.000")).toBeNull();
    expect(parseVttTime("00:01,000")).toBeNull();
  });

  it("strips WebVTT cue tags while preserving math inequalities and decoding named/numeric entities", () => {
    expect(cueText("<v Lecturer>For 0 < x and x > 1, <b>f(x)</b> &#39;converges&#x27; &mdash; &amp;lt;ok&amp;gt;</v>")).toBe(
      "For 0 < x and x > 1, f(x) 'converges' — &lt;ok&gt;",
    );
    expect(cueText("Word <00:00:01.500>by <01:00:02.000>word")).toBe("Word by word");
  });

  it("handles BOM, CRLF, header metadata, NOTE/STYLE/REGION blocks, multiple blank lines, cue settings, and out-of-order cues", () => {
    const raw = [
      "\uFEFFWEBVTT - Lecture Captions",
      "Kind: captions",
      "Language: en",
      "",
      "STYLE",
      "::cue { color: yellow; }",
      "",
      "NOTE Ignore this comment block",
      "Even with multiple lines",
      "",
      "",
      "cue-2",
      "00:10.000 --> 00:15.000 align:start position:10%",
      "<v Prof>Second cue: a < b &amp; b > c</v>",
      "",
      "00:01.500 --> 00:04.000",
      "First cue &#39;hello&#39;",
      "",
      "REGION",
      "id:r1",
      "",
      "bad-timing",
      "00:08.000 --> 00:05.000",
      "End before start is skipped",
    ].join("\r\n");

    const res = parseVtt(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.cues).toEqual([
      { id: null, start: 1.5, end: 4, text: "First cue 'hello'" },
      { id: "cue-2", start: 10, end: 15, text: "Second cue: a < b & b > c" },
    ]);

    expect(activeCueIndex(res.cues, 1.49)).toBe(-1);
    expect(activeCueIndex(res.cues, 1.5)).toBe(0);
    expect(activeCueIndex(res.cues, 3.99)).toBe(0);
    expect(activeCueIndex(res.cues, 4.0)).toBe(-1);
    expect(activeCueIndex(res.cues, 12)).toBe(1);
  });

  it("rejects non-WebVTT files such as HTML fallback bodies", () => {
    expect(parseVtt("<!doctype html><html></html>").ok).toBe(false);
    expect(parseVtt("SRT\n1\n00:00:01,000 --> 00:00:02,000\nHi").ok).toBe(false);
  });
});

describe("Local storage persistence & export (src/lib/storage.ts & Preferences.tsx)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("validates settings and edits defensively against malformed data", () => {
    expect(validateSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings(["audio"])).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings({ mode: "bogus", level: "bogus" })).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings({ mode: "pause", level: "essential" })).toEqual({ mode: "pause", level: "essential" });

    expect(validateEdits(null)).toEqual({});
    expect(validateEdits(["bad"])).toEqual({});
    expect(
      validateEdits({
        ok: "Updated text",
        empty: "   ",
        tooLong: "x".repeat(MAX_EDIT_LENGTH + 1),
        num: 42,
      }),
    ).toEqual({ ok: "Updated text" });
  });

  it("persists settings and edits and falls back safely when localStorage is corrupted or throws SecurityError", () => {
    expect(saveSettings({ mode: "audio", level: "essential" })).toBe(true);
    expect(loadSettings()).toEqual({ mode: "audio", level: "essential" });

    expect(saveEdits("demo-mock", { d1: "Human refined slide title" })).toBe(true);
    expect(loadEdits("demo-mock")).toEqual({ d1: "Human refined slide title" });

    // Corrupted JSON returns safe defaults without throwing.
    window.localStorage.setItem("lecturesight-description-settings", "{not-json");
    window.localStorage.setItem("lecturesight-edits:demo-mock", "{not-json");
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(loadEdits("demo-mock")).toEqual({});

    // Blocked storage (SecurityError) never throws in storage helpers or Preferences component.
    vi.spyOn(Object.getPrototypeOf(window.localStorage), "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Object.getPrototypeOf(window.localStorage), "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Object.getPrototypeOf(window.localStorage), "removeItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });

    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings({ mode: "text", level: "all" })).toBe(false);
    expect(loadEdits("demo-mock")).toEqual({});
    expect(saveEdits("demo-mock", { d1: "Edit" })).toBe(false);

    const { unmount } = render(<Preferences />);
    const themeBtn = screen.getByRole("button", { name: /theme:/i });
    const fontBtn = screen.getByRole("button", { name: /lexend font/i });
    fireEvent.click(themeBtn);
    fireEvent.click(fontBtn);
    expect(fontBtn).toHaveAttribute("aria-pressed", "true");
    unmount();
  });

  it("marks edited descriptions as human_edit, invalidates stale audio, and builds valid export JSON", () => {
    const eff = effectiveDescriptions(sampleManifest.descriptions, { d1: "Edited title" });
    expect(eff[0]).toMatchObject({
      id: "d1",
      text: "Edited title",
      source: "human_edit",
      audio: null,
      edited: true,
      original_text: "Original slide title",
    });
    expect(eff[1]).toMatchObject({
      id: "d2",
      edited: false,
      original_text: "Uncertain curve",
    });

    const exported = buildExport(sampleManifest, eff);
    expect(exported.format).toBe("lecturesight-descriptions-export");
    expect(exported.version).toBe(1);
    expect(exported.note).toBe("MOCK DATA: not real pipeline output");
    expect(exported.descriptions[0]).toMatchObject({
      id: "d1",
      text: "Edited title",
      source: "human_edit",
      audio: null,
      edited_locally: true,
      original_text: "Original slide title",
      audio_invalidated: true,
    });
    expect(exported.descriptions[1]).toMatchObject({
      id: "d2",
      edited_locally: false,
    });
    expect("audio_invalidated" in (exported.descriptions[1] ?? {})).toBe(false);
  });
});
