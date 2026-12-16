// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { checkPublicPackAssets } from "./scripts/private-pack-guard";

export default defineConfig({
  vite: {
    plugins: [
      {
        name: "lecturesight-offline-shell",
        apply: "build",
        configResolved(config) {
          if (config.publicDir) checkPublicPackAssets(config.publicDir);
        },
        generateBundle(_, bundle) {
          if (this.environment.name !== "client") return;
          const assets = Object.keys(bundle)
            .filter((name) => /\.(js|css)$/.test(name))
            .map((name) => "/" + name);
          const publicAssets = [
            "/manifest.webmanifest",
            "/favicon.svg", "/favicon.ico", "/favicon-16x16.png", "/favicon-32x32.png", "/apple-touch-icon.png",
            ...["192", "512", "maskable"].map((id) => "/icons/lecture-" + id + ".png"),
          ];
          assets.push(...publicAssets);
          const worker = readFileSync("scripts/offline-worker.js", "utf8").replace(
            "__SHELL_ASSETS__",
            JSON.stringify(assets),
          );
          const digest = createHash("sha256").update(worker);
          for (const file of publicAssets) digest.update(readFileSync("public" + file));
          const version = digest.digest("hex").slice(0, 16);
          this.emitFile({
            type: "asset",
            fileName: "sw.js",
            source: worker.replace("__SHELL_CACHE__", "lecturesight-shell-" + version),
          });
        },
      },
    ],
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
