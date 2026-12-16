import type {
  Description,
  PackFiles,
  PackIndex,
  PackManifest,
  PackSizes,
  Slide,
  TranscriptSegmentMeta,
} from "@/types/pack";

export type LoadResult<T> = { ok: true; data: T } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";

export function safeAssetPath(value: unknown): value is string {
  return typeof value === "string" && value.split("/").every(segment =>
    segment.trim() === segment && segment.length > 0 && segment !== "." && segment !== ".." &&
    !/[\\:%?#\x00-\x1f\x7f]/.test(segment)
  );
}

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
  return { id, t, text, audio: safeAssetPath(audio) ? audio : null, duration_s, placement, priority, source, grounded_score, confidence_label };
}

function parseSlide(s: unknown): Slide | null {
  if (!isObj(s) || !isNum(s["t"])) return null;
  return { t: s["t"], thumb: safeAssetPath(s["thumb"]) ? s["thumb"] : "", ocr_text: isStr(s["ocr_text"]) ? s["ocr_text"] : "" };
}

function safeWarn(message: string): void {
  try {
    console.warn(`[LectureSight pack] ${message}`);
  } catch {
    /* ignore environments without console */
  }
}

const SIZE_KEYS = ["video_bytes", "audio_bytes", "captions_bytes", "descriptions_audio_bytes"] as const;

function parseOptionalSizes(raw: unknown): PackSizes | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObj(raw)) {
    safeWarn("Ignored invalid 'sizes' field: expected an object.");
    return undefined;
  }
  const out: PackSizes = {};
  let hasAny = false;
  for (const key of SIZE_KEYS) {
    const val = raw[key];
    if (val === undefined || val === null) continue;
    if (isNum(val) && val > 0) {
      out[key] = val;
      hasAny = true;
    } else {
      safeWarn(`Ignored invalid 'sizes.${key}': expected a positive finite number.`);
    }
  }
  return hasAny ? out : undefined;
}

function parseOptionalTranscriptSegments(
  raw: unknown,
  slideIndexRemap: ReadonlyMap<number, number>,
): { segments: TranscriptSegmentMeta[] | undefined; skipped: number } {
  if (raw === undefined || raw === null) return { segments: undefined, skipped: 0 };
  if (!Array.isArray(raw)) {
    safeWarn("Ignored invalid 'transcript_segments': expected an array.");
    return { segments: undefined, skipped: 0 };
  }

  const out: TranscriptSegmentMeta[] = [];
  let skipped = 0;
  for (const item of raw) {
    if (!isObj(item)) {
      skipped += 1;
      continue;
    }
    const start = item["start"];
    const end = item["end"];
    if (!isNum(start) || start < 0 || !isNum(end) || end < start) {
      skipped += 1;
      continue;
    }

    let slideIndex: number | null = null;
    const rawSlideIdx = item["slide_index"];
    if (rawSlideIdx !== null && rawSlideIdx !== undefined) {
      if (
        typeof rawSlideIdx === "number" &&
        Number.isInteger(rawSlideIdx) &&
        slideIndexRemap.has(rawSlideIdx)
      ) {
        slideIndex = slideIndexRemap.get(rawSlideIdx) ?? null;
      } else {
        safeWarn("Ignored out-of-range 'transcript_segments[].slide_index': reset to null.");
      }
    }

    let highlightedTerms: string[] = [];
    const rawTerms = item["highlighted_terms"];
    if (Array.isArray(rawTerms)) {
      highlightedTerms = rawTerms
        .filter((t): t is string => isStr(t) && t.trim().length > 0)
        .map((t) => t.trim());
    } else if (rawTerms !== undefined) {
      safeWarn("Ignored invalid 'transcript_segments[].highlighted_terms': expected string array.");
    }

    out.push({
      start,
      end,
      slide_index: slideIndex,
      highlighted_terms: highlightedTerms,
    });
  }

  return { segments: out, skipped };
}

export interface ParsedPack {
  manifest: PackManifest;
  /** Count of description/slide/transcript_segment entries dropped because they were malformed. */
  skipped: number;
}

