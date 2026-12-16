import { defineConfig } from "@playwright/test";
const port = process.env["LECTURESIGHT_PORT"] ?? "4180";
const baseURL = process.env["LECTURESIGHT_BASE_URL"] ?? `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: "./e2e-production",
  outputDir: "./playwright-report/production-results",
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL,
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  webServer: process.env["LECTURESIGHT_BASE_URL"]
    ? undefined
    : {
        command: "node .output/server/index.mjs",
        env: { PORT: port, HOST: "127.0.0.1" },
        url: baseURL,
        reuseExistingServer: process.env["LECTURESIGHT_REUSE_PREVIEW"] === "1",
      },
});
