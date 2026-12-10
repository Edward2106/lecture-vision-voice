import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e-production",
  outputDir: "./playwright-report/production-results",
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: "http://127.0.0.1:4180",
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  webServer: {
    command: "node .output/server/index.mjs",
    env: { PORT: "4180", HOST: "127.0.0.1" },
    url: "http://127.0.0.1:4180",
    reuseExistingServer: process.env["LECTURESIGHT_REUSE_PREVIEW"] === "1",
  },
});
