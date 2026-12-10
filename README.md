# LectureSight

LectureSight is an accessible lecture player for blind and low-vision students. When a lecturer points to a chart, equation or slide without explaining it aloud, the player can insert a prepared description in a speech gap or pause the lecture to describe the visual.

## Architecture and features

An external, offline pipeline produces a lecture pack. TanStack Start and Nitro serve the React application. The browser loads and validates static pack files with TanStack Query, synchronizes descriptions and captions against the native media timeline, and stores preferences and edits on the device. The project uses TypeScript, Vite, Tailwind CSS, Radix/shadcn components and a Bun lockfile.

| Route | What to try |
| --- | --- |
| `/` | Browse packs with titles, licenses, durations and mock-data warnings. |
| `/watch/<id>` | Use keyboard controls, transcript cues, slide OCR, description log, local edits and JSON export. Open Shortcuts to discover the player commands. |
| `/evidence` | Read the offline evaluation and its limitations when the authors supply results. |
| `/about` | Read credits, the AI-use disclosure and accessibility limitations. |

The description engine supports Off, Audio (mixed), Pause and describe, and Text only. It schedules descriptions by playback time and priority, ducks lecture volume where appropriate, cancels the queue on seeks, and labels uncertain descriptions. Missing recordings can use an available on-device speech voice. Text announcements cover devices without a local voice.

## Install, run and test

Use Bun to install from `bun.lock` and Node compatible with the installed Vite and Vitest versions. This checkout was tested with Node 26.14.0. Chromium is required for browser tests. From the repository root:

```powershell
bun install --frozen-lockfile
node ./node_modules/@playwright/test/cli.js install chromium
node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 4173 --strictPort
```

Open http://127.0.0.1:4173. Development mode leaves the production service worker disabled. Direct Node commands work on Windows installations that block executable shims.

Build the default production target with `node ./node_modules/vite/bin/vite.js build`. To preview production locally with SSR and service workers, build the Nitro Node target in PowerShell:

```powershell
$env:NITRO_PRESET = 'node-server'
node ./node_modules/vite/bin/vite.js build
$env:HOST = '127.0.0.1'
$env:PORT = '4180'
node .output/server/index.mjs
```

Open http://127.0.0.1:4180. A new PowerShell session restores the default preset. The application requires a secure context (HTTPS or localhost) for offline storage.

```powershell
node ./node_modules/vitest/vitest.mjs run
node ./node_modules/typescript/bin/tsc --noEmit
node ./node_modules/@playwright/test/cli.js test
# After the Node production build, with port 4180 free
node ./node_modules/@playwright/test/cli.js test -c playwright.production.config.ts
```

When your own verified Node preview is running on 4180, set `$env:LECTURESIGHT_REUSE_PREVIEW='1'` for the last command. Browser tests generate isolated fixtures under `test-fixtures/`. Chromium generates a test video when needed. The fixture generator can also use FFmpeg when available.

## Add an offline-pipeline pack

1. Create a folder named with letters, digits, underscores or hyphens under `public/packs/`. Use the same ID in the manifest and library index.
2. Add the actual licensed lecture media, captions, slide thumbnails and available description recordings. Use pack-relative paths. The parser rejects absolute URLs, traversal, backslashes, query strings, fragments and percent-encoded paths.
3. Write the manifest and add an entry `{"id":"your-pack-id"}` to the `packs` array in `index.json`. Set `lecture.mock` to false only for actual pipeline output. Verify timing, captions, labels, licensing and all media in the player before presenting it.

```text
public/packs/
  index.json
  evidence.json                 optional, supplied by evaluation authors
  <id>/
    manifest.json
    captions.vtt
    video.mp4
    lecture-audio.wav           optional
    slides/                     image files referenced by the manifest
    audio/                      description recordings
```

The following is the manifest schema in TypeScript notation. Times and durations are in seconds.

```ts
{
  lecture: { id: string, title: string, lang: string, duration_s: number, license: string, mock: boolean },
  files: { video: string, captions: string, audio?: string | null },
  sizes?: { video_bytes?: number, audio_bytes?: number, captions_bytes?: number, descriptions_audio_bytes?: number },
  descriptions: Array<{
    id: string, t: number, text: string, audio: string | null, duration_s: number,
    placement: "gap" | "pause", priority: 1 | 2, source: "ocr" | "vlm" | "human_edit",
    grounded_score: number, confidence_label: "high" | "uncertain"
  }>,
  slides: Array<{ t: number, thumb: string, ocr_text: string }>
}
```

