import { Inflate } from "fflate";
import { parseManifest, safeAssetPath } from "./packs";
import { parseVtt } from "./vtt";
import type { PackManifest } from "@/types/pack";

export const IMPORT_LIMITS = {
  archive: 250 * 1024 ** 2,
  total: 512 * 1024 ** 2,
  file: 256 * 1024 ** 2,
  entries: 2048,
  ratio: 200,
  text: 2 * 1024 ** 2,
};
export class ImportError extends Error {
  constructor(public code: string) {
    super(code);
  }
}
const fail = (code = "invalid"): never => {
  throw new ImportError(code);
};
const types: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  vtt: "text/vtt",
  json: "application/json",
  txt: "text/plain",
  md: "text/plain",
  csv: "text/plain",
  yaml: "text/plain",
  yml: "text/plain",
  log: "text/plain",
};
const decoder = new TextDecoder("utf-8", { fatal: true });
export interface ImportedData {
  manifest: PackManifest;
  originalManifest: string;
  assets: Record<string, Blob>;
  bytes: number;
}
const crcTable = Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Uint8Array) {
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Parse the central directory before allocating output; inflate bounded chunks in a Worker. */
export function decodePackZip(
  buffer: ArrayBuffer,
  progress: (n: number) => void = () => {},
): ImportedData {
  const bytes = new Uint8Array(buffer),
    view = new DataView(buffer);
  if (bytes.length > IMPORT_LIMITS.archive) fail("large");
  if (bytes.length < 22) fail();
  if (view.getUint32(0, true) !== 0x04034b50) fail();
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50)
    end--;
  if (
    end < 0 ||
    end < bytes.length - 65557 ||
    end + 22 + view.getUint16(end + 20, true) !== bytes.length
  )
    fail();
  const count = view.getUint16(end + 10, true),
    centralSize = view.getUint32(end + 12, true),
    central = view.getUint32(end + 16, true);
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    count !== view.getUint16(end + 8, true) ||
    count === 65535 ||
    !count ||
    count > IMPORT_LIMITS.entries ||
    central + centralSize !== end
  )
    fail();
  const entries: Array<{
    name: string;
    start: number;
    compressed: number;
    size: number;
    method: number;
    crc: number;
  }> = [];
  const names = new Set<string>();
  const files = new Set<string>();
  const ranges: Array<[number, number]> = [];
  let offset = central,
    declared = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) fail();
    const flags = view.getUint16(offset + 8, true),
      method = view.getUint16(offset + 10, true),
      compressed = view.getUint32(offset + 20, true),
      size = view.getUint32(offset + 24, true),
      length = view.getUint16(offset + 28, true),
      local = view.getUint32(offset + 42, true);
    const next =
      offset + 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    if (
      next > end ||
      flags & ~0x808 ||
      ![0, 8].includes(method) ||
      view.getUint16(offset + 34, true) ||
      size === 0xffffffff ||
      compressed === 0xffffffff ||
      ((view.getUint32(offset + 38, true) >>> 16) & 0xf000) === 0xa000
    )
      fail();
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + length));
    const path = name.endsWith("/") ? name.slice(0, -1) : name;
    if (
      !safeAssetPath(path) ||
      !/^[\x20-\x7e]+$/.test(path) ||
      path.length > 240 ||
      names.has(path.toLowerCase())
    )
      fail("unsafe");
    names.add(path.toLowerCase());
    if (!name.endsWith("/")) files.add(path.toLowerCase());
    if (
      local + 30 > central ||
      view.getUint32(local, true) !== 0x04034b50 ||
      view.getUint16(local + 8, true) !== method ||
      view.getUint16(local + 6, true) !== flags
    )
      fail();
    const localNameLength = view.getUint16(local + 26, true),
      start = local + 30 + localNameLength + view.getUint16(local + 28, true);
    if (
      start + compressed > central ||
      decoder.decode(bytes.subarray(local + 30, local + 30 + localNameLength)) !== name
    )
      fail();
    if (
      !(flags & 8) &&
      (view.getUint32(local + 18, true) !== compressed || view.getUint32(local + 22, true) !== size)
    )
      fail();
    ranges.push([local, start + compressed]);
    declared += size;
    if (
      size > IMPORT_LIMITS.file ||
      declared > IMPORT_LIMITS.total ||
      size > Math.max(1024 ** 2, compressed * IMPORT_LIMITS.ratio)
    )
      fail("large");
    if (name.endsWith("/")) {
      if (size) fail();
    } else {
      const ext = name.split(".").pop()!.toLowerCase();
      if (!types[ext]) fail("unsupported");
      if (
        (types[ext]!.startsWith("text/") || ext === "json" || ext === "svg") &&
        size > IMPORT_LIMITS.text
      )
        fail("large");
      entries.push({
        name,
        start,
        compressed,
        size,
        method,
        crc: view.getUint32(offset + 16, true),
      });
    }
    offset = next;
  }
  if (offset !== end) fail();
  for (const path of names) {
    const parts = path.split("/");
    parts.pop();
    while (parts.length) {
      if (files.has(parts.join("/"))) fail("unsafe");
      parts.pop();
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) if (ranges[i]![0] < ranges[i - 1]![1]) fail();
  const manifests = entries.filter((e) => /(^|\/)manifest\.json$/.test(e.name));
  if (manifests.length !== 1) fail("manifest");
  const root = manifests[0]!.name.slice(0, -13);
  if (root && root.slice(0, -1).includes("/")) fail("manifest");
  if (entries.some((e) => !e.name.startsWith(root))) fail("manifest");
  const assets: Record<string, Blob> = Object.create(null);
  let total = 0;
  let originalManifest = "";
  for (const [i, e] of entries.entries()) {
    const output = new Uint8Array(e.size);
    let written = 0;
    const accept = (chunk: Uint8Array) => {
      if (written + chunk.length > e.size || total + chunk.length > IMPORT_LIMITS.total)
        fail("large");
      output.set(chunk, written);
      written += chunk.length;
      total += chunk.length;
    };
    if (e.method === 0) accept(bytes.subarray(e.start, e.start + e.compressed));
    else {
      const stream = new Inflate(accept);
      for (let j = 0; j < e.compressed; j += 8192)
        stream.push(
          bytes.subarray(e.start + j, e.start + Math.min(e.compressed, j + 8192)),
          j + 8192 >= e.compressed,
        );
    }
    if (written !== e.size || crc32(output) !== e.crc) fail();
    const name = e.name.slice(root.length),
      ext = name.split(".").pop()!.toLowerCase();
    if (ext === "svg") {
      const svg = decoder.decode(output);
      if (
        !/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg) ||
        /<!|<\s*(?:script|foreignObject|style|image|feImage|use|a|animate|animateMotion|animateTransform|set)\b|\bon\w+\s*=|\bstyle\s*=|href\s*=|url\s*\(/i.test(
          svg,
        )
      )
        fail("unsafe");
    }
    if (name === "manifest.json") originalManifest = decoder.decode(output);
    assets[name] = new Blob([output], { type: types[ext]! });
    progress(Math.round(((i + 1) / entries.length) * 90));
  }
  let raw: any;
  try {
    raw = JSON.parse(originalManifest);
  } catch {
    fail("manifest");
  }
  const parsed = parseManifest(raw);
  if (!parsed.ok) throw new ImportError("manifest");
  if (
    parsed.data.skipped ||
    !Array.isArray(raw.descriptions) ||
    !Array.isArray(raw.slides) ||
    !/^[\w-]+$/.test(raw.lecture.id) ||
    raw.lecture.duration_s <= 0 ||
    !raw.lecture.title.trim() ||
    !raw.lecture.license.trim()
  )
    fail("manifest");
  const refs = [
    raw.files.video,
    raw.files.captions,
    raw.files.audio,
    ...raw.slides.map((s: any) => s.thumb),
    ...raw.descriptions.map((d: any) => d.audio),
  ].filter((p: unknown) => p !== null && p !== undefined);
  for (const path of refs) if (!safeAssetPath(path) || !assets[path]?.size) fail("missing");
  if (
    !/\.(mp4|webm)$/i.test(raw.files.video) ||
    !/\.vtt$/i.test(raw.files.captions) ||
    (raw.files.audio && !/\.(wav|mp3|ogg|m4a)$/i.test(raw.files.audio))
  )
    fail("manifest");
  for (const s of raw.slides)
    if (!/\.(png|jpg|jpeg|webp|svg)$/i.test(s.thumb) || s.t < 0 || s.t > raw.lecture.duration_s)
      fail("manifest");
  const ids = new Set<string>();
  for (const d of raw.descriptions) {
    if (
      ids.has(d.id) ||
      d.t < 0 ||
      d.t > raw.lecture.duration_s ||
      d.duration_s <= 0 ||
      (d.audio && !/\.(wav|mp3|ogg|m4a)$/i.test(d.audio))
    )
      fail("manifest");
    ids.add(d.id);
  }
  // VTT syntax is checked here; its text is rendered as text by the existing player.
  return { manifest: parsed.data.manifest, originalManifest, assets, bytes: total };
}

