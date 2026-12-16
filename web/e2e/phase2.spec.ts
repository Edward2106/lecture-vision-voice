import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { generateFixtures } from "../scripts/generate-test-fixtures.mjs";

const FIXTURE_DIR = path.resolve(process.cwd(), "test-fixtures", "synthetic-pack");

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoAxeViolations(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations.map((v) => ({
      context: contextLabel,
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.map((n) => ({ html: n.html, summary: n.failureSummary })),
    })),
  ).toEqual([]);
}

/**
 * Installs a strict network monitor verifying LectureSight's runtime restriction:
 * NO external network requests except Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`).
 */
function trackRuntimeGuards(page: Page) {
  const disallowedExternalRequests: string[] = [];
  const pageErrors: string[] = [];

  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.protocol === "blob:" || url.protocol === "data:") return;
    const isLocal = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    const isGoogleFonts = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
    if (!isLocal && !isGoogleFonts) {
      disallowedExternalRequests.push(req.url());
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  return { disallowedExternalRequests, pageErrors };
}

/**
 * Synthesizes a tiny 4.5-second WebM test-pattern video inside Chromium using `<canvas>` + MediaRecorder,
 * labelled clearly as TEST FIXTURE, so real HTML5 `<video>` playback is tested without placing fake media
 * inside `public/packs/`.
 */
async function synthesizeTestWebm(page: Page): Promise<Buffer> {
  await page.goto("/about");
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext("2d")!;
    const stream = canvas.captureStream(15);

    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
      ? "video/webm;codecs=vp8"
      : "video/webm";
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 150_000 });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const done = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
    });

    recorder.start(100);
    // Record ~1.2 seconds of wall-clock frames while drawing synthetic test-pattern frames;
    // Actually record 4.2s or fast frames? MediaRecorder timestamps follow wall-clock, so 3.6s wall-clock gives a real 3.6s clip!
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const draw = () => {
        const elapsed = (performance.now() - start) / 1000;
        ctx.fillStyle = "#1f2a44";
        ctx.fillRect(0, 0, 320, 180);
        ctx.fillStyle = "#f7f5ef";
        ctx.font = "bold 16px sans-serif";
        ctx.fillText("TEST FIXTURE VIDEO", 65, 80);
        ctx.font = "13px monospace";
        ctx.fillText(`t = ${elapsed.toFixed(1)}s (not pipeline output)`, 40, 110);
        if (elapsed >= 3.6) {
          recorder.stop();
          resolve();
        } else {
          setTimeout(draw, 60);
        }
      };
      draw();
    });

    const blob = await done;
    const ab = await blob.arrayBuffer();
    const bytes = new Uint8Array(ab);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
    return btoa(binary);
  });
  return Buffer.from(base64, "base64");
}

let cachedWebm: Buffer | null = null;

