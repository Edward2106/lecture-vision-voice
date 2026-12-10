import { useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/context/SettingsContext";
import { useI18n, type TranslationKey } from "@/i18n";
import { DESCRIPTION_MODES, type DescriptionLevel, type DescriptionMode } from "@/lib/scheduler";
import {
  CAPTION_SIZES,
  FONT_CHOICES,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
  THEME_CHOICES,
  type CaptionSize,
  type FontChoice,
  type Language,
  type ThemeChoice,
} from "@/lib/settings";

const btn =
  "min-h-11 min-w-11 rounded-md border-2 border-border bg-background px-3 py-2 font-bold text-foreground hover:bg-accent disabled:opacity-60";
const radioOption =
  "inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-md border-2 border-border bg-background px-3 py-2 font-bold has-[:checked]:bg-accent";

const MODE_KEYS: Record<DescriptionMode, TranslationKey> = {
  off: "player.mode.off",
  audio: "player.mode.audio",
  pause: "player.mode.pause",
  text: "player.mode.text",
};

const DETAIL_OPTIONS: readonly { value: DescriptionLevel; key: TranslationKey }[] = [
  { value: "all", key: "player.detail.all" },
  { value: "essential", key: "player.detail.essential" },
];

const CAPTION_KEYS: Record<CaptionSize, TranslationKey> = {
  small: "settings.captionSize.small",
  medium: "settings.captionSize.medium",
  large: "settings.captionSize.large",
  xlarge: "settings.captionSize.xlarge",
};

const FONT_KEYS: Record<FontChoice, TranslationKey> = {
  atkinson: "settings.font.atkinson",
  lexend: "settings.font.lexend",
  system: "settings.font.system",
};

const THEME_KEYS: Record<ThemeChoice, TranslationKey> = {
  system: "prefs.themeSystem",
  light: "prefs.themeLight",
  dark: "prefs.themeDark",
};

export function SettingsDialog({
  open,
  onOpenChange,
  openerRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openerRef?: React.RefObject<HTMLElement | null>;
}) {
  const { settings, updateSettings, resetSettings } = useSettings();
  const { t } = useI18n();
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [statusKey, setStatusKey] = useState<"settings.statusUpdated" | "settings.statusReset" | null>(null);
  const confirmYesRef = useRef<HTMLButtonElement | null>(null);
  const resetTriggerRef = useRef<HTMLButtonElement | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setConfirmingReset(false);
      setStatusKey(null);
    }
    onOpenChange(nextOpen);
  };

  const applyPatch = (patch: Parameters<typeof updateSettings>[0]) => {
    updateSettings(patch);
    setStatusKey("settings.statusUpdated");
  };

  const openResetConfirm = () => {
    setConfirmingReset(true);
    setTimeout(() => {
      confirmYesRef.current?.focus();
    }, 0);
  };

  const cancelResetConfirm = () => {
    setConfirmingReset(false);
    setTimeout(() => {
      resetTriggerRef.current?.focus();
    }, 0);
  };

  const confirmReset = () => {
    resetSettings();
    setConfirmingReset(false);
    setStatusKey("settings.statusReset");
    setTimeout(() => {
      resetTriggerRef.current?.focus();
    }, 0);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[88vh] max-w-2xl overflow-y-auto"
        onCloseAutoFocus={(e) => {
          if (openerRef?.current && document.contains(openerRef.current)) {
            e.preventDefault();
            openerRef.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* 1. Description mode */}
          <fieldset className="min-w-0 rounded-md border-2 border-border p-3">
            <legend className="px-1 font-bold">{t("settings.descriptionMode")}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {DESCRIPTION_MODES.map((m) => (
                <label key={m} className={radioOption}>
                  <input
                    type="radio"
                    name="settings-desc-mode"
                    className="size-5 shrink-0"
                    checked={settings.descriptionMode === m}
                    onChange={() => applyPatch({ descriptionMode: m })}
                  />
                  <span>{t(MODE_KEYS[m])}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* 2. Detail level */}
          <fieldset className="min-w-0 rounded-md border-2 border-border p-3">
            <legend className="px-1 font-bold">{t("settings.detailLevel")}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {DETAIL_OPTIONS.map((opt) => (
                <label key={opt.value} className={radioOption}>
                  <input
                    type="radio"
                    name="settings-detail-level"
                    className="size-5 shrink-0"
                    checked={settings.detailLevel === opt.value}
                    onChange={() => applyPatch({ detailLevel: opt.value })}
                  />
                  <span>{t(opt.key)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* 3. Fallback TTS speech rate */}
          <div className="rounded-md border-2 border-border p-3">
            <label className="block" htmlFor="settings-speech-rate">
              <span className="font-bold">{t("settings.speechRate")}</span>{" "}
              <span className="tabular-nums font-bold">({settings.speechRate.toFixed(1)}×)</span>
            </label>
            <input
              id="settings-speech-rate"
              type="range"
              className="mt-2 block min-h-11 w-full"
              min={MIN_SPEECH_RATE}
              max={MAX_SPEECH_RATE}
              step={0.1}
              value={settings.speechRate}
              onChange={(e) => applyPatch({ speechRate: Number(e.target.value) })}
              aria-valuetext={t("settings.speechRateValuetext", { rate: settings.speechRate.toFixed(1) })}
            />
          </div>

          {/* 4. Caption & transcript size */}
          <fieldset className="min-w-0 rounded-md border-2 border-border p-3">
            <legend className="px-1 font-bold">{t("settings.captionSize")}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {CAPTION_SIZES.map((sz) => (
                <label key={sz} className={radioOption}>
                  <input
                    type="radio"
                    name="settings-caption-size"
                    className="size-5 shrink-0"
                    checked={settings.captionSize === sz}
                    onChange={() => applyPatch({ captionSize: sz })}
                  />
                  <span>{t(CAPTION_KEYS[sz])}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* 5. Font */}
          <fieldset className="min-w-0 rounded-md border-2 border-border p-3">
            <legend className="px-1 font-bold">{t("settings.font")}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {FONT_CHOICES.map((f) => (
                <label key={f} className={radioOption}>
                  <input
                    type="radio"
                    name="settings-font"
                    className="size-5 shrink-0"
                    checked={settings.font === f}
                    onChange={() => applyPatch({ font: f })}
                  />
                  <span>{t(FONT_KEYS[f])}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* 6. Theme */}
          <fieldset className="min-w-0 rounded-md border-2 border-border p-3">
            <legend className="px-1 font-bold">{t("settings.theme")}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {THEME_CHOICES.map((th) => (
                <label key={th} className={radioOption}>
                  <input
                    type="radio"
                    name="settings-theme"
                    className="size-5 shrink-0"
                    checked={settings.theme === th}
                    onChange={() => applyPatch({ theme: th })}
                  />
                  <span>{t(THEME_KEYS[th])}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* 7. Reduce motion switch */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border-2 border-border p-3">
            <div className="min-w-0 flex-1">
              <label htmlFor="settings-reduce-motion" className="block cursor-pointer font-bold">
                {t("settings.reduceMotion")}
              </label>
              <p id="settings-reduce-motion-desc" className="text-sm text-muted-foreground">
                {t("settings.reduceMotionDesc")}
              </p>
            </div>
            <Switch
              id="settings-reduce-motion"
              checked={settings.reduceMotion}
              aria-describedby="settings-reduce-motion-desc"
              onCheckedChange={(checked) => applyPatch({ reduceMotion: Boolean(checked) })}
            />
          </div>

          {/* 8. Low-bandwidth mode switch */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border-2 border-border p-3">
            <div className="min-w-0 flex-1">
              <label htmlFor="settings-low-bandwidth" className="block cursor-pointer font-bold">
                {t("settings.lowBandwidth")}
              </label>
              <p id="settings-low-bandwidth-desc" className="text-sm text-muted-foreground">
                {t("settings.lowBandwidthDesc")}
              </p>
            </div>
            <Switch
              id="settings-low-bandwidth"
              checked={settings.lowBandwidth}
              aria-describedby="settings-low-bandwidth-desc"
              onCheckedChange={(checked) => applyPatch({ lowBandwidth: Boolean(checked) })}
            />
          </div>

          {/* 9. Language */}
          <fieldset className="min-w-0 rounded-md border-2 border-border p-3">
            <legend className="px-1 font-bold">{t("settings.language")}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {(["en", "vi"] as readonly Language[]).map((lng) => (
                <label key={lng} className={radioOption}>
                  <input
                    type="radio"
                    name="settings-language"
                    className="size-5 shrink-0"
                    checked={settings.language === lng}
                    onChange={() => applyPatch({ language: lng })}
                  />
                  <span lang={lng}>{lng === "vi" ? t("prefs.langVi") : t("prefs.langEn")}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* 10. Reset to defaults with inline confirmation (no window.confirm) */}
          <div className="rounded-md border-2 border-border p-3">
            {!confirmingReset ? (
              <button
                ref={resetTriggerRef}
                type="button"
                className={btn}
                onClick={openResetConfirm}
              >
                {t("settings.resetPromptButton")}
              </button>
            ) : (
              <div role="group" aria-labelledby="reset-confirm-label" className="space-y-3">
                <p id="reset-confirm-label" className="font-bold">
                  {t("settings.resetConfirmText")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    ref={confirmYesRef}
                    type="button"
                    className={`${btn} bg-destructive text-destructive-foreground hover:bg-destructive/90`}
                    onClick={confirmReset}
                  >
                    {t("settings.resetConfirmYes")}
                  </button>
                  <button type="button" className={btn} onClick={cancelResetConfirm}>
                    {t("settings.resetConfirmCancel")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <p role="status" className="min-h-6 text-sm font-medium">
          {statusKey ? t(statusKey) : ""}
        </p>

        <DialogFooter>
          <button
            type="button"
            className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}
            onClick={() => handleOpenChange(false)}
          >
            {t("settings.done")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