Priority 1 is essential. Use null for an absent description recording. The parser accepts finite grounded scores from 0 to 1. The app never presents this field as measured performance. Optional byte sizes must be finite and positive. Invalid optional values are ignored individually. Missing resources and SPA fallback pages produce notices. A missing thumbnail or OCR field can leave a slide with only its other content.

## Evidence data

Supply actual evaluation output at `public/packs/evidence.json`. The repository ships without results. Version 1 uses the following fields:

```ts
{
  schema_version: 1,
  generated_at?: string,
  n_clips: number, n_gold_items: number,
  detection: {
    pipeline: { precision: number, recall: number, f1: number },
    baseline: { name?: string, precision: number, recall: number, f1: number }
  },
  grounding_rate: number, gap_fit_rate: number,
  qa_proxy: { with_descriptions: number, without_descriptions: number,
              n_questions?: number, judge?: string },
  notes?: string
}
```

Rates must be finite numbers in [0, 1]. Counts must be non-negative safe integers. Missing or invalid values are shown as unavailable. Valid sibling values survive. Unsupported versions, malformed JSON and records with no usable metric or scope count produce an invalid-data message. A 404 or SPA HTML fallback shows “No evaluation data yet” or “Chưa có dữ liệu đánh giá”. Captioned tables give the values represented by the bars. Gold annotations are needed to evaluate detection. A QA proxy cannot establish student learning outcomes.

## Preferences, low bandwidth and offline operation

Settings in the header and player control description mode, detail, speech rate, caption size, font, theme, reduced motion, audio-only playback and interface language. `lecturesight-settings-v1` stores validated fields in localStorage and migrates legacy preferences. A pre-paint script applies appearance preferences. Per-pack corrections use `lecturesight-edits:<id>`. Resetting preferences and removing an offline copy are separate actions. English and Vietnamese UI dictionaries support interpolation and plurals. Lecture content stays in its source language. Vietnamese UI strings still need human language review.

Low-bandwidth mode uses a separate native audio element. It skips video probes and downloads, and synchronizes the last slide at or before the playhead. Switching restores playback state after metadata arrives. With missing audio, the text panels and an explicit switch-back action remain available. The estimated lecture-media difference and percentage appear only when both sizes are usable and the video is larger.

Production registers a versioned service worker. Opening a pack saves its manifest, captions, supplied slide images, description recordings and separate lecture audio in browser Cache Storage. Watch the offline status before disconnecting. A partial copy can still contain useful material. The remove button deletes the pack copy and turns off automatic saving for that pack until you choose to save again. Full video stays online. Cached audio supports byte-range playback. Storage quota, browser eviction, absent files and private browsing can limit availability.

The worker caches the local app shell and visited navigation responses. Keep the page open until saving finishes on the first visit. External Google Fonts use normal browser loading with local fallbacks offline. An available worker update offers a reload action so the student can choose when to interrupt playback.

To install, open the production site in a browser with PWA support and choose its install or Add to Home Screen action when available. Launch the installed app, open a lecture while connected and check its offline status before disconnecting.

## Accessibility, demonstration and verification

Use the skip link, visible focus indicators, caption controls, tab panels, accessible dialogs, theme choices, reduced motion and forced colors. Begin a demonstration at the library, open the demo lecture, review its descriptions and slides, switch language, then open Settings. The checked-in demo intentionally lacks playable lecture media. Its warning reads **MOCK DATA: not real pipeline output**. Use the isolated browser suite to demonstrate timed playback and offline audio until a real pack is available.

AI coding assistants contributed to development. Description generation, when used, happens outside this application. Runtime functionality uses static resources, browser media and local speech. There are no AI API calls, accounts, databases, analytics or application secrets.

Automated verification includes Vitest, TypeScript, production builds, Chromium playback and offline reloads, network inspection, axe-core, keyboard and layout checks. See the [Phase 2 report](docs/phase2-verification-report.md) and [Phase 3 report](docs/phase3-verification-report.md) for the precise scope, results and remaining manual checks. Real screen-reader testing, real lecture-media validation, a student user study and real-device installation require separate verification. No WCAG conformance claim is made.
