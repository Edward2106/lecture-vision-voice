import { useEffect, useState } from "react";

type Theme = "system" | "light" | "dark";
const THEME_KEY = "lecturesight-theme";
const FONT_KEY = "lecturesight-font";

/** Runs before paint (inlined in <head>) so the saved theme applies without a flash. */
export const preferencesBootScript = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);if(localStorage.getItem("${FONT_KEY}")==="lexend")document.documentElement.classList.add("font-lexend");}catch(e){}})();`;

function safeGetItem(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function safeRemoveItem(key: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

function applyTheme(theme: Theme) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-md border-2 border-border bg-background px-3 text-base font-medium text-foreground hover:bg-accent";

export function Preferences() {
  const [theme, setTheme] = useState<Theme>("system");
  const [lexend, setLexend] = useState(false);

  useEffect(() => {
    const t = safeGetItem(THEME_KEY);
    if (t === "light" || t === "dark") setTheme(t);
    setLexend(safeGetItem(FONT_KEY) === "lexend");
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const saved = safeGetItem(THEME_KEY);
      if (saved !== "light" && saved !== "dark") applyTheme("system");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const cycleTheme = () => {
    const next: Theme = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
    setTheme(next);
    if (next === "system") safeRemoveItem(THEME_KEY);
    else safeSetItem(THEME_KEY, next);
    applyTheme(next);
  };

  const toggleFont = () => {
    const next = !lexend;
    setLexend(next);
    safeSetItem(FONT_KEY, next ? "lexend" : "atkinson");
    document.documentElement.classList.toggle("font-lexend", next);
  };

  const themeLabel = theme === "system" ? "System" : theme === "light" ? "Light" : "Dark";

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Display preferences">
      <button type="button" className={btn} onClick={cycleTheme} aria-label={`Theme: ${themeLabel}. Change theme`}>
        Theme: {themeLabel}
      </button>
      <button type="button" className={btn} onClick={toggleFont} aria-pressed={lexend}>
        Lexend font
      </button>
    </div>
  );
}