export function parseManifest(raw: unknown): LoadResult<ParsedPack> {
  if (!isObj(raw)) return { ok: false, error: "The manifest is not a JSON object." };
  const l = raw["lecture"];
  const f = raw["files"];
  if (!isObj(l) || !isStr(l["id"]) || !isStr(l["title"]) || !isStr(l["lang"]) || !isNum(l["duration_s"]) || !isStr(l["license"]) || typeof l["mock"] !== "boolean") {
    return { ok: false, error: "The manifest's lecture section is missing or malformed." };
  }
  if (!isObj(f) || !safeAssetPath(f["video"]) || !safeAssetPath(f["captions"]) || f["video"] === f["captions"]) {
    return { ok: false, error: "The manifest's files section is missing or malformed." };
  }

  const files: PackFiles = { video: f["video"], captions: f["captions"] };
  if (f["audio"] !== undefined && f["audio"] !== null) {
    if (safeAssetPath(f["audio"]) && f["audio"] !== files.video) {
      files.audio = f["audio"].trim();
    } else {
      safeWarn("Ignored invalid 'files.audio': expected a non-empty string.");
    }
  } else if (f["audio"] === null) {
    files.audio = null;
  }

  const sizes = parseOptionalSizes(raw["sizes"]);

  const rawDesc = Array.isArray(raw["descriptions"]) ? raw["descriptions"] : [];
  const rawSlides = Array.isArray(raw["slides"]) ? raw["slides"] : [];
  const descriptions = rawDesc.map(parseDescription).filter((d): d is Description => d !== null);

  const indexedSlides: Array<{ origIdx: number; slide: Slide }> = [];
  rawSlides.forEach((rawSlide, origIdx) => {
    const parsedSlide = parseSlide(rawSlide);
    if (parsedSlide !== null) {
      indexedSlides.push({ origIdx, slide: parsedSlide });
    }
  });
  indexedSlides.sort((a, b) => a.slide.t - b.slide.t);

  const slideIndexRemap = new Map<number, number>();
  indexedSlides.forEach((entry, sortedIdx) => {
    slideIndexRemap.set(entry.origIdx, sortedIdx);
  });
  const slides = indexedSlides.map((entry) => entry.slide);

  const { segments: transcriptSegments, skipped: skippedSegments } =
    parseOptionalTranscriptSegments(raw["transcript_segments"], slideIndexRemap);

  for (const d of descriptions) if (d.audio === files.video) d.audio = null;
  for (const slide of slides) if (slide.thumb === files.video) slide.thumb = "";
  return {
    ok: true,
    data: {
      manifest: {
        lecture: { id: l["id"], title: l["title"], lang: l["lang"], duration_s: l["duration_s"], license: l["license"], mock: l["mock"] },
        files,
        ...(sizes ? { sizes } : {}),
        descriptions,
        slides,
        ...(transcriptSegments !== undefined ? { transcript_segments: transcriptSegments } : {}),
      },
      skipped:
        rawDesc.length - descriptions.length + (rawSlides.length - slides.length) + skippedSegments,
    },
  };
}

export const packUrl = (id: string, file: string) => `/packs/${id}/${file}`;

export async function loadIndex() {
  const r = await fetchJson("/packs/index.json");
  return r.ok ? parseIndex(r.data) : r;
}

export async function loadPack(id: string) {
  if (id.startsWith("local-")) {
    const { isLocalPack, readLocalPack } = await import("./local-packs");
    if (!isLocalPack(id)) return { ok: false as const, error: "Invalid local lecture identifier." };
    try { const pack = await readLocalPack(id); return pack ? { ok: true as const, data: { manifest: pack.manifest, skipped: 0 } } : { ok: false as const, error: "Local lecture not found in this browser." }; }
    catch { return { ok: false as const, error: "Browser storage is unavailable." }; }
  }
  if (!/^[\w-]+$/.test(id)) return { ok: false as const, error: "Invalid pack identifier." };
  const r = await fetchJson(packUrl(id, "manifest.json"));
  return r.ok ? parseManifest(r.data) : r;
}

/** True only when a real media file (not an HTML fallback page) exists at url. */
export async function assetExists(url: string): Promise<boolean> {
  try {
    // Blob URLs support GET, not HEAD. This stays entirely inside the browser.
    const res = await fetch(url, { method: url.startsWith("blob:") ? "GET" : "HEAD" });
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