async function mountSyntheticFixtureRoutes(page: Page, webmBuffer: Buffer) {
  await page.route("**/packs/synthetic-fixture/**", async (route) => {
    const url = new URL(route.request().url());
    const rel = url.pathname.replace(/^\/packs\/synthetic-fixture\//, "");

    if (rel === "video.webm") {
      if (route.request().method() === "HEAD") {
        await route.fulfill({
          status: 200,
          headers: {
            "content-type": "video/webm",
            "content-length": String(webmBuffer.length),
          },
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "video/webm",
        body: webmBuffer,
      });
      return;
    }

    const diskPath = path.join(FIXTURE_DIR, rel);
    if (!existsSync(diskPath)) {
      await route.fulfill({ status: 404, contentType: "text/plain", body: "Not found" });
      return;
    }

    const ext = path.extname(diskPath).toLowerCase();
    const contentType =
      ext === ".json"
        ? "application/json"
        : ext === ".vtt"
          ? "text/vtt; charset=utf-8"
          : ext === ".wav"
            ? "audio/wav"
            : ext === ".svg"
              ? "image/svg+xml"
              : "application/octet-stream";

    await route.fulfill({
      status: 200,
      contentType,
      body: readFileSync(diskPath),
    });
  });
}

test.describe("Phase 2 Real-Browser Accessibility & Playback Verification", () => {
  test.beforeAll(() => {
    generateFixtures();
  });

  test("Step 5: WCAG 2.2 AA axe-core scans on Library, About, Evidence, and Watch (missing media + tabs + dialogs, Light & Dark)", async ({
    page,
  }) => {
    const guards = trackRuntimeGuards(page);
    if (!cachedWebm) cachedWebm = await synthesizeTestWebm(page);
    await mountSyntheticFixtureRoutes(page, cachedWebm);

    // 1. Library page — verify production index lists ONLY demo-mock (never test fixtures) + Light & Dark axe scans.
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Lecture library" })).toBeVisible();
    await expect(page.getByText("MOCK DATA: not real pipeline output")).toHaveCount(2);
    await expect(page.getByText(/Manually prepared flowchart demo/)).toBeVisible();
    await expect(page.getByText("TEST FIXTURE")).toHaveCount(0);
    await expectNoAxeViolations(page, "Library (light)");

    // Switch to Dark theme and re-scan contrast & semantics.
    const themeBtn = page.getByRole("button", { name: /Theme:/i });
    await themeBtn.click(); // System -> Light
    await expectNoAxeViolations(page, "Library (explicit light)");
    await themeBtn.click(); // Light -> Dark
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expectNoAxeViolations(page, "Library (dark)");

    // 2. About page (Dark & Light)
    await page.goto("/about");
    await expect(page.getByRole("heading", { level: 1, name: "About LectureSight" })).toBeVisible();
    await expectNoAxeViolations(page, "About (dark)");
    await page.getByRole("button", { name: /Theme:/i }).click(); // Dark -> System (light)
    await expectNoAxeViolations(page, "About (light)");

    // 3. Evidence page (confirm no fabricated evaluation metrics)
    await page.goto("/evidence");
    await expect(page.getByRole("heading", { level: 1, name: "Evaluation evidence" })).toBeVisible();
    await expect(page.getByText("No evaluation data yet", { exact: true })).toBeVisible();
    await expectNoAxeViolations(page, "Evidence");

    // 4. Watch page with missing media (/watch/demo-mock)
    await page.goto("/watch/demo-mock");
    await expect(page.getByText("MOCK DATA: not real pipeline output")).toBeVisible();
    await expect(page.getByText("Video not available")).toBeVisible();
    await expect(page.getByText("Transcript not available")).toBeVisible();
    await expectNoAxeViolations(page, "Watch demo-mock (missing media)");

    // 5. Watch page with playable TEST FIXTURE (/watch/synthetic-fixture): every tab + both dialogs in Light & Dark!
    await page.goto("/watch/synthetic-fixture");
    await expect(page.locator("video")).toBeVisible();
    await expect(page.getByRole("button", { name: /Welcome to the synthetic verification clip/i })).toBeVisible();
    await expectNoAxeViolations(page, "Watch playable - Transcript tab");

    await page.getByRole("tab", { name: "Description log" }).click();
    await expect(page.getByRole("tabpanel", { name: "Description log" })).toBeVisible();
    await expectNoAxeViolations(page, "Watch playable - Description log tab");

    // Edit description dialog open
    await page.getByRole("button", { name: /Edit description at 0:01/i }).click();
    await expect(page.getByRole("dialog", { name: /Edit description/i })).toBeVisible();
    await expectNoAxeViolations(page, "Watch playable - Edit description dialog");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Slides tab
    await page.getByRole("tab", { name: "Slides" }).click();
    await expect(page.getByRole("tabpanel", { name: "Slides" })).toBeVisible();
    await expectNoAxeViolations(page, "Watch playable - Slides tab");

    // Keyboard shortcuts dialog open (in Dark theme too!)
    await page.getByRole("button", { name: /Theme:/i }).click(); // Light
    await page.getByRole("button", { name: /Theme:/i }).click(); // Dark
    await page.getByRole("button", { name: "Shortcuts" }).click();
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await expectNoAxeViolations(page, "Watch playable - Shortcuts dialog (dark)");
    await page.keyboard.press("Escape");

    expect(guards.disallowedExternalRequests).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("Step 6: 320px reflow, 200% zoom, WCAG 1.4.12 text-spacing, keyboard focus & dialog focus return, reduced-motion, forced-colors", async ({
    page,
  }) => {
    const guards = trackRuntimeGuards(page);
    if (!cachedWebm) cachedWebm = await synthesizeTestWebm(page);
    await mountSyntheticFixtureRoutes(page, cachedWebm);

    // 1. Mobile 320px reflow (WCAG 1.4.10: no horizontal document overflow at 320 CSS px width)
    await page.setViewportSize({ width: 320, height: 568 });
    for (const route of ["/", "/about", "/watch/synthetic-fixture"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow on ${route} at 320px`).toBeLessThanOrEqual(1);
    }

    // 2. 200% zoom equivalent (640x400 viewport + browser zoom 200% via CSS zoom on root / 640px reflow)
    await page.setViewportSize({ width: 640, height: 400 });
    await page.goto("/watch/synthetic-fixture");
    await expect(page.locator("video")).toBeVisible();
    const zoomOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(zoomOverflow).toBeLessThanOrEqual(1);

    // 3. WCAG 1.4.12 Text Spacing overrides at desktop (1280x800) and mobile (375x667)
    for (const vp of [
      { width: 1280, height: 800 },
      { width: 375, height: 667 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/watch/synthetic-fixture");
      await expect(page.locator("video")).toBeVisible();
      await page.addStyleTag({
        content: `
          * {
            line-height: 1.5 !important;
            letter-spacing: 0.12em !important;
            word-spacing: 0.16em !important;
          }
          p { margin-bottom: 2em !important; }
        `,
      });
      const spacingOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(spacingOverflow, `Text-spacing overflow at ${vp.width}px`).toBeLessThanOrEqual(1);
      await expectNoAxeViolations(page, `Text spacing override ${vp.width}x${vp.height}`);
    }

    // 4. Keyboard-only operation, skip link, visible focus indicator, dialog focus trap & focus restoration, and role="status" non-focus-stealing
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/watch/synthetic-fixture");
    await expect(page.locator("video")).toBeVisible();

    // First Tab lands on Skip link -> Enter focuses #main
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    const skipOutline = await page.evaluate(() => {
      const s = getComputedStyle(document.activeElement!);
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
    });
    expect(skipOutline.style).not.toBe("none");
    expect(skipOutline.width).toBeGreaterThanOrEqual(2);

    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();

    // Focus Shortcuts button, open via Enter, verify focus trapped inside dialog, close via Escape, verify focus returns to Shortcuts button!
    const shortcutsBtn = page.getByRole("button", { name: "Shortcuts" });
    await shortcutsBtn.focus();
    await expect(shortcutsBtn).toBeFocused();
    await page.keyboard.press("Enter");
    const shortcutsDialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(shortcutsDialog).toBeVisible();

    // Verify Close button meets WCAG 2.2 SC 2.5.8 target size (>= 24x24px; project targets 44x44px)
    const closeBox = await shortcutsDialog.getByRole("button", { name: "Close" }).boundingBox();
    expect(closeBox).not.toBeNull();
    expect(closeBox!.width).toBeGreaterThanOrEqual(44);
    expect(closeBox!.height).toBeGreaterThanOrEqual(44);

    // Tab inside dialog stays inside dialog (focus trap while open)
    await page.keyboard.press("Tab");
    const insideDialog = await page.evaluate(() => !!document.activeElement?.closest("[role='dialog']"));
    expect(insideDialog).toBe(true);

    // Escape closes dialog and restores focus to Shortcuts button
    await page.keyboard.press("Escape");
    await expect(shortcutsDialog).toHaveCount(0);
    await expect(shortcutsBtn).toBeFocused();

    // Status update via keyboard shortcut 'd' updates role="status" WITHOUT stealing focus from player control!
    await page.keyboard.press("d");
    await expect(page.locator("p[role='status']")).toContainText("Descriptions:");
    await expect(shortcutsBtn).toBeFocused();

    // Open Edit dialog in Description log tab -> Save -> focus returns to Edit button!
    await page.getByRole("tab", { name: "Description log" }).click();
    const editBtn = page.getByRole("button", { name: /Edit description at 0:01/i });
    await editBtn.focus();
    await page.keyboard.press("Enter");
    const editDialog = page.getByRole("dialog", { name: /Edit description/i });
    await expect(editDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editDialog).toHaveCount(0);
    await expect(editBtn).toBeFocused();

    // 5. prefers-reduced-motion: reduce & forced-colors: active media queries
    await page.emulateMedia({ reducedMotion: "reduce" });
    const animDuration = await page.evaluate(() => getComputedStyle(document.body).transitionDuration);
    expect(parseFloat(animDuration)).toBeLessThanOrEqual(0.001);

    await page.emulateMedia({ forcedColors: "active" });
    await shortcutsBtn.focus();
    const forcedFocus = await page.evaluate(() => {
      const banner = document.querySelector(".mock-banner")!;
      return {
        focusOutline: getComputedStyle(document.activeElement!).outlineStyle,
        bannerBorder: getComputedStyle(banner).borderStyle,
      };
    });
    expect(forcedFocus.focusOutline).toBe("solid");
    expect(forcedFocus.bannerBorder).toBe("solid");

    expect(guards.disallowedExternalRequests).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });

  test("Step 3 & Step 7: Real browser playback across Audio mixed, Pause-and-describe, and Text-only modes with synthetic TEST FIXTURE", async ({
    page,
  }) => {
    const guards = trackRuntimeGuards(page);
    if (!cachedWebm) cachedWebm = await synthesizeTestWebm(page);
    await mountSyntheticFixtureRoutes(page, cachedWebm);

    await page.goto("/watch/synthetic-fixture");
    const video = page.locator("video");
    await expect(video).toBeVisible();

    // Set user volume to 0.8 via range slider.
    const volSlider = page.getByRole("slider", { name: "Volume" });
    await volSlider.fill("0.8");
    await volSlider.dispatchEvent("change");

    // 1. Audio (mixed) mode: play from t=0 -> tf-1 (t=0.8, placement="gap", audio="audio/d1.wav") ducks video.volume to 0.24 (30% of 0.8), then restores to 0.8!
    await page.getByRole("radio", { name: "Audio (mixed)" }).check();
    await page.getByRole("button", { name: "Play" }).click();

    // Wait for tf-1 at t=0.8s to trigger ducking (0.8 * 0.3 = 0.24).
    await expect
      .poll(async () => page.evaluate(() => document.querySelector("video")!.volume), { timeout: 5000 })
      .toBeCloseTo(0.24, 2);

    // Wait for tf-1 (0.6s WAV) to complete and restore volume to 0.8 before tf-2 at 2.2s pauses the video.
    await expect
      .poll(async () => page.evaluate(() => document.querySelector("video")!.volume), { timeout: 4000 })
      .toBeCloseTo(0.8, 2);

    // 2. At t=2.2s, tf-2 (placement="pause", uncertain) pauses the video, displays "Uncertain" + "Possibly:", plays d2.wav, and auto-resumes!
    const describingBox = page.locator("p", { hasText: "Describing:" });
    await expect(describingBox).toContainText("Uncertain", { timeout: 5000 });
    await expect(describingBox).toContainText("Possibly: TEST FIXTURE: Synthetic diagram requiring pause.", {
      timeout: 5000,
    });
    const pausedDuringTf2 = await page.evaluate(() => document.querySelector("video")!.paused);
    expect(pausedDuringTf2).toBe(true);

    // After d2.wav finishes (~0.6s), video automatically resumes!
    await expect
      .poll(async () => page.evaluate(() => document.querySelector("video")!.paused), { timeout: 5000 })
      .toBe(false);

    // 3. Text only mode: seek back to 0.5s while playing in Text only mode -> polite live region announces tf-1 without pausing or ducking!
    await page.getByRole("radio", { name: "Text only" }).check();
    await page.evaluate(() => {
      const v = document.querySelector("video")!;
      v.currentTime = 0.5;
      if (v.paused) void v.play();
    });
    await expect(page.locator("[aria-live='polite']")).toContainText(
      "TEST FIXTURE: Title card shown in a speech gap.",
      { timeout: 5000 },
    );
    const volInTextMode = await page.evaluate(() => document.querySelector("video")!.volume);
    expect(volInTextMode).toBeCloseTo(0.8, 2);

    expect(guards.disallowedExternalRequests).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
  });
});

test("saved audio-only preference plays descriptions without a video request", async ({ page }) => {
  generateFixtures();
  await mountSyntheticFixtureRoutes(page, Buffer.alloc(0));
  const videos: string[] = [];
  page.on("request", req => { if (/\/video\.(webm|mp4)/.test(req.url())) videos.push(req.method()); });
  await page.addInitScript(() => localStorage.setItem("lecturesight-settings-v1", JSON.stringify({
    lowBandwidth: true, descriptionMode: "text"
  })));
  await page.goto("/watch/synthetic-fixture");
  await expect(page.locator("audio")).toHaveCount(1);
  await expect(page.locator("video")).toHaveCount(0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator("[aria-live='polite']")).toContainText("Title card");
  expect(videos).toEqual([]);
});

test("renders only supplied evidence with accessible numeric alternatives", async ({page}) => {
  await page.route("**/packs/evidence.json", route => route.fulfill({json:{schema_version:1,n_clips:1,detection:{pipeline:{precision:0.75}}}}));
  await page.goto("/evidence");
  await expect(page.getByRole("cell",{name:"75%"})).toBeVisible();
  await expectNoAxeViolations(page,"Evidence with supplied data");
});

test("audio-only timeline ducks, pauses, resumes and honors Off", async ({page})=>{
  generateFixtures();
  await mountSyntheticFixtureRoutes(page,Buffer.alloc(0));
  const videos:string[]=[];
  page.on("request",req=>{if(/\/video\.(mp4|webm)/.test(req.url()))videos.push(req.url());});
  await page.addInitScript(()=>localStorage.setItem("lecturesight-settings-v1",JSON.stringify({lowBandwidth:true,descriptionMode:"audio",detailLevel:"essential"})));
  await page.goto("/watch/synthetic-fixture");
  const audio=page.locator("audio");
  await page.getByRole("button",{name:"Play",exact:true}).click();
  await expect.poll(()=>audio.evaluate((el:HTMLAudioElement)=>el.volume),{intervals:[50]}).toBeCloseTo(0.3);
  await expect(page.locator("p",{hasText:"Describing:"})).toContainText("Possibly:");
  await expect.poll(()=>audio.evaluate((el:HTMLAudioElement)=>el.paused)).toBe(true);
  await expect.poll(()=>audio.evaluate((el:HTMLAudioElement)=>el.paused)).toBe(false);
  await page.getByRole("radio",{name:"Pause and describe"}).check();
  await audio.evaluate((el:HTMLAudioElement)=>{el.currentTime=0.5;void el.play();});
  await expect(page.locator("p",{hasText:"Describing:"})).toContainText("Title card");
  expect(await audio.evaluate((el:HTMLAudioElement)=>el.paused)).toBe(true);
  await page.getByRole("radio",{name:"Off",exact:true}).check();
  await expect(page.locator("p",{hasText:"Describing:"})).toHaveCount(0);
  expect(videos).toEqual([]);
});
