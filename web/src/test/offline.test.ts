import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { coreAssets, saveCore, validAsset } from "@/lib/offline";
import { parseManifest } from "@/lib/packs";

const parsed = parseManifest(
  JSON.parse(readFileSync("public/packs/demo-mock/manifest.json", "utf8")),
);
if (!parsed.ok) throw Error("invalid demo");
const manifest = parsed.data.manifest;
afterEach(() => vi.unstubAllGlobals());
it("ships stand-alone manifest and correctly sized local PNGs", () => {
  const app = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  expect(app).toMatchObject({
    name: "LectureSight",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "en",
  });
  expect(app.icons.map((i: { sizes: string }) => i.sizes)).toEqual([
    "192x192",
    "512x512",
    "512x512",
  ]);
  expect(app.icons[2].purpose).toBe("maskable");
  for (const icon of app.icons) {
    const png = readFileSync("public" + icon.src);
    expect(png.readUInt32BE(16) + "x" + png.readUInt32BE(20)).toBe(icon.sizes);
  }
});
it("excludes lecture video, cross-origin and traversal references", () => {
  const paths = [
    ...coreAssets("demo-mock", {
      ...manifest,
      files: { ...manifest.files, audio: "https://example.org/a" },
      slides: [{ t: 0, thumb: "../escape", ocr_text: "" }],
    }).keys(),
  ];
  expect(
    paths.every(
      (p) => p.startsWith("/packs/demo-mock/") && !p.includes("..") && !p.includes("https"),
    ),
  ).toBe(true);
  expect(paths).not.toContain("/packs/demo-mock/video.mp4");
});
it.each([
  [206, "audio/wav", "RIFF"],
  [404, "audio/wav", "missing"],
  [200, "audio/wav", "<!doctype html>"],
  [200, "text/html", "<html>"],
])("rejects incomplete or mislabeled audio", async (status, type, body) => {
  expect(
    await validAsset(
      new Response(String(body), {
        status: Number(status),
        headers: { "content-type": String(type) },
      }),
      "audio",
      manifest,
    ),
  ).toBe(false);
});
it("rejects invalid manifests and HTML returned as VTT", async () => {
  expect(await validAsset(Response.json({}), "manifest", manifest)).toBe(false);
  expect(
    await validAsset(
      new Response("<html>", { headers: { "content-type": "text/vtt" } }),
      "captions",
      manifest,
    ),
  ).toBe(false);
});
it.each(["network", "quota"])("reports a %s failure", async (failure) => {
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async () => undefined,
      put: async () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    }),
  });
  vi.stubGlobal("fetch", async () => {
    if (failure === "network") throw Error("offline");
    return Response.json(manifest);
  });
  const progress = vi.fn();
  await saveCore("demo-mock", manifest, progress);
  expect(progress.mock.lastCall?.[0].key).toBe(
    failure === "quota" ? "failedQuota" : "failedNetwork",
  );
});
