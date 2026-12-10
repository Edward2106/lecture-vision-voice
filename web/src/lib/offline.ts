import { parseManifest, packUrl, safeAssetPath } from "./packs";
import { parseVtt } from "./vtt";
import type { PackManifest } from "@/types/pack";

type Kind = "manifest" | "captions" | "image" | "audio";
export const packCache = (id: string) => "lecturesight-pack-v1-" + id;
export function coreAssets(id: string, manifest: PackManifest) {
  const paths = new Map<string, Kind>();
  function add(file: string | null | undefined, kind: Kind) {
    if (safeAssetPath(file) && file !== manifest.files.video) paths.set(packUrl(id, file), kind);
  }
  add("manifest.json", "manifest");
  add(manifest.files.captions, "captions");
  manifest.slides.forEach((s) => add(s.thumb, "image"));
  manifest.descriptions.forEach((d) => add(d.audio, "audio"));
  add(manifest.files.audio, "audio");
  return paths;
}

export async function validAsset(response: Response, kind: Kind, manifest: PackManifest) {
  if (
    response.status !== 200 ||
    response.type === "opaque" ||
    response.redirected ||
    response.headers.has("content-range")
  )
    return false;
  const type = response.headers.get("content-type")?.split(";")[0]?.toLowerCase() ?? "";
  if (kind === "manifest") {
    if (!type.includes("json")) return false;
    const parsed = parseManifest(await response.json());
    return (
      parsed.ok &&
      parsed.data.skipped === 0 &&
      JSON.stringify(parsed.data.manifest) === JSON.stringify(manifest)
    );
  }
  if (kind === "captions")
    return ["text/vtt", "text/plain"].includes(type) && parseVtt(await response.text()).ok;
  if (!type.startsWith(kind + "/")) return false;
  const reader = response.body?.getReader();
  if (!reader) return false;
  const prefix = new Uint8Array(512);
  let length = 0;
  try {
    while (length < prefix.length) {
      const { done, value } = await reader.read();
      if (done) break;
      const bytes = value.subarray(0, prefix.length - length);
      prefix.set(bytes, length);
      length += bytes.length;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  const head = prefix.subarray(0, length);
  const signature = String.fromCharCode(...head);
  if (kind === "image") {
    if (type === "image/svg+xml") return /^\s*(?:<\?xml[^>]+>\s*)?<svg[\s>]/i.test(signature);
    return (
      signature.startsWith("\x89PNG") ||
      signature.startsWith("\xff\xd8\xff") ||
      signature.startsWith("GIF8") ||
      signature.slice(8, 12) === "WEBP" ||
      signature.slice(4, 12) === "ftypavif"
    );
  }
  return (
    signature.startsWith("ID3") ||
    (head[0] === 255 && ((head[1] ?? 0) & 224) === 224) ||
    signature.startsWith("OggS") ||
    signature.startsWith("fLaC") ||
    signature.slice(4, 8) === "ftyp" ||
    signature.startsWith("\x1a\x45\xdf\xa3") ||
    (signature.startsWith("RIFF") && signature.slice(8, 12) === "WAVE")
  );
}

async function decodable(response: Response, kind: Kind) {
  if (kind !== "image" && kind !== "audio") return true;
  const url = URL.createObjectURL(await response.blob());
  try {
    if (kind === "image") {
      const image = new Image();
      image.src = url;
      await image.decode();
      return true;
    }
    return await new Promise<boolean>(resolve => {
      const media = new Audio();
      const finish = (ok: boolean) => {
        clearTimeout(timer);
        media.onloadedmetadata = media.onerror = null;
        media.removeAttribute("src");
        media.load();
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 15000);
      media.onloadedmetadata = () => finish(Number.isFinite(media.duration) && media.duration > 0);
      media.onerror = () => finish(false);
      media.preload = "metadata";
      media.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}

export type SaveStatus = {
  key:
    | "notSaved"
    | "saving"
    | "availableText"
    | "availableAudioText"
    | "partial"
    | "failedQuota"
    | "failedNetwork"
    | "unavailable";
  done: number;
  total: number;
};
export async function saveCore(
  id: string,
  manifest: PackManifest,
  progress: (s: SaveStatus) => void,
) {
  const assets = coreAssets(id, manifest);
  let done = 0;
  const report = (key: SaveStatus["key"]) => progress({ key, done, total: assets.size });
  try {
    const cache = await caches.open(packCache(id));
    report("saving");
    for (const [path, kind] of assets) {
      try {
        const existing = await cache.match(path);
        if (!existing || !(await validAsset(existing, kind, manifest))) {
          if (existing) await cache.delete(path);
          const res = await fetch(path, {
            headers: { "x-lecturesight-save": "1" },
            redirect: "error",
          });
          if (!(await validAsset(res.clone(), kind, manifest)) || !(await decodable(res.clone(), kind))) continue;
          await cache.put(path, res);
        }
        if (await cache.match(path)) done++;
        report("saving");
      } catch (error) {
        if (error instanceof DOMException && error.name === "QuotaExceededError") throw error;
      }
    }
    report(
      done === 0
        ? "failedNetwork"
        : done !== assets.size
          ? "partial"
          : manifest.files.audio
            ? "availableAudioText"
            : "availableText",
    );
  } catch (error) {
    report(
      error instanceof DOMException && error.name === "QuotaExceededError"
        ? "failedQuota"
        : "failedNetwork",
    );
  }
}
