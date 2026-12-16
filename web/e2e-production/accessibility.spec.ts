import { test, expect, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

async function checkView(page: Page, label: string) {
  const issues = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    issues.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]),
    label,
  ).toEqual([]);
  const overflow = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('[role="dialog"]')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => [el.tagName, el.scrollWidth, el.clientWidth]),
  );
  expect(overflow, label).toEqual([]);
  const smallButtons = await page.getByRole("button").evaluateAll((buttons) =>
    buttons
      .filter((button) => {
        const box = button.getBoundingClientRect();
        return box.width < 24 || box.height < 24;
      })
      .map((button) => button.getAttribute("aria-label") ?? button.textContent),
  );
  expect(smallButtons, label).toEqual([]);
}

async function dialog(page: Page, opener: Locator, label: string) {
  await opener.click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  await checkView(page, label);
  for (const key of ["Shift+Tab", "Tab", "Tab"]) {
    await page.keyboard.press(key);
    await expect.poll(() => panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
}

for (const language of ["en", "vi"] as const)
  for (const theme of ["light", "dark"] as const) {
    test(`${language} ${theme}: routes and dialogs reflow with spacing, zoom and system preferences`, async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(180000);
      const t = JSON.parse(readFileSync("src/i18n/" + language + ".json", "utf8"));
      const external: string[] = [];
      context.on("request", (req) => {
        const url = new URL(req.url());
        if (
          ["https:", "http:"].includes(url.protocol) &&
          ![
            new URL(baseURL!).origin,
            "https://fonts.googleapis.com",
            "https://fonts.gstatic.com",
          ].includes(url.origin)
        )
          external.push(url.origin);
      });
      await context.route("**/packs/evidence.json", (route) =>
        route.fulfill({
          json: {
            schema_version: 1,
            n_clips: 1,
            n_gold_items: 2,
            detection: { pipeline: { precision: 0.75 } },
            gap_fit_rate: 0,
          },
        }),
      );
      await page.addInitScript(
        (values) => localStorage.setItem("lecturesight-settings-v1", JSON.stringify(values)),
        { language, theme, lowBandwidth: true },
      );
      for (const zoom of [1, 2]) {
        await page.setViewportSize({ width: 320 * zoom, height: 800 });
        await page.emulateMedia({
          reducedMotion: "reduce",
          forcedColors: zoom === 2 ? "active" : "none",
        });
        for (const path of ["/", "/about", "/evidence", "/watch/demo-mock"]) {
          await page.goto(path);
          await expect(page.locator("html")).toHaveAttribute("lang", language);
          await page.addStyleTag({
            content: `html{zoom:${zoom}} *{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}`,
          });
          await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
          if (path === "/evidence") {
            await expect(page.getByRole("table")).toHaveCount(3);
            await expect(page.getByRole("heading", { name: /AI-assisted/ })).toBeVisible();
          }
          if (path.startsWith("/watch"))
            await expect(
              page.getByText("MOCK DATA: not real pipeline output", { exact: true }),
            ).toBeVisible();
          await checkView(page, path + " zoom " + zoom);
          if (path === "/")
            await dialog(
              page,
              page.getByRole("button", { name: t["prefs.openSettings"], exact: true }),
              "settings",
            );
          if (path.startsWith("/watch")) {
            await dialog(
              page,
              page.getByRole("button", { name: t["player.shortcuts"], exact: true }),
              "shortcuts",
            );
            await page.getByRole("tab", { name: t["player.tab.log"] }).click();
            const edit = page.getByRole("button", {
              name: t["player.editAria"].replace("{time}", "0:43"),
              exact: true,
            });
            await dialog(page, edit, "edit description");
          }
        }
      }
      expect(external).toEqual([]);
    });
  }
