import { useSettings } from "@/context/SettingsContext";
import { settingsBootScript, type ThemeChoice } from "@/lib/settings";

/** Runs before paint (inlined in <head>) so saved theme, font, caption size, motion, and lang apply without a flash. */
export const preferencesBootScript = settingsBootScript;

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-md border-2 border-border bg-background px-3 text-base font-medium text-foreground hover:bg-accent";

export function Preferences() {
  const { settings, updateSettings } = useSettings();

  const cycleTheme = () => {
    const next: ThemeChoice =
      settings.theme === "system" ? "light" : settings.theme === "light" ? "dark" : "system";
    updateSettings({ theme: next });
  };

  const toggleFont = () => {
    const next = settings.font === "lexend" ? "atkinson" : "lexend";
    updateSettings({ font: next });
  };

  const themeLabel = settings.theme === "system" ? "System" : settings.theme === "light" ? "Light" : "Dark";
  const isLexend = settings.font === "lexend";

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Display preferences">
      <button type="button" className={btn} onClick={cycleTheme} aria-label={`Theme: ${themeLabel}. Change theme`}>
        Theme: {themeLabel}
      </button>
      <button type="button" className={btn} onClick={toggleFont} aria-pressed={isLexend}>
        Lexend font
      </button>
    </div>
  );
}
