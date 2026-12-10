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
});
