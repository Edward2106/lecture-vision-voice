# Production deployment

Live application: https://lecturesight.ngocky-2601.workers.dev
Public source: https://github.com/Edward2106/lecture-vision-voice
Production branch: `main`. The authorized free Cloudflare Workers deployment uses the existing TanStack Start/Nitro `cloudflare-module` adapter, not a static-only upload. No runtime AI, credentials, authentication or telemetry were added. No service was purchased.

Run from the repository root in PowerShell, with Node dependencies already installed under `web/`:

```powershell
git switch main
git pull --ff-only
Set-Location web
Remove-Item Env:NITRO_PRESET -ErrorAction SilentlyContinue
npm.cmd run build
npm.cmd exec --yes --package wrangler -- wrangler whoami
npm.cmd exec --yes --package wrangler -- wrangler deploy --config .output/server/wrangler.json --name lecturesight --compatibility-date 2026-12-01
```

Use the existing Cloudflare OAuth account. If signed out, run `wrangler login`; no key belongs in Git or browser code. The explicit compatibility date avoids a generated date ahead of Cloudflare's accepted date. Do not hand-edit the generated Wrangler file. Worker name is `lecturesight`; its only application binding is the generated `ASSETS`. The complete `.output/server` and `.output/public` build is required. No external AI API or secret is required. Workers free-tier limits apply; never upgrade or purchase automatically.

Verified live: Library, About, Evidence and manual Watch return HTTPS 200; video, captions, slides, narration and description WAV files return correct media types. Pause-and-describe resumes playback. At 375×812, the four pages have no horizontal overflow and no violations detected by the tested axe rules (not WCAG certification). Settings change English/Vietnamese. Low-bandwidth mode makes zero video requests and loads the audio track. Saving text/audio followed by an offline reload succeeds with an active same-origin service worker. Research packs remain excluded by the build guard.

Deployment version: `f53f44b5-5925-4aa0-b481-db7e3534fa03`, built from merge `40fb44a`. Local evidence: `runs/github-release/deploy.log`, `live-results.json`, `live-offline-results.json`. Only documentation changed after this deployment. Use the original manually prepared demonstration for recording; it is not AI pipeline output.

For a separate local Node preview, set `NITRO_PRESET=node-server`, build, then run `node .output/server/index.mjs`. Remove that variable before deploying Cloudflare.
