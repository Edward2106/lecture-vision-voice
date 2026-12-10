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
  settingsOpen: boolean;
  openSettings: (trigger?: HTMLElement | null) => void;
  setSettingsOpen: (open: boolean) => void;
  settingsOpenerRef: React.RefObject<HTMLElement | null>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  // Always initialize to DEFAULT_GLOBAL_SETTINGS so SSR and initial client hydration match identically.
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsOpenerRef = useRef<HTMLElement | null>(null);
  const latestRef = useRef<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  latestRef.current = settings;

  const openSettings = useCallback((trigger?: HTMLElement | null) => {
    if (trigger) settingsOpenerRef.current = trigger;
    else if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      settingsOpenerRef.current = document.activeElement;
    }
    setSettingsOpen(true);
  }, []);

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
    () => ({
      settings,
      hydrated,
      updateSettings,
      resetSettings,
      settingsOpen,
      openSettings,
      setSettingsOpen,
      settingsOpenerRef,
    }),
    [settings, hydrated, updateSettings, resetSettings, settingsOpen, openSettings],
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
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const fallbackOpenerRef = useRef<HTMLElement | null>(null);
  const fallbackRef = useRef<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  fallbackRef.current = fallback;

  const fallbackOpenSettings = useCallback((trigger?: HTMLElement | null) => {
    if (trigger) fallbackOpenerRef.current = trigger;
    else if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      fallbackOpenerRef.current = document.activeElement;
    }
    setFallbackOpen(true);
  }, []);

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
    settingsOpen: fallbackOpen,
    openSettings: fallbackOpenSettings,
    setSettingsOpen: setFallbackOpen,
    settingsOpenerRef: fallbackOpenerRef,
  };
}
