import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Player } from "@/components/Player";
import { Preferences } from "@/components/Preferences";
import { ErrorNotice, MockBanner, StatusNotice } from "@/components/Notices";
import type { PackManifest } from "@/types/pack";

// axe-core checks DOM structure, ARIA roles/attributes, form labels, landmarks, heading order, and button names.
// Color-contrast canvas checks require a real rendering engine (verified separately in Playwright + @axe-core/playwright).
async function runAxe(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: {
      "color-contrast": { enabled: false },
    },
  });
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    description: v.description,
    nodes: v.nodes.map((n) => n.html),
  }));
}

const sampleManifest: PackManifest = {
  lecture: {
    id: "demo-mock",
    title: "Introduction to Linear Regression (demo pack)",
    lang: "en",
    duration_s: 120,
    license: "CC BY 4.0 (mock fixture)",
    mock: true,
  },
  files: { video: "video.mp4", captions: "captions.vtt" },
  descriptions: [
    {
      id: "d1",
      t: 10,
      text: "Slide titled Linear Regression.",
      audio: "audio/d1.mp3",
      duration_s: 3,
      placement: "gap",
      priority: 1,
      source: "ocr",
      grounded_score: 0.9,
      confidence_label: "high",
    },
    {
      id: "d2",
      t: 30,
      text: "Red regression line sloping upward.",
      audio: null,
      duration_s: 3,
      placement: "pause",
      priority: 2,
      source: "vlm",
      grounded_score: 0.5,
      confidence_label: "uncertain",
    },
  ],
  slides: [
    { t: 10, thumb: "slides/s1.svg", ocr_text: "Linear Regression — Fitting a line to data" },
  ],
  transcript_segments: [
    { start: 0, end: 12, slide_index: null, highlighted_terms: [] },
    { start: 12, end: 35, slide_index: 0, highlighted_terms: ["scatter"] },
  ],
};

const SAMPLE_VTT = [
  "WEBVTT",
  "",
  "00:00.000 --> 00:12.000",
  "Welcome to linear regression.",
  "",
  "00:12.000 --> 00:35.000",
  "Observe the scatter plot.",
].join("\n");

describe("Automated axe-core structural accessibility checks (Vitest)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("reports zero axe violations on Watch shell with missing media notices", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Not found", { status: 404 })),
    );

    const { container } = render(
      <div>
        <header>
          <nav aria-label="Main">
            <ul>
              <li><a href="/">Library</a></li>
              <li><a href="/about">About</a></li>
            </ul>
          </nav>
          <Preferences />
        </header>
        <main id="main" tabIndex={-1}>
          <h1>{sampleManifest.lecture.title}</h1>
          <MockBanner />
          <Player id="demo-mock" manifest={sampleManifest} />
        </main>
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByText("Video not available")).toBeInTheDocument();
      expect(screen.getByText("Transcript not available")).toBeInTheDocument();
    });

    expect(await runAxe(container)).toEqual([]);
  });

  it("reports zero axe violations across Transcript, Description log, Slides tabs, and both modal dialogs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "HEAD" && url.endsWith("/video.mp4")) {
          return new Response(null, { status: 200, headers: { "content-type": "video/mp4" } });
        }
        if (url.endsWith("/captions.vtt")) {
          return new Response(SAMPLE_VTT, { status: 200, headers: { "content-type": "text/vtt" } });
        }
        return new Response("Not found", { status: 404 });
      }),
    );

    render(
      <main id="main">
        <h1>{sampleManifest.lecture.title}</h1>
        <MockBanner />
        <StatusNotice>Ready</StatusNotice>
        <ErrorNotice title="Sample notice"><p>Sample body</p></ErrorNotice>
        <Player id="demo-mock" manifest={sampleManifest} />
      </main>,
    );

    await screen.findByLabelText(`Video: ${sampleManifest.lecture.title}`);
    await screen.findByRole("button", { name: /0:00 Welcome to linear regression\./i });

    // 1. Transcript tab active
    expect(await runAxe(document.body)).toEqual([]);

    // 2. Description log tab active
    const logTab = screen.getByRole("tab", { name: "Description log" });
    fireEvent.mouseDown(logTab, { button: 0 });
    fireEvent.click(logTab);
    await screen.findByRole("tabpanel", { name: "Description log" });
    expect(await runAxe(document.body)).toEqual([]);

    // 3. Edit description dialog open
    fireEvent.click(screen.getByRole("button", { name: "Edit description at 0:10" }));
    await screen.findByRole("dialog", { name: /Edit description at 0:10/i });
    expect(await runAxe(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // 4. Slides tab active
    const slidesTab = screen.getByRole("tab", { name: "Slides" });
    fireEvent.mouseDown(slidesTab, { button: 0 });
    fireEvent.click(slidesTab);
    await screen.findByRole("tabpanel", { name: "Slides" });
    expect(await runAxe(document.body)).toEqual([]);

    // 5. Keyboard shortcuts dialog open
    fireEvent.click(screen.getByRole("button", { name: "Shortcuts" }));
    await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(await runAxe(document.body)).toEqual([]);
  });
});
