import { DESCRIPTION_MODES, type DescriptionLevel, type DescriptionMode } from "@/lib/scheduler";

export const SETTINGS_SCHEMA_VERSION = 1 as const;
export const SETTINGS_STORAGE_KEY = "lecturesight-settings-v1";

// Legacy Phase 1 & Phase 2 keys (migrated idempotently on first v1 load).
export const LEGACY_KEYS = {
  description: "lecturesight-description-settings",
  theme: "lecturesight-theme",
  font: "lecturesight-font",
  transcriptLarge: "lecturesight-transcript-large",
} as const;

export const CAPTION_SIZES = ["small", "medium", "large", "xlarge"] as const;
export type CaptionSize = (typeof CAPTION_SIZES)[number];

export const FONT_CHOICES = ["atkinson", "lexend", "system"] as const;
export type FontChoice = (typeof FONT_CHOICES)[number];

export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export const LANGUAGES = ["en", "vi"] as const;
export type Language = (typeof LANGUAGES)[number];

export const MIN_SPEECH_RATE = 0.5;
export const MAX_SPEECH_RATE = 2.0;
export const DEFAULT_SPEECH_RATE = 1.0;

export interface GlobalSettings {
  descriptionMode: DescriptionMode;
  detailLevel: DescriptionLevel;
  speechRate: number;
  captionSize: CaptionSize;
  font: FontChoice;
  theme: ThemeChoice;
  reduceMotion: boolean;
  lowBandwidth: boolean;
  language: Language;
}

export interface StoredGlobalSettings extends GlobalSettings {
  version: typeof SETTINGS_SCHEMA_VERSION;
}

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  descriptionMode: "off",
  detailLevel: "all",
  speechRate: DEFAULT_SPEECH_RATE,
  captionSize: "medium",
  font: "atkinson",
  theme: "system",
  reduceMotion: false,
  lowBandwidth: false,
  language: "en",
};

const FONT_CSS_MAP: Record<FontChoice, string> = {
  atkinson: "var(--font-sans)",
  lexend: "var(--font-lexend)",
  system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
};

const CAPTION_FONT_SIZE_MAP: Record<CaptionSize, string> = {
  small: "0.9rem",
  medium: "1rem",
  large: "1.375rem",
  xlarge: "1.625rem",
};

