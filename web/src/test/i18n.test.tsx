import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { Preferences } from "@/components/Preferences";
import { SettingsProvider } from "@/context/SettingsContext";
import { formatMessage } from "@/i18n";
import en from "@/i18n/en.json";
import vi from "@/i18n/vi.json";
import { Player } from "@/components/Player";
import type { PackManifest } from "@/types/pack";

function extractPlaceholders(template: string): string[] {
  const names = new Set<string>();
  const pluralRegex = /\{(\w+),\s*plural,\s*((?:[a-z]+\s*\{[^{}]*\}\s*)+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = pluralRegex.exec(template)) !== null) {
    if (m[1]) names.add(m[1]);
  }
  const stripped = template.replace(pluralRegex, "");
  const tokenRegex = /\{(\w+)\}/g;
  while ((m = tokenRegex.exec(stripped)) !== null) {
    if (m[1]) names.add(m[1]);
  }
  return Array.from(names).sort();
}

describe("Internationalization (Subphase 3.2)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = "en";
  });

  it("enforces exact key parity and non-empty strings across en.json and vi.json", () => {
    const enKeys = Object.keys(en).sort();
    const viKeys = Object.keys(vi).sort();

    const missingInVi = enKeys.filter((k) => !(k in vi));
    const extraInVi = viKeys.filter((k) => !(k in en));

    expect(missingInVi).toEqual([]);
    expect(extraInVi).toEqual([]);

    for (const k of enKeys) {
      const enVal = (en as Record<string, string>)[k] ?? "";
      const viVal = (vi as Record<string, string>)[k] ?? "";
      expect(enVal.trim().length, `Empty en value for ${k}`).toBeGreaterThan(0);
      expect(viVal.trim().length, `Empty vi value for ${k}`).toBeGreaterThan(0);
    }
  });

  it("enforces identical interpolation and plural placeholder sets across en.json and vi.json", () => {
    for (const k of Object.keys(en)) {
      const enVars = extractPlaceholders((en as Record<string, string>)[k]!);
      const viVars = extractPlaceholders((vi as Record<string, string>)[k]!);
      expect(viVars, `Mismatched placeholders in key "${k}"`).toEqual(enVars);
    }
  });

  it("formats interpolation and Intl.PluralRules accurately in English and Vietnamese", () => {
    expect(formatMessage("en", "player.spokenDuration", { m: 1, s: 0 })).toBe("1 minute 0 seconds");
    expect(formatMessage("en", "player.spokenDuration", { m: 2, s: 1 })).toBe("2 minutes 1 second");
    expect(formatMessage("vi", "player.spokenDuration", { m: 2, s: 1 })).toBe("2 phút 1 giây");

    expect(formatMessage("en", "evidence.missingTitle")).toBe("No evaluation data yet");
    expect(formatMessage("vi", "evidence.missingTitle")).toBe("Chưa có dữ liệu đánh giá");
  });

  it("updates <html lang>, persists language choice, marks Vietnamese option with lang='vi', and leaves lecture content untranslated", async () => {
    const manifest: PackManifest = {
      lecture: {
        id: "demo-mock",
        title: "Introduction to Linear Regression",
        lang: "en",
        duration_s: 120,
        license: "CC BY 4.0",
        mock: true,
      },
      files: { video: "video.mp4", captions: "captions.vtt" },
      descriptions: [
        {
          id: "d1",
          t: 10,
          text: "Untranslated English description body.",
          audio: null,
          duration_s: 2,
          placement: "gap",
          priority: 1,
          source: "ocr",
          grounded_score: 0.9,
          confidence_label: "high",
        },
      ],
      slides: [],
    };

    render(
      <SettingsProvider>
        <Preferences />
        <Player id="demo-mock" manifest={manifest} />
      </SettingsProvider>,
    );

    const langSelect = screen.getByLabelText("Interface language") as HTMLSelectElement;
    const viOption = langSelect.querySelector("option[value='vi']");
    expect(viOption).not.toBeNull();
    expect(viOption).toHaveAttribute("lang", "vi");
    expect(document.documentElement.lang).toBe("en");

    // Switch to Vietnamese -> updates <html lang="vi"> and UI controls while keeping lecture description text untouched!
    fireEvent.change(langSelect, { target: { value: "vi" } });
    expect(document.documentElement.lang).toBe("vi");
    expect(screen.getByRole("button", { name: "Phát" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Nhật ký mô tả" })).toBeInTheDocument();

    const logTab = screen.getByRole("tab", { name: "Nhật ký mô tả" });
    fireEvent.mouseDown(logTab, { button: 0 });
    fireEvent.click(logTab);
    expect(await screen.findByText(/Untranslated English description body\./)).toBeInTheDocument();
  });

  it("lint check: UI routes and components contain no hard-coded untranslated JSX prose strings", () => {
    const uiFiles = [
      "src/components/Notices.tsx",
      "src/components/Preferences.tsx",
      "src/components/SettingsDialog.tsx",
      "src/components/Player.tsx",
      "src/routes/index.tsx",
      "src/routes/about.tsx",
      "src/routes/evidence.tsx",
      "src/components/Evidence.tsx",
      "src/components/Offline.tsx",
      "src/routes/watch/$id.tsx",
    ];

    for (const file of uiFiles) {
      const source = readFileSync(file, "utf8");
      // Strip static route head() metadata block before scanning JSX body.
      const withoutHead = source.replace(/head:\s*\(\)\s*=>\s*\(\{[\s\S]*?\}\),\s*component:/g, "component:");
      // Look for JSX text nodes `>Some English phrase<` with 2+ alphabetic words not wrapped in `{t(...)}`.
      const rawJsxProse = withoutHead.match(/>\s*[A-Z][a-z]+\s+[a-zA-Z]{2,}[^<{]*</g) ?? [];
      expect(rawJsxProse, `Untranslated JSX text found in ${file}`).toEqual([]);
      // Look for hardcoded string-literal aria-label="..."
      const rawAriaLabels = withoutHead.match(/aria-label="[^"]+"/g) ?? [];
      expect(rawAriaLabels, `Hardcoded aria-label found in ${file}`).toEqual([]);
    }
  });
});
