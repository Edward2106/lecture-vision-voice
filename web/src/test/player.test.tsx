import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Player } from "@/components/Player";
import type { PackManifest } from "@/types/pack";

const manifest: PackManifest = {
  lecture: {
    id: "test-pack",
    title: "Test Lecture",
    lang: "en",
    duration_s: 120,
    license: "CC BY 4.0 (TEST FIXTURE)",
    mock: true,
  },
  files: { video: "video.mp4", captions: "captions.vtt" },
  descriptions: [
    {
      id: "d1",
      t: 10,
      text: "Slide titled Intro.",
      audio: "audio/d1.mp3",
      duration_s: 2,
      placement: "gap",
      priority: 1,
      source: "ocr",
      grounded_score: 0.9,
      confidence_label: "high",
    },
    {
      id: "d2",
      t: 30,
      text: "Dashed trend line.",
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
    { t: 8, thumb: "slides/s1.svg", ocr_text: "Intro — Overview" },
  ],
};

const SAMPLE_VTT = [
  "WEBVTT",
  "",
  "00:00.000 --> 00:15.000",
  "Welcome to the lecture.",
  "",
  "00:15.000 --> 00:40.000",
  "Look at the equation 0 < x and x > 1.",
].join("\n");

describe("Player component (src/components/Player.tsx)", () => {
  let playSpy: ReturnType<typeof vi.spyOn>;
  let pauseSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, "paused", { configurable: true, value: false });
      this.dispatchEvent(new Event("play"));
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    });
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, "paused", { configurable: true, value: true });
      this.dispatchEvent(new Event("pause"));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders accessible missing-media notices without crashing when video and captions are missing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<!doctype html><html>SPA fallback</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })),
    );

    render(<Player id="test-pack" manifest={manifest} />);

    await waitFor(() => {
      expect(screen.getByText("Video not available")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText("Transcript not available")).toBeInTheDocument();
    });

    // Media buttons are disabled safely while Shortcuts and Descriptions toggle remain usable.
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Captions" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Shortcuts" })).toBeEnabled();

    const region = screen.getByRole("group", { name: /lecture player/i });
    region.focus();
    fireEvent.keyDown(region, { key: "d" });
    expect(screen.getByRole("status")).toHaveTextContent(/Descriptions: Audio \(mixed\)\./);
  });

  it("supports custom controls, transcript aria-current & seek, keyboard shortcut scoping, local editing, and JSON export", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "HEAD" && url.endsWith("/video.mp4")) {
        return new Response(null, { status: 200, headers: { "content-type": "video/mp4" } });
      }
      if (url.endsWith("/captions.vtt")) {
        return new Response(SAMPLE_VTT, { status: 200, headers: { "content-type": "text/vtt" } });
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<Player id="test-pack" manifest={manifest} />);

    // Wait for video element and transcript cues to mount.
    const video = (await screen.findByLabelText("Video: Test Lecture")) as HTMLVideoElement;
    Object.defineProperty(video, "duration", { configurable: true, value: 120 });
    fireEvent.loadedMetadata(video);

    const cue1 = await screen.findByRole("button", { name: /0:00 Welcome to the lecture\./i });
    const cue2 = screen.getByRole("button", { name: /0:15 Look at the equation 0 < x and x > 1\./i });
    expect(cue1).toHaveAttribute("aria-current", "true");
    expect(cue2).not.toHaveAttribute("aria-current");

    const track = video.querySelector("track")!;
    const nativeCues = [{ startTime: 0, endTime: 15 }, { startTime: 15, endTime: 40 }];
    Object.defineProperty(track, "track", { configurable: true, value: { cues: nativeCues } });
    fireEvent.load(track);
    expect(nativeCues.map((cue) => cue.endTime)).toEqual([14.999, 40]);

    // Click transcript cue 2 to seek to 15s -> updates aria-current and slider aria-valuetext!
    fireEvent.click(cue2);
    expect(video.currentTime).toBe(15);
    fireEvent.timeUpdate(video);
    expect(cue2).toHaveAttribute("aria-current", "true");

    const posSlider = screen.getByRole("slider", { name: "Position" });
    expect(posSlider).toHaveAttribute("aria-valuetext", "0 minutes 15 seconds of 2 minutes 0 seconds");

    // Keyboard shortcuts active ONLY inside #player-region:
    // 1) Keypress on transcript button (outside #player-region) must NOT trigger player shortcuts.
    cue2.focus();
    fireEvent.keyDown(cue2, { key: "k" });
    expect(playSpy).not.toHaveBeenCalled();

    // 2) Focus inside #player-region: K plays, L advances +10s twice cleanly (15 -> 25 -> 35), J rewinds -10s (35 -> 25), M mutes, C toggles captions, ? opens dialog.
    const region = screen.getByRole("group", { name: /lecture player/i });
    region.focus();

    // Ctrl+K must not override browser shortcut.
    fireEvent.keyDown(region, { key: "k", ctrlKey: true });
    expect(playSpy).not.toHaveBeenCalled();

    fireEvent.keyDown(region, { key: "k" });
    expect(playSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(region, { key: "l" });
    fireEvent.keyDown(region, { key: "l" });
    expect(video.currentTime).toBe(35);

    fireEvent.keyDown(region, { key: "j" });
    expect(video.currentTime).toBe(25);

    fireEvent.keyDown(region, { key: "m" });
    expect(video.muted).toBe(true);
    expect(screen.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(region, { key: "c" });
    expect(screen.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");

    // Speed control 0.75x..2x.
    const speedSelect = screen.getByLabelText("Speed") as HTMLSelectElement;
    fireEvent.change(speedSelect, { target: { value: "2" } });
    expect(video.playbackRate).toBe(2);

    // '?' opens Keyboard shortcuts dialog; Escape closes it.
    fireEvent.keyDown(region, { key: "?" });
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).not.toBeInTheDocument();
    });

    // Switch to Description log tab (Radix Tabs activates on mouseDown/click -> use pointer/click or mouseDown+click).
    const logTab = screen.getByRole("tab", { name: "Description log" });
    fireEvent.mouseDown(logTab, { button: 0 });
    fireEvent.click(logTab);

    // Verify visible uncertainty text label AND "Possibly:" prefix on d2.
    const logPanel = await screen.findByRole("tabpanel", { name: "Description log" });
    expect(within(logPanel).getByText("Uncertain")).toBeInTheDocument();
    expect(within(logPanel).getByText(/Possibly: Dashed trend line\./)).toBeInTheDocument();

    // Detail level Essential hides priority 2 (d2) and shows only priority 1 (d1).
    const detailSelect = screen.getByLabelText("Detail");
    fireEvent.change(detailSelect, { target: { value: "essential" } });
    expect(within(logPanel).queryByText(/Dashed trend line\./)).not.toBeInTheDocument();
    fireEvent.change(detailSelect, { target: { value: "all" } });
    expect(within(logPanel).getByText(/Dashed trend line\./)).toBeInTheDocument();

    // Edit d1 locally -> saves as human_edit in localStorage and exports valid JSON with zero network calls.
    const editBtn = within(logPanel).getByRole("button", { name: "Edit description at 0:10" });
    editBtn.focus();
    fireEvent.click(editBtn);

    const editDialog = await screen.findByRole("dialog", { name: /Edit description at 0:10/i });
    const textarea = within(editDialog).getByLabelText("Description text");
    fireEvent.change(textarea, { target: { value: "Human updated intro slide." } });
    fireEvent.click(within(editDialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Edit description/i })).not.toBeInTheDocument();
    });
    expect(within(logPanel).getByText(/Human updated intro slide\./)).toBeInTheDocument();
    expect(within(logPanel).getByText(/Edited on this device; original audio not used/)).toBeInTheDocument();

    // Verify JSON export creates valid JSON blob with exact filename and makes zero additional fetch requests.
    const fetchCountBeforeExport = fetchMock.mock.calls.length;
    let capturedBlob: Blob | null = null;
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      capturedBlob = obj as Blob;
      return "blob:test-export";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("test-pack-descriptions.json");
    });

    fireEvent.click(within(logPanel).getByRole("button", { name: /Download descriptions \(JSON\)/i }));
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(fetchCountBeforeExport);

    expect(capturedBlob).not.toBeNull();
    const rawBlobText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(capturedBlob!);
    });
    const exportedJson = JSON.parse(rawBlobText) as {
      format: string;
      descriptions: Array<{ id: string; text: string; source: string; audio: string | null; edited_locally: boolean }>;
    };
    expect(exportedJson.format).toBe("lecturesight-descriptions-export");
    expect(exportedJson.descriptions[0]).toMatchObject({
      id: "d1",
      text: "Human updated intro slide.",
      source: "human_edit",
      audio: null,
      edited_locally: true,
    });

    // Switch to Slides tab and click "Go to 0:08" -> seeks to 8s.
    const slidesTab = screen.getByRole("tab", { name: "Slides" });
    fireEvent.mouseDown(slidesTab, { button: 0 });
    fireEvent.click(slidesTab);
    const slidesPanel = await screen.findByRole("tabpanel", { name: "Slides" });
    expect(within(slidesPanel).getByText(/Intro — Overview/)).toBeInTheDocument();
    fireEvent.click(within(slidesPanel).getByRole("button", { name: /Go to 0:08, slide 1/i }));
    expect(video.currentTime).toBe(8);

    // Pause works too.
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(pauseSpy).toHaveBeenCalled();
  });

  it("renders slide-linked transcript thumbnails, highlighted slide-OCR terms, toggle control, and click-to-seek without external network requests", async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requestedUrls.push(url);
      if (init?.method === "HEAD" && url.endsWith("/video.mp4")) {
        return new Response(null, { status: 200, headers: { "content-type": "video/mp4" } });
      }
      if (url.endsWith("/captions.vtt")) {
        return new Response(
          [
            "WEBVTT",
            "",
            "00:00.000 --> 00:06.000",
            "Before the first slide appears.",
            "",
            "00:10.000 --> 00:22.000",
            "Under Gauss-Markov assumptions, OLS handles heteroscedasticity.",
          ].join("\n"),
          { status: 200, headers: { "content-type": "text/vtt" } },
        );
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const linkedManifest: PackManifest = {
      ...manifest,
      slides: [
        {
          t: 8,
          thumb: "slides/s1.svg",
          ocr_text: "Gauss-Markov Theorem: OLS and heteroscedasticity",
        },
      ],
      transcript_segments: [
        { start: 0, end: 6, slide_index: null, highlighted_terms: [] },
        {
          start: 10,
          end: 22,
          slide_index: 0,
          highlighted_terms: ["Gauss-Markov", "OLS", "heteroscedasticity"],
        },
      ],
    };

    const { container } = render(<Player id="test-pack" manifest={linkedManifest} />);
    const video = (await screen.findByLabelText("Video: Test Lecture")) as HTMLVideoElement;
    Object.defineProperty(video, "duration", { configurable: true, value: 120 });
    fireEvent.loadedMetadata(video);

    const cue2 = await screen.findByRole("button", {
      name: /0:10 Under Gauss-Markov assumptions, OLS handles heteroscedasticity\./i,
    });
    expect(cue2).toBeInTheDocument();

    // Verify highlighted <mark> terms and slide thumbnail + badge on cue 2 (and none on cue 1 before t=8s).
    const marks = Array.from(container.querySelectorAll("mark.transcript-term")).map((el) => el.textContent);
    expect(marks).toEqual(["Gauss-Markov", "OLS", "heteroscedasticity"]);
    expect(screen.getByText("Slide 1")).toBeInTheDocument();

    const thumbImgs = container.querySelectorAll('img[src="/packs/test-pack/slides/s1.svg"]');
    expect(thumbImgs.length).toBe(1);

    // Clicking the thumbnail seeks to the segment timestamp (10s).
    fireEvent.click(thumbImgs[0]!);
    expect(video.currentTime).toBe(10);

    // Toggling "Slide thumbnails and key terms" off hides thumbnails, slide badges, and <mark> highlights.
    const toggle = screen.getByRole("checkbox", { name: "Slide thumbnails and key terms" });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(container.querySelectorAll("mark.transcript-term")).toHaveLength(0);
    expect(screen.queryByText("Slide 1")).not.toBeInTheDocument();

    // Toggling back on restores them cleanly with zero external network calls.
    fireEvent.click(toggle);
    expect(container.querySelectorAll("mark.transcript-term")).toHaveLength(3);
    expect(requestedUrls.every((u) => u.startsWith("/packs/test-pack/"))).toBe(true);
  });
});
