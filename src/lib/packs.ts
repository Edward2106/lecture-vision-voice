import type { Description, PackIndex, PackManifest, Slide } from "@/types/pack";

export type LoadResult<T> = { ok: true; data: T } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";

/** Fetch JSON, rejecting SPA-fallback HTML and non-JSON bodies. */
export async function fetchJson(url: string): Promise<LoadResult<unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "application/json" } });
  } catch {
    return { ok: false, error: `Could not reach ${url}.` };
  }
  if (!res.ok) return { ok: false, error: `${url} was not found (HTTP ${res.status}).` };
  const text = await res.text();
  const trimmed = text.trimStart();
  if (trimmed.startsWith("<")) {
    return { ok: false, error: `${url} is missing (the server returned a web page instead of data).` };
  }
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: `${url} is not valid JSON.` };
  }
}

export function parseIndex(raw: unknown): LoadResult<PackIndex> {
  if (!isObj(raw) || !Array.isArray(raw["packs"])) {
    return { ok: false, error: "The lecture index is malformed: expected a \"packs\" list." };
  }
  const packs = raw["packs"]
    .filter((p): p is Record<string, unknown> => isObj(p) && isStr(p["id"]) && /^[\w-]+$/.test(p["id"]))
    .map((p) => ({ id: p["id"] as string }));
  return { ok: true, data: { packs } };
}

function parseDescription(d: unknown): Description | null {
  if (!isObj(d)) return null;
  const { id, t, text, audio, duration_s, placement, priority, source, grounded_score, confidence_label } = d;
  if (!isStr(id) || !isNum(t) || !isStr(text) || !isNum(duration_s)) return null;
  if (!(audio === null || isStr(audio))) return null;
  if (placement !== "gap" && placement !== "pause") return null;
  if (priority !== 1 && priority !== 2) return null;
  if (source !== "ocr" && source !== "vlm" && source !== "human_edit") return null;
  if (!isNum(grounded_score) || grounded_score < 0 || grounded_score > 1) return null;
  if (confidence_label !== "high" && confidence_label !== "uncertain") return null;
  return { id, t, text, audio, duration_s, placement, priority, source, grounded_score, confidence_label };
}

function parseSlide(s: unknown): Slide | null {
  if (!isObj(s) || !isNum(s["t"]) || !isStr(s["thumb"]) || !isStr(s["ocr_text"])) return null;
  return { t: s["t"], thumb: s["thumb"], ocr_text: s["ocr_text"] };
}

export interface ParsedPack {
  manifest: PackManifest;
  /** Count of description/slide entries dropped because they were malformed. */
  skipped: number;
}

export function parseManifest(raw: unknown): LoadResult<ParsedPack> {
  if (!isObj(raw)) return { ok: false, error: "The manifest is not a JSON object." };
  const l = raw["lecture"];
  const f = raw["files"];
  if (!isObj(l) || !isStr(l["id"]) || !isStr(l["title"]) || !isStr(l["lang"]) || !isNum(l["duration_s"]) || !isStr(l["license"]) || typeof l["mock"] !== "boolean") {
    return { ok: false, error: "The manifest's lecture section is missing or malformed." };
  }
  if (!isObj(f) || !isStr(f["video"]) || !isStr(f["captions"])) {
    return { ok: false, error: "The manifest's files section is missing or malformed." };
  }
  const rawDesc = Array.isArray(raw["descriptions"]) ? raw["descriptions"] : [];
  const rawSlides = Array.isArray(raw["slides"]) ? raw["slides"] : [];
  const descriptions = rawDesc.map(parseDescription).filter((d): d is Description => d !== null);
  const slides = rawSlides.map(parseSlide).filter((s): s is Slide => s !== null);
  return {
    ok: true,
    data: {
      manifest: {
        lecture: { id: l["id"], title: l["title"], lang: l["lang"], duration_s: l["duration_s"], license: l["license"], mock: l["mock"] },
        files: { video: f["video"], captions: f["captions"] },
        descriptions,
        slides,
      },
      skipped: rawDesc.length - descriptions.length + (rawSlides.length - slides.length),
    },
  };
}

export const packUrl = (id: string, file: string) => `/packs/${id}/${file}`;

export async function loadIndex() {
  const r = await fetchJson("/packs/index.json");
  return r.ok ? parseIndex(r.data) : r;
}

export async function loadPack(id: string) {
  const r = await fetchJson(packUrl(id, "manifest.json"));
  return r.ok ? parseManifest(r.data) : r;
}

/** True only when a real media file (not an HTML fallback page) exists at url. */
export async function assetExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD" });
    if (!res.ok) return false;
    const type = res.headers.get("content-type") ?? "";
    return !type.includes("text/html");
  } catch {
    return false;
  }
}

export function formatTime(s: number): string {
  const total = Math.max(0, Math.round(s));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}
