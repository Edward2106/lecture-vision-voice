import { describe, it, expect, vi } from "vitest";
import { Blob as NodeBlob } from "node:buffer";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { zipSync, strToU8 } from "fflate";
import "fake-indexeddb/auto";
import { decodePackZip, validateCaptions, IMPORT_LIMITS } from "@/lib/import-zip";
import {
  saveLocalPack,
  listLocalPacks,
  readLocalPack,
  deleteLocalPack,
  localAssetResolver,
} from "@/lib/local-packs";

function files(
  root = "public/packs/manual-flowchart-demo",
  prefix = "",
): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(root)) {
    if (statSync(root + "/" + name).isDirectory())
      Object.assign(out, files(root + "/" + name, prefix + name + "/"));
    else out[prefix + name] = new Uint8Array(readFileSync(root + "/" + name));
  }
  return out;
}
function zip(entries = files()) {
  return zipSync(entries, { level: 0 }).buffer as ArrayBuffer;
}
describe("bounded ZIP validation", () => {
  it("accepts root and single-folder pipeline packs, preserving original metadata", () => {
    const source = files();
    const manifest = JSON.parse(new TextDecoder().decode(source["manifest.json"]));
    manifest.attribution = { author: "Original author", license: "CC BY 4.0" };
    source["manifest.json"] = strToU8(JSON.stringify(manifest));
    for (const wrapped of [false, true]) {
      const data = decodePackZip(
        zip(
          wrapped
            ? Object.fromEntries(Object.entries(source).map(([k, v]) => ["lesson/" + k, v]))
            : source,
        ),
      );
      expect(data.manifest.descriptions).toHaveLength(3);
      expect(JSON.parse(data.originalManifest).attribution.author).toBe("Original author");
    }
  });
  it.each([
    "../video.mp4",
    "/video.mp4",
    "C:/video.mp4",
    "bad\\video.mp4",
    "bad/%2e%2e/video.mp4",
    "./video.mp4",
    "file.json/a.txt",
  ])("rejects unsafe or conflicting path %s", (path) => {
    const f = files();
    f[path] = strToU8("unsafe");
    if (path.startsWith("file.json/")) f["file.json"] = strToU8("{}");
    expect(() => decodePackZip(zip(f))).toThrow("unsafe");
  });
  it("rejects case-colliding paths", () => {
    const f = files();
    f["VIDEO.MP4"] = f["video.mp4"]!;
    expect(() => decodePackZip(zip(f))).toThrow("unsafe");
  });
  it("rejects malformed ZIP and CRC corruption", () => {
    expect(() => decodePackZip(new ArrayBuffer(30))).toThrow();
    const b = new Uint8Array(zip());
    b[70] = (b[70] ?? 0) ^ 1;
    expect(() => decodePackZip(b.buffer)).toThrow();
  });
  it("rejects oversized declared files before inflation", () => {
    const b = new Uint8Array(zip()),
      v = new DataView(b.buffer);
    const central = v.getUint32(b.length - 6, true);
    v.setUint32(central + 24, IMPORT_LIMITS.file + 1, true);
    expect(() => decodePackZip(b.buffer)).toThrow();
  });
  it("caps actual decompression when headers lie", () => {
    const f = files();
    f["large.txt"] = strToU8("A".repeat(2 ** 20));
    const b = zipSync(f, { level: 6 });
    const v = new DataView(b.buffer);
    let at = v.getUint32(b.length - 6, true);
    while (v.getUint32(at, true) === 0x02014b50) {
      const len = v.getUint16(at + 28, true);
      if (new TextDecoder().decode(b.subarray(at + 46, at + 46 + len)) === "large.txt") {
        const local = v.getUint32(at + 42, true);
        v.setUint32(at + 24, 32, true);
        v.setUint32(local + 22, 32, true);
        break;
      }
      at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    expect(() => decodePackZip(b.buffer)).toThrow("large");
  });
  it("rejects missing required and referenced optional assets", () => {
    for (const path of [
      "video.mp4",
      "captions.vtt",
      "audio/d0.wav",
      "slides/s0.png",
      "lecture-audio.wav",
    ]) {
      const f = files();
      delete f[path];
      expect(() => decodePackZip(zip(f))).toThrow("missing");
    }
  });
  it("rejects malformed manifests, scripts and active SVG", () => {
    const f = files();
    f["manifest.json"] = strToU8("{}");
    expect(() => decodePackZip(zip(f))).toThrow("manifest");
    const g = files();
    g["script.js"] = strToU8("alert(1)");
    expect(() => decodePackZip(zip(g))).toThrow("unsupported");
    delete g["script.js"];
    g["bad.svg"] = strToU8('<svg><image href="https://attacker.test/a"/></svg>');
    expect(() => decodePackZip(zip(g))).toThrow("unsafe");
  });
  it("validates captions and media content signatures", async () => {
    vi.stubGlobal("Blob", NodeBlob);
    try {
      const data = decodePackZip(zip());
      await expect(validateCaptions(data)).resolves.toBe(data);
      data.assets[data.manifest.files.captions] = new Blob(["not VTT"]);
      await expect(validateCaptions(data)).rejects.toThrow("captions");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
describe("atomic local storage and resolver isolation", () => {
  it("persists metadata and assets, rejects duplicate IDs, deletes all stored data", async () => {
    const data = decodePackZip(zip());
    const id = await saveLocalPack(data);
    expect(id).toMatch(/^local-/);
    expect((await listLocalPacks())[0]?.manifest.lecture.id).toBe("manual-flowchart-demo");
    expect((await readLocalPack(id))?.originalManifest).toBe(data.originalManifest);
    await expect(saveLocalPack(data)).rejects.toMatchObject({ name: "ConstraintError" });
    expect(await listLocalPacks()).toHaveLength(1);
    await deleteLocalPack(id);
    expect(await listLocalPacks()).toHaveLength(0);
    expect(await readLocalPack(id)).toBeUndefined();
  });
  it("does not leave partial data after quota/transaction abort", async () => {
    const { IDBObjectStore } = await import("fake-indexeddb");
    const spy = vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    try {
      await expect(saveLocalPack(decodePackZip(zip()))).rejects.toMatchObject({
        name: "QuotaExceededError",
      });
    } finally {
      spy.mockRestore();
    }
    expect(await listLocalPacks()).toHaveLength(0);
  });
  it("creates URLs lazily and revokes them exactly once", () => {
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn(() => "blob:local-media"),
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const resolver = localAssetResolver({
      "video.mp4": new Blob(["v"]),
      "audio.wav": new Blob(["a"]),
    });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(resolver.resolve("audio.wav")).toBe("blob:local-media");
    resolver.resolve("audio.wav");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(resolver.resolve("../unsafe")).toBe("");
    resolver.dispose();
    resolver.dispose();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