export async function validateCaptions(data: ImportedData) {
  const captions = parseVtt(await data.assets[data.manifest.files.captions]!.text());
  if (!captions.ok || !captions.cues.length) fail("captions");
  const media = [
    data.manifest.files.video,
    data.manifest.files.audio,
    ...data.manifest.descriptions.map((d) => d.audio),
    ...data.manifest.slides.map((s) => s.thumb),
  ].filter((s): s is string => !!s);
  for (const path of media) {
    const head = new Uint8Array(await data.assets[path]!.slice(0, 16).arrayBuffer());
    const ascii = String.fromCharCode(...head);
    const ext = path.split(".").pop()!.toLowerCase();
    const good =
      ext === "svg" || ext === "mp4" || ext === "m4a"
        ? ext === "svg" || ascii.slice(4, 8) === "ftyp"
        : ext === "webm"
          ? head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
          : ext === "wav"
            ? ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WAVE"
            : ext === "ogg"
              ? ascii.startsWith("OggS")
              : ext === "mp3"
                ? ascii.startsWith("ID3") || (head[0] === 255 && (head[1]! & 0xe0) === 0xe0)
                : ext === "png"
                  ? head[0] === 137 && ascii.slice(1, 4) === "PNG"
                  : ext === "webp"
                    ? ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP"
                    : head[0] === 255 && head[1] === 216 && head[2] === 255;
    if (!good) fail("missing");
  }
  return data;
}
