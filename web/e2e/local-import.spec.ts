import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { zipSync, strToU8 } from "fflate";
import { readFileSync, readdirSync, statSync } from "node:fs";

function files(
  root = "public/packs/manual-flowchart-demo",
  prefix = "",
): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(root)) {
    if (statSync(root + "/" + name).isDirectory())
      Object.assign(out, files(root + "/" + name, prefix + name + "/"));
    else out[prefix + name] = new Uint8Array(readFileSync(root + "/" + name));
  }
  return out;
}
export function syntheticZip(folder = false) {
  const data = files();
  const manifest = JSON.parse(new TextDecoder().decode(data["manifest.json"]));
  manifest.lecture.id = "synthetic-local-test";
  manifest.lecture.title = "LOCAL SYNTHETIC IMPORT TEST";
  manifest.transcript_segments = [
    { start: 0, end: 6, slide_index: 0, highlighted_terms: ["LectureSight"] },
  ];
  data["manifest.json"] = strToU8(JSON.stringify(manifest));
  return Buffer.from(
    zipSync(
      folder ? Object.fromEntries(Object.entries(data).map(([k, v]) => ["lesson/" + k, v])) : data,
      { level: 0 },
    ),
  );
}
const fixture = { name: "synthetic-test.zip", mimeType: "application/zip", buffer: syntheticZip() };
test("local ZIP import, playback, native captions, descriptions, persistence, duplicate and deletion", async ({
  page,
}) => {
  const uploads: string[] = [];
  page.on("request", (r) => {
    if (!["GET", "HEAD"].includes(r.method())) uploads.push(r.url());
  });
  await page.goto("/");
  await expect(page.getByText("Introduction to Linear Regression", { exact: true })).toHaveCount(0);
  await expect(page.getByText("No local lectures yet.", { exact: false })).toBeVisible();
  const input = page.getByLabel("Lecture pack ZIP file", { exact: true });
  await input.focus();
  await expect(input).toBeFocused();
  await input.setInputFiles(fixture);
  await expect(page.getByText("Lecture imported. Open it below.")).toBeVisible();
  await expect(input).toBeFocused();
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "LOCAL SYNTHETIC IMPORT TEST" }) });
  await card.getByRole("link", { name: "Open lecture", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "LOCAL SYNTHETIC IMPORT TEST" }),
  ).toBeVisible();
  const localUrl = page.url();
  const video = page.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(2);
  expect(await video.getAttribute("src")).toMatch(/^blob:/);
  expect(await page.locator("track").getAttribute("src")).toMatch(/^blob:/);
  await page.getByRole("radio", { name: "Pause and describe", exact: true }).check();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.3);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.cues?.length))
    .toBe(8);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused), { timeout: 12000 })
    .toBe(true);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused), { timeout: 15000 })
    .toBe(true);
  await page.getByRole("radio", { name: "Off", exact: true }).check();
  await page.getByRole("tab", { name: "Slides", exact: true }).click();
  await expect(page.getByRole("tabpanel").locator("img").first()).toBeVisible();
  expect(await page.getByRole("tabpanel").locator("img").first().getAttribute("src")).toMatch(
    /^blob:/,
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "LOCAL SYNTHETIC IMPORT TEST" }),
  ).toBeVisible();
  await expect(page.locator("video")).toHaveAttribute("src", /^blob:/);
  await page.goto("/");
  await input.setInputFiles(fixture);
  await expect(page.getByRole("alert")).toContainText("already imported");
  const remove = page.getByRole("button", {
    name: "Remove LOCAL SYNTHETIC IMPORT TEST",
    exact: true,
  });
  await remove.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(remove).toBeFocused();
  await remove.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Remove Lecture", exact: true })
    .click();
  await expect(page.getByText("Lecture removed from browser storage.")).toBeVisible();
  await expect(input).toBeFocused();
  await page.goto(localUrl);
  await expect(page.getByText("Local lecture not found in this browser.")).toBeVisible();
  expect(uploads).toEqual([]);
});
test("invalid archives announce errors; mobile, languages, dark/forced colors and branding remain accessible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const input = page.getByLabel("Lecture pack ZIP file", { exact: true });
  await input.setInputFiles({
    name: "broken.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("broken"),
  });
  await expect(page.getByRole("alert")).toContainText("not a supported");
  await expect(input).toBeFocused();
  for (const color of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: color, reducedMotion: "reduce" });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
  }
  await page.emulateMedia({ forcedColors: "active" });
  await expect(page.locator("header svg[aria-hidden=true]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  await page.getByRole("radio", { name: "Tiếng Việt", exact: true }).check();
  await expect(page.getByRole("dialog", { name: "Cài đặt", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Tệp ZIP gói bài giảng", { exact: true })).toBeVisible();
  await expect(page).toHaveTitle("LectureSight");
  expect(await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute("href")).toBe(
    "/favicon.svg",
  );
  expect(await page.locator("header svg").getAttribute("aria-hidden")).toBe("true");
});
test("local audio-only playback never requests video or uploads assets", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "lecturesight-settings-v1",
      JSON.stringify({ version: 1, lowBandwidth: true, descriptionMode: "off" }),
    ),
  );
  await page.goto("/");
  await page
    .getByLabel("Lecture pack ZIP file", { exact: true })
    .setInputFiles({ ...fixture, buffer: syntheticZip(true) });
  await page.getByText("Lecture imported. Open it below.").waitFor();
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "LOCAL SYNTHETIC IMPORT TEST" }) });
  await card.getByRole("link", { name: "Open lecture", exact: true }).click();
  await expect(page.locator("audio").first()).toHaveAttribute("src", /^blob:/);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() =>
      page
        .locator("audio")
        .first()
        .evaluate((a: HTMLAudioElement) => a.currentTime),
    )
    .toBeGreaterThan(0.2);
  expect(await page.locator("video").count()).toBe(0);
  expect(requests.filter((x) => x.includes("video.mp4") || x.includes("/packs/local-"))).toEqual(
    [],
  );
});
