import { useSettings } from "@/context/SettingsContext";
import { useI18n } from "@/i18n";
import { settingsBootScript, type Language, type ThemeChoice } from "@/lib/settings";

/** Runs before paint (inlined in <head>) so saved theme, font, caption size, motion, and lang apply without a flash. */
export const preferencesBootScript = settingsBootScript;

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-md border-2 border-border bg-background px-3 text-base font-medium text-foreground hover:bg-accent";

export function Preferences({ onOpenSettings }: { onOpenSettings?: () => void } = {}) {
  const { settings, updateSettings, openSettings } = useSettings();
  const { t } = useI18n();

  const cycleTheme = () => {
    const next: ThemeChoice =
      settings.theme === "system" ? "light" : settings.theme === "light" ? "dark" : "system";
    updateSettings({ theme: next });
  };

  const toggleFont = () => {
    const next = settings.font === "lexend" ? "atkinson" : "lexend";
    updateSettings({ font: next });
  };

  const onLanguageChange = (next: Language) => {
    updateSettings({ language: next });
  };

  const themeLabel =
    settings.theme === "system"
      ? t("prefs.themeSystem")
      : settings.theme === "light"
        ? t("prefs.themeLight")
        : t("prefs.themeDark");
  const isLexend = settings.font === "lexend";

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("prefs.groupAria")}>
      <button
        type="button"
        className={btn}
        onClick={cycleTheme}
        aria-label={t("prefs.themeButtonAria", { theme: themeLabel })}
      >
        {t("prefs.themeButton", { theme: themeLabel })}
      </button>
      <button type="button" className={btn} onClick={toggleFont} aria-pressed={isLexend}>
        {t("prefs.lexendButton")}
      </button>
      <select
        className={`${btn} cursor-pointer`}
        aria-label={t("prefs.languageAria")}
        value={settings.language}
        onChange={(e) => onLanguageChange(e.target.value === "vi" ? "vi" : "en")}
      >
        <option value="en" lang="en">
          {t("prefs.langEn")}
        </option>
        <option value="vi" lang="vi">
          {t("prefs.langVi")}
        </option>
      </select>
      <button
        type="button"
        className={btn}
        onClick={(e) => (onOpenSettings ? onOpenSettings() : openSettings(e.currentTarget))}
      >
        {t("prefs.openSettings")}
      </button>
    </div>
  );
}