const CAPTION_LINE_HEIGHT_MAP: Record<CaptionSize, string> = {
  small: "1.5",
  medium: "1.65",
  large: "1.95",
  xlarge: "2.05",
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function includesValue<T extends string>(list: readonly T[], val: unknown): val is T {
  return typeof val === "string" && (list as readonly string[]).includes(val);
}

export function validateSpeechRate(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_GLOBAL_SETTINGS.speechRate;
  if (raw < MIN_SPEECH_RATE || raw > MAX_SPEECH_RATE) return DEFAULT_GLOBAL_SETTINGS.speechRate;
  return Math.round(raw * 100) / 100;
}

/**
 * Validates an untrusted settings object field-by-field.
 * Every invalid or missing property falls back to `DEFAULT_GLOBAL_SETTINGS`.
 */
export function validateGlobalSettings(raw: unknown): GlobalSettings {
  if (!isRecord(raw)) return { ...DEFAULT_GLOBAL_SETTINGS };

  const descriptionMode = includesValue(DESCRIPTION_MODES, raw["descriptionMode"])
    ? raw["descriptionMode"]
    : DEFAULT_GLOBAL_SETTINGS.descriptionMode;

  const detailLevel: DescriptionLevel =
    raw["detailLevel"] === "essential" || raw["detailLevel"] === "all"
      ? raw["detailLevel"]
      : DEFAULT_GLOBAL_SETTINGS.detailLevel;

  const speechRate = validateSpeechRate(raw["speechRate"]);

  const captionSize = includesValue(CAPTION_SIZES, raw["captionSize"])
    ? raw["captionSize"]
    : DEFAULT_GLOBAL_SETTINGS.captionSize;

  const font = includesValue(FONT_CHOICES, raw["font"])
    ? raw["font"]
    : DEFAULT_GLOBAL_SETTINGS.font;

  const theme = includesValue(THEME_CHOICES, raw["theme"])
    ? raw["theme"]
    : DEFAULT_GLOBAL_SETTINGS.theme;

  const reduceMotion =
    typeof raw["reduceMotion"] === "boolean" ? raw["reduceMotion"] : DEFAULT_GLOBAL_SETTINGS.reduceMotion;

  const lowBandwidth =
    typeof raw["lowBandwidth"] === "boolean" ? raw["lowBandwidth"] : DEFAULT_GLOBAL_SETTINGS.lowBandwidth;

  const language = includesValue(LANGUAGES, raw["language"])
    ? raw["language"]
    : DEFAULT_GLOBAL_SETTINGS.language;

  return {
    descriptionMode,
    detailLevel,
    speechRate,
    captionSize,
    font,
    theme,
    reduceMotion,
    lowBandwidth,
    language,
  };
}

function safeReadRaw(key: string): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteRaw(key: string, value: string): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * Reads Phase 1/2 storage keys and produces a validated `GlobalSettings` snapshot.
 */
export function readLegacySettings(): { foundAny: boolean; settings: GlobalSettings } {
  const partial: Record<string, unknown> = {};
  let foundAny = false;

  const rawDesc = parseJson(safeReadRaw(LEGACY_KEYS.description));
  if (isRecord(rawDesc)) {
    foundAny = true;
    if (rawDesc["mode"] !== undefined) partial["descriptionMode"] = rawDesc["mode"];
    if (rawDesc["level"] !== undefined) partial["detailLevel"] = rawDesc["level"];
  }

  const rawTheme = safeReadRaw(LEGACY_KEYS.theme);
  if (rawTheme !== null) {
    foundAny = true;
    partial["theme"] = rawTheme;
  }

  const rawFont = safeReadRaw(LEGACY_KEYS.font);
  if (rawFont !== null) {
    foundAny = true;
    partial["font"] = rawFont;
  }

  const rawLarge = safeReadRaw(LEGACY_KEYS.transcriptLarge);
  if (rawLarge !== null) {
    foundAny = true;
    if (rawLarge === "1") partial["captionSize"] = "large";
  }

  return { foundAny, settings: validateGlobalSettings(partial) };
}

/**
 * Loads `GlobalSettings` from `lecturesight-settings-v1`.
 * If v1 is absent, idempotently migrates any Phase 1/2 legacy keys and persists v1.
 * Safe under SSR (`typeof window === "undefined"`) and when `localStorage` is blocked or corrupted.
 */
export function loadGlobalSettings(): GlobalSettings {
  if (typeof window === "undefined") return { ...DEFAULT_GLOBAL_SETTINGS };

  const v1Raw = safeReadRaw(SETTINGS_STORAGE_KEY);
  if (v1Raw !== null) {
    const parsed = parseJson(v1Raw);
    if (isRecord(parsed) && (parsed["version"] === undefined || parsed["version"] === SETTINGS_SCHEMA_VERSION)) {
      return validateGlobalSettings(parsed);
    }
    return { ...DEFAULT_GLOBAL_SETTINGS };
  }

  const legacy = readLegacySettings();
  if (legacy.foundAny) {
    saveGlobalSettings(legacy.settings);
  }
  return legacy.settings;
}

export function saveGlobalSettings(settings: GlobalSettings): boolean {
  const clean = validateGlobalSettings(settings);
  const payload: StoredGlobalSettings = {
    version: SETTINGS_SCHEMA_VERSION,
    ...clean,
  };
  return safeWriteRaw(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
}

export function resolveEffectiveDark(theme: ThemeChoice): boolean {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveEffectiveReducedMotion(forceReduceMotion: boolean): boolean {
  if (forceReduceMotion) return true;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Applies `GlobalSettings` to `document.documentElement` (`<html>`) in browser environments.
 */
export function applySettingsToDom(settings: GlobalSettings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isDark = resolveEffectiveDark(settings.theme);
  const isReducedMotion = resolveEffectiveReducedMotion(settings.reduceMotion);

  root.classList.toggle("dark", isDark);
  root.dataset["theme"] = isDark ? "dark" : "light";
  root.dataset["themePreference"] = settings.theme;

  root.dataset["font"] = settings.font;
  root.classList.toggle("font-lexend", settings.font === "lexend");
  root.style.setProperty("--app-font-family", FONT_CSS_MAP[settings.font]);

  root.dataset["captionSize"] = settings.captionSize;
  root.style.setProperty("--caption-font-size", CAPTION_FONT_SIZE_MAP[settings.captionSize]);
  root.style.setProperty("--caption-line-height", CAPTION_LINE_HEIGHT_MAP[settings.captionSize]);

  root.dataset["reduceMotion"] = isReducedMotion ? "true" : "false";
  root.dataset["lowBandwidth"] = settings.lowBandwidth ? "true" : "false";
  root.lang = settings.language;
}

/**
 * Pre-paint inline script injected in `<head>` (`src/routes/__root.tsx`) so theme, font,
 * caption size, reduced motion, and `<html lang>` apply before first paint without flash.
 */
export const settingsBootScript = `(function(){try{
var r=document.documentElement,raw=localStorage.getItem("${SETTINGS_STORAGE_KEY}"),s=raw?JSON.parse(raw):null;
var theme=(s&&(s.theme==="light"||s.theme==="dark"||s.theme==="system"))?s.theme:(localStorage.getItem("${LEGACY_KEYS.theme}")||"system");
var font=(s&&(s.font==="atkinson"||s.font==="lexend"||s.font==="system"))?s.font:(localStorage.getItem("${LEGACY_KEYS.font}")==="lexend"?"lexend":"atkinson");
var cap=(s&&(s.captionSize==="small"||s.captionSize==="medium"||s.captionSize==="large"||s.captionSize==="xlarge"))?s.captionSize:(localStorage.getItem("${LEGACY_KEYS.transcriptLarge}")==="1"?"large":"medium");
var lang=(s&&(s.language==="vi"||s.language==="en"))?s.language:"en";
var rm=Boolean(s&&s.reduceMotion===true)||matchMedia("(prefers-reduced-motion: reduce)").matches;
var dark=theme==="dark"||(theme!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);
r.classList.toggle("dark",dark);r.dataset.theme=dark?"dark":"light";r.dataset.themePreference=theme;
r.dataset.font=font;r.classList.toggle("font-lexend",font==="lexend");
var fm={atkinson:"var(--font-sans)",lexend:"var(--font-lexend)",system:'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'};
r.style.setProperty("--app-font-family",fm[font]||fm.atkinson);
var cm={small:"0.9rem",medium:"1rem",large:"1.375rem",xlarge:"1.625rem"};
var lm={small:"1.5",medium:"1.65",large:"1.95",xlarge:"2.05"};
r.dataset.captionSize=cap;r.style.setProperty("--caption-font-size",cm[cap]||cm.medium);r.style.setProperty("--caption-line-height",lm[cap]||lm.medium);
r.dataset.reduceMotion=rm?"true":"false";r.lang=lang;
}catch(e){}})();`;
