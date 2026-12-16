import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
it("ships original ear favicon, correctly sized Apple/PWA/social icons and ICO frames", () => {
  const svg = readFileSync("public/favicon.svg", "utf8");
  expect(svg).toContain("<path");
  expect(svg).not.toMatch(/lovable|https?:\/\/(?!www\.w3\.org)/i);
  for (const [file, width, height] of [
    ["favicon-16x16.png", 16, 16],
    ["favicon-32x32.png", 32, 32],
    ["apple-touch-icon.png", 180, 180],
    ["icons/lecture-192.png", 192, 192],
    ["icons/lecture-512.png", 512, 512],
    ["icons/lecture-maskable.png", 512, 512],
    ["lecturesight-preview.png", 1200, 630],
  ] as const) {
    const bytes = readFileSync("public/" + file);
    expect(bytes.readUInt32BE(16)).toBe(width);
    expect(bytes.readUInt32BE(20)).toBe(height);
  }
  const ico = readFileSync("public/favicon.ico");
  expect(ico.readUInt16LE(2)).toBe(1);
  expect(ico.readUInt16LE(4)).toBe(2);
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  expect(manifest.name).toBe("LectureSight");
  expect(manifest.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
});
