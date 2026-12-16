import { test, expect } from "@playwright/test";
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
test("production local import survives offline reload; branding and install assets are original", async ({
  page,
  context,
}) => {
  const changes: string[] = [];
  context.on("request", (r) => {
    if (!["GET", "HEAD"].includes(r.method())) changes.push(r.url());
  });
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByText("Introduction to Linear Regression", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Import Lecture Pack (.zip)", exact: true }),
  ).toBeVisible();
  const data = files();
  const manifest = JSON.parse(new TextDecoder().decode(data["manifest.json"]));
  manifest.lecture.id = "production-local-fixture";
  manifest.lecture.title = "LOCAL ORIGINAL DEMO TEST";
  data["manifest.json"] = strToU8(JSON.stringify(manifest));
  await page
    .getByLabel("Lecture pack ZIP file", { exact: true })
    .setInputFiles({
      name: "synthetic-original.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(zipSync(data, { level: 0 })),
    });
  await page.getByText("Lecture imported. Open it below.").waitFor();
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "LOCAL ORIGINAL DEMO TEST" }) });
  await card.getByRole("link", { name: "Open lecture", exact: true }).click();
  await expect(page.locator("video")).toHaveAttribute("src", /^blob:/);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.3);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  await page
    .getByRole("switch", { name: "Low-bandwidth mode (audio and slides only)", exact: true })
    .check();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.locator("audio").first()).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          !!(await (
            await caches.open(
              (await caches.keys()).find((k) => k.startsWith("lecturesight-shell-"))!,
            )
          ).match(location.pathname)),
      ),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "LOCAL ORIGINAL DEMO TEST" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() =>
      page
        .locator("audio")
        .first()
        .evaluate((a: HTMLAudioElement) => a.currentTime),
    )
    .toBeGreaterThan(0.3);
  await context.setOffline(false);
  const packNames = await page.evaluate(async () => {
    const r = await fetch("/packs/index.json");
    return (await r.json()).packs.map((p: { id: string }) => p.id);
  });
  expect(packNames).toContain("manual-flowchart-demo");
  expect(packNames.every((id: string) => !id.startsWith("local-"))).toBe(true);
  const pwa = await (await context.request.get("/manifest.webmanifest")).json();
  expect(pwa.name).toBe("LectureSight");
  for (const icon of pwa.icons) {
    const r = await context.request.get(icon.src);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("image/png");
  }
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute(
    "href",
    "/favicon.svg",
  );
  expect((await context.request.get("/favicon.svg")).status()).toBe(200);
  expect(changes).toEqual([]);
  const allKeys = await page.evaluate(() => caches.keys());
  expect(allKeys.filter((k) => k.includes("local-"))).toEqual([]);
});
