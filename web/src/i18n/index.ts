import { useCallback } from "react";
import { useSettings } from "@/context/SettingsContext";
import type { Language } from "@/lib/settings";
import en from "./en.json";
import vi from "./vi.json";

export type TranslationKey = keyof typeof en;
export type TranslationDictionary = Record<TranslationKey, string>;
export type TranslationParams = Record<string, string | number>;

export const DICTIONARIES: Record<Language, TranslationDictionary> = {
  en,
  vi: vi as TranslationDictionary,
};

const PLURAL_BLOCK = /\{(\w+),\s*plural,\s*((?:[a-z]+\s*\{[^{}]*\}\s*)+)\}/g;
const PLURAL_BRANCH = /([a-z]+)\s*\{([^{}]*)\}/g;
const TOKEN = /\{(\w+)\}/g;

/**
 * Formats a translation key in `lang` with `{param}` interpolation and
 * `{count, plural, one {# item} other {# items}}` pluralization via `Intl.PluralRules`.
 */
export function formatMessage(
  lang: Language,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const dict = DICTIONARIES[lang] ?? DICTIONARIES.en;
  const template = dict[key] ?? DICTIONARIES.en[key] ?? key;
  if (!params) return template;

  const pluralRules = new Intl.PluralRules(lang);
  const numberFormat = new Intl.NumberFormat(lang);

  const afterPlurals = template.replace(PLURAL_BLOCK, (_match, varName: string, branchesRaw: string) => {
    const rawVal = params[varName];
    const num = typeof rawVal === "number" ? rawVal : Number(rawVal ?? 0);
    const safeNum = Number.isFinite(num) ? num : 0;
    const category = pluralRules.select(safeNum);

    const branches: Record<string, string> = {};
    let m: RegExpExecArray | null;
    const branchRegex = new RegExp(PLURAL_BRANCH.source, "g");
    while ((m = branchRegex.exec(branchesRaw)) !== null) {
      if (m[1] !== undefined && m[2] !== undefined) {
        branches[m[1]] = m[2];
      }
    }
    const chosen = branches[category] ?? branches["other"] ?? "";
    return chosen.replace(/#/g, numberFormat.format(safeNum));
  });

  return afterPlurals.replace(TOKEN, (full, varName: string) => {
    const val = params[varName];
    return val === undefined ? full : String(val);
  });
}

export function useI18n() {
  const { settings, updateSettings } = useSettings();
  const lang = settings.language;

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => formatMessage(lang, key, params),
    [lang],
  );

  const setLanguage = useCallback(
    (next: Language) => {
      updateSettings({ language: next });
    },
    [updateSettings],
  );

  return { lang, t, setLanguage };
}
