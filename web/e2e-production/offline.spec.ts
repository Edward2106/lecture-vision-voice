import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { generateFixtures } from "../scripts/generate-test-fixtures.mjs";

test("production worker serves saved audio, ranges and hydrated pack after disconnection", async ({
  page,
  context,
}) => {
  const { outDir } = generateFixtures();
  const videos: string[] = [];
  context.on("request", (req) => {
    if (/\/video\.(mp4|webm)/.test(req.url())) videos.push(req.method());
  });
  await context.route("**/packs/synthetic-fixture/**", async (route) => {
    const rel = new URL(route.request().url()).pathname.split("/").slice(3).join("/");
    const mime: Record<string, string> = {
      ".json": "application/json",
      ".wav": "audio/wav",
      ".vtt": "text/vtt",
      ".svg": "image/svg+xml",
    };
    const file = path.join(outDir, rel);
    await route.fulfill({ contentType: mime[path.extname(file)], body: await readFile(file) });
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "lecturesight-settings-v1",
      JSON.stringify({ lowBandwidth: true, descriptionMode: "off" }),
    ),
  );
  await page.goto("/watch/synthetic-fixture");
  await expect(
    page.getByText("Available offline (text, slides, and available audio)."),
  ).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.unroute("**/packs/synthetic-fixture/**");
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByText("Available offline (text, slides, and available audio)."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime))
    .toBeGreaterThan(0.2);
  const ranges = await page.evaluate(async () => {
    const url = "/packs/synthetic-fixture/lecture-audio.wav";
    const results = [];
    for (const range of ["bytes=0-3", "bytes=-4", "bytes=999999999-"]) {
      const res = await fetch(url, { headers: { Range: range } });
      results.push([res.status, (await res.arrayBuffer()).byteLength]);
    }
    return results;
  });
  expect(ranges).toEqual([
    [206, 4],
    [206, 4],
    [416, 0],
  ]);
  await page.getByRole("button", { name: "Remove offline copy" }).click();
  await expect(page.getByText("Not saved for offline use.")).toBeVisible();
  expect(await page.evaluate(() => caches.has("lecturesight-pack-v1-synthetic-fixture"))).toBe(
    false,
  );
  expect(videos).toEqual([]);
});

test("missing media yields partial status and the cached library opens offline", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.goto("/watch/demo-mock");
  await expect(page.getByText(/Partially available offline/)).toBeVisible();
  await context.setOffline(true);
  await page.goto("/");
  await expect(page.getByText(/Introduction to Linear Regression/)).toBeVisible();
});
