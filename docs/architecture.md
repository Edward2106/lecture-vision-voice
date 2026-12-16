# LectureSight Architecture

LectureSight splits AI-assisted description generation from student playback across a hard offline boundary so the student-facing application remains fast, private, deterministic, and offline-capable.

```mermaid
flowchart LR
  subgraph Offline["1. Offline Pipeline (Python / Google Colab)"]
    V["Lecture Video"] --> ASR["Speech Transcription (WebVTT)"]
    V --> S["Slide Keyframes & OCR"]
    ASR --> G["Visual-Gap Detection & Grounded Description Drafts"]
    S --> G
    G --> TTS["Description Audio Clips + Optional Audio-Only Track"]
  end

  subgraph Pack["2. Prepared pack (ZIP or built-in assets)"]
    M["manifest.json"]
    C["captions.vtt"]
    DA["audio/*.mp3 or *.wav"]
    SL["slides/*"]
    LA["lecture-audio.* (optional)"]
  end

  subgraph Player["3. Static/SSR Web Player (web/ — Zero Runtime AI)"]
    I["Local ZIP validation → IndexedDB → Blob URLs"]
    L["Pack Validator & TanStack Query"]
    E["Scheduler & Description Engine"]
    UI["Video / Audio-Only Player + Transcript + Log + Slides"]
    SW["Service Worker, Cache Storage & localStorage"]
  end

  TTS --> Pack
  ASR --> C
  S --> SL
  G --> M
  Pack --> I
  I --> L
  Pack --> L
  L --> E
  E --> UI
  SW <--> L
  SW <--> UI
```

---

## Key Architectural Invariants

1. **No runtime AI, upload backend or telemetry:** `web/` never calls LLM, VLM, OCR, ASR, or cloud TTS endpoints. Runtime external HTTP requests are restricted strictly to Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`), verified in automated Chromium network-guard tests.
2. **Untrusted pack validation (`web/src/lib/packs.ts`):** Every fetched JSON/VTT/media response rejects SPA HTML fallbacks (`text/html`) and confines relative asset paths inside `/packs/<id>/` (rejecting absolute URLs, `..` traversal, backslashes, query strings, fragments, and percent-encoded paths).
3. **Deterministic timeline scheduling (`web/src/lib/scheduler.ts`, `web/src/hooks/useDescriptionEngine.ts`):**
   - Descriptions fire monotonically across `timeupdate` ticks, sorted by `(t, priority, id)`, with authoritative `seeking` / `seeked` cursor resets and `MAX_TICK_GAP_S = 5` headroom for `2×` playback in background-throttled tabs.
   - Four playback modes: **Off**, **Audio (mixed)** (ducks lecture volume to `30%`), **Pause and describe** (pauses lecture media across single or consecutive pause items and auto-resumes unless the user manually paused or sought), and **Text only** (`aria-live="polite"` banner).
   - Multi-tier audio fallback: pre-recorded clip → local-only Web Speech (`voice.localService === true`, waiting up to `500 ms` for `voiceschanged`) → polite `aria-live` text announcement.
4. **Low-bandwidth audio-only mode (`web/src/lib/low-bandwidth.ts`):** Reads the saved preference before mount so zero video `HEAD` or media requests occur when audio-only mode is active, synchronizing the most recent slide (`slide.t <= currentTime`) alongside `<audio>` playback.
5. **Offline PWA caching (`web/scripts/offline-worker.js`, `web/src/lib/offline.ts`):** A build-hashed service worker caches the application shell separately from per-pack Cache Storage (`manifest.json`, `captions.vtt`, slide thumbnails, description audio clips, and optional audio-only lecture tracks, supporting HTTP `206` byte-range requests while excluding full lecture `.mp4` videos).
6. **Modular Python offline pipeline (`pipeline/`, `eval/`, `notebooks/`):** Implemented as a dependency-injected Python package where heavy models (`faster-whisper`, `PaddleOCR`/`Tesseract`, `Qwen/Qwen2.5-3B-Instruct`, optional `Qwen/Qwen2-VL-2B-Instruct`, `Piper TTS`) sit behind protocols with SHA-256 disk caching and strict Draft 2020-12 JSON Schema validation ([pipeline/schemas.py](../pipeline/schemas.py)) cross-checked against the TypeScript parsers in [web/src/test/pipeline-compat.test.ts](../web/src/test/pipeline-compat.test.ts). See [pipeline.md](pipeline.md) for the stage-by-stage specification.

## Local lecture packs

Built-ins are static files. ZIP imports use a dedicated bounded Worker, reuse manifest/VTT validation and store accepted assets atomically in IndexedDB. Local UUID routes cannot override built-in IDs. The existing player resolves imported assets through lazy Blob URLs and revokes them on unmount. It does not resolve or request video in audio-only mode. Original manifest and attribution metadata are retained; private media is never copied to public pack caches or uploaded.

The complete manual demo is the primary built-in; the incomplete development fixture remains directly accessible for tests. Detailed limits, error handling and storage behavior are in the [import guide](reports/LOCAL_LECTURE_IMPORT.md).

## Development and deployment

The web lockfile is `web/bun.lock`. From `web/`, install with `npm exec --yes --package bun -- bun install --frozen-lockfile`, then use the existing `npm run dev`, `npm test`, `npx tsc --noEmit` and `npm run build` scripts. Python regression dependencies are in `pipeline/requirements-dev.txt`; run `python -m pytest` from the repository root in the existing virtual environment. FFmpeg on PATH enables the media integration case.

For a local production/PWA preview in PowerShell, run from `web/`:

```powershell
$env:NITRO_PRESET = 'node-server'
npm.cmd run build
$env:HOST = '127.0.0.1'
$env:PORT = '4180'
node .output/server/index.mjs
```

Open http://127.0.0.1:4180 with that port free. Browser tests require Chromium (`npx playwright install chromium`); run `npx playwright test` for development and, after the Node build, `npx playwright test -c playwright.production.config.ts` for production/PWA. The production test config also supports `LECTURESIGHT_PORT` and `LECTURESIGHT_BASE_URL`.

The deployed application uses the existing Nitro `cloudflare-module` preset and Worker `lecturesight` at https://lecturesight.ngocky-2601.workers.dev. It includes the SSR server and generated static assets; do not deploy only `.output/public`. From `web/`, with the existing Cloudflare account authenticated:

```powershell
Remove-Item Env:NITRO_PRESET -ErrorAction SilentlyContinue
npm.cmd run build
npm.cmd exec --yes --package wrangler -- wrangler deploy --config .output/server/wrangler.json --name lecturesight --compatibility-date 2026-12-01
```

No runtime AI secret is required. Keep private packs and weights excluded. The latest feature deployment was version `934a69ec-b18f-49cf-ac76-348a22d9a11d` from main `2ccb01e`; its import/offline and accessibility checks passed on the live host. [Earlier deployment evidence](reports/DEPLOYMENT_GUIDE.md) remains a historical checkpoint. Documentation-only cleanup does not require replacing that deployment.
