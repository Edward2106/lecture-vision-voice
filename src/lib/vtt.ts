export interface Cue {
  id: string | null;
  start: number;
  end: number;
  text: string;
}

export type VttResult = { ok: true; cues: Cue[] } | { ok: false; error: string };

const TIME = /^(?:(\d+):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;

export function parseVttTime(s: string): number | null {
  const m = TIME.exec(s.trim());
  if (!m) return null;
  const [, h, mm, ss, ms] = m;
  return Number(h ?? 0) * 3600 + Number(mm) * 60 + Number(ss) + Number(ms) / 1000;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": "\u00a0",
  "&lrm;": "",
  "&rlm;": "",
  "&quot;": '"',
  "&apos;": "'",
  "&ndash;": "–",
  "&mdash;": "—",
  "&hellip;": "…",
  "&lsquo;": "‘",
  "&rsquo;": "’",
  "&ldquo;": "“",
  "&rdquo;": "”",
};

const VTT_TAG = /<(?:\/?[a-zA-Z][^>]*|\d+:(?:[0-5]\d:)?[0-5]\d\.\d{3})>/g;
const VTT_ENTITY = /&(?:(amp|lt|gt|nbsp|lrm|rlm|quot|apos|ndash|mdash|hellip|lsquo|rsquo|ldquo|rdquo)|#(\d+)|#x([0-9a-fA-F]+));/g;

function decodeCodePoint(cp: number, fallback: string): string {
  if (!Number.isInteger(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return fallback;
  return String.fromCodePoint(cp);
}

/**
 * Strips valid WebVTT cue markup (`<v Speaker>`, `<b>`, `</c>`, `<00:01.000>`) without deleting
 * math inequalities like `0 < x and x > 1`, and decodes named/numeric entities in one pass.
 */
export function cueText(raw: string): string {
  return raw
    .replace(VTT_TAG, "")
    .replace(VTT_ENTITY, (full, named?: string, dec?: string, hex?: string) => {
      if (named !== undefined) return ENTITIES[full] ?? full;
      if (dec !== undefined) return decodeCodePoint(Number.parseInt(dec, 10), full);
      if (hex !== undefined) return decodeCodePoint(Number.parseInt(hex, 16), full);
      return full;
    })
    .trim();
}

export function parseVtt(source: string): VttResult {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!/^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(text)) {
    return { ok: false, error: "The captions file is not a valid WebVTT file." };
  }
  const blocks = text.split(/\n(?:[ \t]*\n)+/).slice(1);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").filter((l, i) => i > 0 || l.trim() !== "");
    const first = lines[0];
    if (first === undefined) continue;
    if (/^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(first)) continue;
    const timingIndex = first.includes("-->") ? 0 : 1;
    const timing = lines[timingIndex];
    if (timing === undefined || !timing.includes("-->")) continue;
    const [startRaw = "", rest = ""] = timing.split("-->");
    const endRaw = rest.trim().split(/[ \t]+/)[0] ?? "";
    const start = parseVttTime(startRaw);
    const end = parseVttTime(endRaw);
    if (start === null || end === null || end < start) continue;
    const body = cueText(lines.slice(timingIndex + 1).join("\n"));
    if (body === "") continue;
    cues.push({ id: timingIndex === 1 ? first.trim() : null, start, end, text: body });
  }
  cues.sort((a, b) => a.start - b.start);
  return { ok: true, cues };
}

export function activeCueIndex(cues: readonly Cue[], t: number): number {
  for (let i = cues.length - 1; i >= 0; i--) {
    const c = cues[i];
    if (c && t >= c.start && t < c.end) return i;
  }
  return -1;
}
