import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_GLOBAL_SETTINGS,
  applySettingsToDom,
  loadGlobalSettings,
  saveGlobalSettings,
  validateGlobalSettings,
  type GlobalSettings,
} from "@/lib/settings";

export interface SettingsContextValue {
  settings: GlobalSettings;
  hydrated: boolean;
  updateSettings: (patch: Partial<GlobalSettings>) => boolean;
  resetSettings: () => boolean;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  // Always initialize to DEFAULT_GLOBAL_SETTINGS so SSR and initial client hydration match identically.
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const latestRef = useRef<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  latestRef.current = settings;

  // Hydrate persisted (or migrated) settings on client mount and subscribe to OS media-query changes.
  useEffect(() => {
    const loaded = loadGlobalSettings();
    latestRef.current = loaded;
    setSettings(loaded);
    applySettingsToDom(loaded);
    setHydrated(true);

    const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reapply = () => applySettingsToDom(latestRef.current);

    darkMq.addEventListener("change", reapply);
    motionMq.addEventListener("change", reapply);
    return () => {
      darkMq.removeEventListener("change", reapply);
      motionMq.removeEventListener("change", reapply);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<GlobalSettings>): boolean => {
    const next = validateGlobalSettings({ ...latestRef.current, ...patch });
    latestRef.current = next;
    setSettings(next);
    applySettingsToDom(next);
    return saveGlobalSettings(next);
  }, []);

  const resetSettings = useCallback((): boolean => {
    const next = { ...DEFAULT_GLOBAL_SETTINGS };
    latestRef.current = next;
    setSettings(next);
    applySettingsToDom(next);
    return saveGlobalSettings(next);
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({ settings, hydrated, updateSettings, resetSettings }),
    [settings, hydrated, updateSettings, resetSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

/**
 * Returns global settings from `SettingsProvider`, or a standalone local fallback when a
 * component is rendered in isolation inside unit tests without wrapping in `SettingsProvider`.
 */
export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  const [fallback, setFallback] = useState<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const fallbackRef = useRef<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  fallbackRef.current = fallback;

  useEffect(() => {
    if (ctx !== null) return;
    const loaded = loadGlobalSettings();
    fallbackRef.current = loaded;
    setFallback(loaded);
    applySettingsToDom(loaded);
    setHydrated(true);
  }, [ctx]);

  const fallbackUpdate = useCallback((patch: Partial<GlobalSettings>): boolean => {
    const next = validateGlobalSettings({ ...fallbackRef.current, ...patch });
    fallbackRef.current = next;
    setFallback(next);
    applySettingsToDom(next);
    return saveGlobalSettings(next);
  }, []);

  const fallbackReset = useCallback((): boolean => {
    const next = { ...DEFAULT_GLOBAL_SETTINGS };
    fallbackRef.current = next;
    setFallback(next);
    applySettingsToDom(next);
    return saveGlobalSettings(next);
  }, []);

  if (ctx !== null) return ctx;
  return {
    settings: fallback,
    hydrated,
    updateSettings: fallbackUpdate,
    resetSettings: fallbackReset,
  };
}
