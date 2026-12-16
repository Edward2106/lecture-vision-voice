import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Player } from "@/components/Player";
import { Preferences } from "@/components/Preferences";
import { SettingsDialog } from "@/components/SettingsDialog";
import { SettingsProvider, useSettings } from "@/context/SettingsContext";
import { DEFAULT_GLOBAL_SETTINGS, loadGlobalSettings } from "@/lib/settings";
import type { PackManifest } from "@/types/pack";

function TestHarness({ manifest }: { manifest: PackManifest }) {
  const { settingsOpen, setSettingsOpen, settingsOpenerRef } = useSettings();
  return (
    <div>
      <header>
        <Preferences />
      </header>
      <main id="main">
        <h1>{manifest.lecture.title}</h1>
        <Player id="demo-mock" manifest={manifest} />
      </main>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} openerRef={settingsOpenerRef} />
    </div>
  );
}

const manifest: PackManifest = {
  lecture: {
    id: "demo-mock",
    title: "Linear Regression",
    lang: "en",
    duration_s: 120,
    license: "CC BY 4.0",
    mock: true,
  },
  files: { video: "video.mp4", captions: "captions.vtt" },
  descriptions: [],
  slides: [],
};

describe("SettingsDialog UI (Subphase 3.3)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.className = "";
    document.documentElement.lang = "en";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not found", { status: 404 })));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens from header and player, updates all 9 settings live & persistently, resets with inline confirmation (no window.confirm), and passes axe-core", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");

    render(
      <SettingsProvider>
        <TestHarness manifest={manifest} />
      </SettingsProvider>,
    );

    // Entry point 1: Header Settings button
    const settingsButtons = screen.getAllByRole("button", { name: "Settings" });
    expect(settingsButtons.length).toBeGreaterThanOrEqual(2); // header + player

    fireEvent.click(settingsButtons[0]!);
    const dialog = await screen.findByRole("dialog", { name: "Settings" });

    // Automated axe-core scan of open Settings dialog
    const axeNormal = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(axeNormal.violations).toEqual([]);

    // 1. Description mode -> Pause and describe
    const modeGroup = within(dialog).getByRole("group", { name: "Description mode" });
    fireEvent.click(within(modeGroup).getByLabelText("Pause and describe"));

    // 2. Detail level -> Essential only
    const detailGroup = within(dialog).getByRole("group", { name: "Description detail level" });
    fireEvent.click(within(detailGroup).getByLabelText("Essential only"));

    // 3. Speech rate slider -> 1.5
    const rateSlider = within(dialog).getByRole("slider", { name: /Fallback voice speed/i });
    fireEvent.change(rateSlider, { target: { value: "1.5" } });
    expect(rateSlider).toHaveAttribute("aria-valuetext", "1.5 times normal speed");

    // 4. Caption size -> Extra large
    const capGroup = within(dialog).getByRole("group", { name: "Caption and transcript text size" });
    fireEvent.click(within(capGroup).getByLabelText("Extra large"));
    expect(document.documentElement.dataset["captionSize"]).toBe("xlarge");

    // 5. Font -> Lexend
    const fontGroup = within(dialog).getByRole("group", { name: "Reading font" });
    fireEvent.click(within(fontGroup).getByLabelText("Lexend"));
    expect(document.documentElement.dataset["font"]).toBe("lexend");

    // 6. Theme -> Dark
    const themeGroup = within(dialog).getByRole("group", { name: "Color theme" });
    fireEvent.click(within(themeGroup).getByLabelText("Dark"));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // 7. Reduce motion switch -> true
    const motionSwitch = within(dialog).getByRole("switch", { name: "Reduce motion" });
    fireEvent.click(motionSwitch);
    expect(document.documentElement.dataset["reduceMotion"]).toBe("true");

    // 8. Low-bandwidth mode switch -> true
    const lowBwSwitch = within(dialog).getByRole("switch", { name: /Low-bandwidth mode/i });
    fireEvent.click(lowBwSwitch);
    expect(document.documentElement.dataset["lowBandwidth"]).toBe("true");

    // Verify all changes persisted to localStorage
    expect(loadGlobalSettings()).toEqual({
      descriptionMode: "pause",
      detailLevel: "essential",
      speechRate: 1.5,
      captionSize: "xlarge",
      font: "lexend",
      theme: "dark",
      reduceMotion: true,
      lowBandwidth: true,
      language: "en",
    });

    // 9. Language -> Tiếng Việt (updates <html lang="vi"> and translates dialog immediately!)
    const langGroup = within(dialog).getByRole("group", { name: "Interface language" });
    fireEvent.click(within(langGroup).getByLabelText("Tiếng Việt"));
    expect(document.documentElement.lang).toBe("vi");
    expect(within(dialog).getByRole("heading", { name: "Cài đặt" })).toBeInTheDocument();

    // 10. Reset to defaults with inline confirmation inside the dialog (never window.confirm)
    fireEvent.click(within(dialog).getByRole("button", { name: "Khôi phục mặc định" }));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/Đặt lại toàn bộ cài đặt/)).toBeInTheDocument();

    // axe-core scan with inline reset confirmation open
    const axeConfirm = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(axeConfirm.violations).toEqual([]);

    fireEvent.click(within(dialog).getByRole("button", { name: "Xác nhận đặt lại" }));
    expect(loadGlobalSettings()).toEqual(DEFAULT_GLOBAL_SETTINGS);
    expect(document.documentElement.lang).toBe("en");
    expect(within(dialog).getByRole("status")).toHaveTextContent("All settings reset to defaults.");

    // Close dialog via Done button -> test Player entry point opens dialog too
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const playerSettingsBtn = screen.getAllByRole("button", { name: "Settings" })[1]!;
    fireEvent.click(playerSettingsBtn);
    expect(await screen.findByRole("dialog", { name: "Settings" })).toBeInTheDocument();
  });
});
