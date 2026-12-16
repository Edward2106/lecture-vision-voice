import type { DescriptionLevel, DescriptionMode } from "@/lib/scheduler";
import { DESCRIPTION_MODES } from "@/lib/scheduler";
import type { Description, PackManifest } from "@/types/pack";

function read(key: string): unknown {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    if (typeof window === "undefined") return false;
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export interface DescriptionSettings {
  mode: DescriptionMode;
  level: DescriptionLevel;
}

export const DEFAULT_SETTINGS: DescriptionSettings = { mode: "off", level: "all" };
const SETTINGS_KEY = "lecturesight-description-settings";

export function validateSettings(raw: unknown): DescriptionSettings {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return DEFAULT_SETTINGS;
  const r = raw as Record<string, unknown>;
  const mode = DESCRIPTION_MODES.find((m) => m === r["mode"]) ?? DEFAULT_SETTINGS.mode;
  const level: DescriptionLevel =
    r["level"] === "essential" || r["level"] === "all" ? r["level"] : DEFAULT_SETTINGS.level;
  return { mode, level };
}

export const loadSettings = () => validateSettings(read(SETTINGS_KEY));
export const saveSettings = (s: DescriptionSettings) => write(SETTINGS_KEY, s);

export const MAX_EDIT_LENGTH = 2000;
const editsKey = (packId: string) => `lecturesight-edits:${packId}`;

export function validateEdits(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim() !== "" && v.length <= MAX_EDIT_LENGTH) out[k] = v;
  }
  return out;
}

export const loadEdits = (packId: string) => validateEdits(read(editsKey(packId)));
export const saveEdits = (packId: string, edits: Record<string, string>) => write(editsKey(packId), edits);

export interface EffectiveDescription extends Description {
  edited: boolean;
  original_text: string;
}

/** Applies local edits without mutating the manifest. Edited items lose their (now stale) audio. */
export function effectiveDescriptions(
  descriptions: readonly Description[],
  edits: Record<string, string>,
): EffectiveDescription[] {
  return descriptions.map((d) => {
    const text = edits[d.id];
    if (text === undefined || text === d.text) return { ...d, edited: false, original_text: d.text };
    return { ...d, text, source: "human_edit", audio: null, edited: true, original_text: d.text };
  });
}

export function buildExport(manifest: PackManifest, effective: readonly EffectiveDescription[]) {
  return {
    format: "lecturesight-descriptions-export",
    version: 1,
    exported_at: new Date().toISOString(),
    note: manifest.lecture.mock ? "MOCK DATA: not real pipeline output" : undefined,
    lecture: { ...manifest.lecture },
    files: { ...manifest.files },
    descriptions: effective.map(({ edited, original_text, ...d }) => ({
      ...d,
      edited_locally: edited,
      ...(edited ? { original_text, audio_invalidated: true } : {}),
    })),
  };
}
