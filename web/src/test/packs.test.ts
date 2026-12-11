import { describe, expect, it } from "vitest";
import { parseIndex, parseManifest } from "@/lib/packs";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync("public/packs/demo-mock/manifest.json", "utf8")) as { descriptions: unknown[] } & Record<string, unknown>;

describe("pack parsing", () => {
  it("accepts the demo pack with all 6 descriptions and 3 slides", () => {
    const r = parseManifest(demo);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.manifest.descriptions).toHaveLength(6);
      expect(r.data.manifest.slides).toHaveLength(3);
      expect(r.data.manifest.lecture.mock).toBe(true);
    }
  });
  it("rejects a manifest without a lecture section", () => {
    expect(parseManifest({ files: {} }).ok).toBe(false);
  });
  it("skips malformed descriptions instead of failing", () => {
    const r = parseManifest({ ...demo, descriptions: [...demo.descriptions, { id: "bad" }] });
    expect(r.ok && r.data.skipped).toBe(1);
  });
  it("rejects an index without a packs list", () => {
    expect(parseIndex("<html>").ok).toBe(false);
  });
  it("supports optional transcript_segments backward-compatibly and remaps or clamps slide_index safely", () => {
    const legacy = parseManifest(demo);
    expect(legacy.ok && legacy.data.manifest.transcript_segments).toBeUndefined();

    const withSegments = parseManifest({
      ...demo,
      slides: [
        { t: 30, thumb: "slides/s2.svg", ocr_text: "OLS regression" },
        { t: 5, thumb: "slides/s1.svg", ocr_text: "Intro" },
      ],
      transcript_segments: [
        { start: 0, end: 4, slide_index: null, highlighted_terms: [] },
        { start: 32, end: 38, slide_index: 0, highlighted_terms: ["OLS"] },
      ],
    });
    expect(withSegments.ok).toBe(true);
    if (withSegments.ok) {
      expect(withSegments.data.skipped).toBe(0);
      // Unsorted slide at origIdx 0 (t=30) moved to sorted index 1!
      expect(withSegments.data.manifest.transcript_segments).toEqual([
        { start: 0, end: 4, slide_index: null, highlighted_terms: [] },
        { start: 32, end: 38, slide_index: 1, highlighted_terms: ["OLS"] },
      ]);
    }

    const warnSpy = () => {};
    const origWarn = console.warn;
    console.warn = warnSpy;
    try {
      const malformed = parseManifest({
        ...demo,
        transcript_segments: [
          { start: 10, end: 15, slide_index: 99, highlighted_terms: ["OLS", "  ", 42] },
          { start: 20, end: 10, slide_index: 0, highlighted_terms: [] },
        ],
      });
      expect(malformed.ok).toBe(true);
      if (malformed.ok) {
        expect(malformed.data.skipped).toBe(1);
        expect(malformed.data.manifest.transcript_segments).toEqual([
          { start: 10, end: 15, slide_index: null, highlighted_terms: ["OLS"] },
        ]);
      }
    } finally {
      console.warn = origWarn;
    }
  });
});
