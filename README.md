# LectureSight

**An accessible, offline-capable lecture player that fills unspoken visual gaps—slides, equations, and charts—for blind and low-vision students.**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![CI](https://github.com/Edward2106/lecture-vision-voice/actions/workflows/ci.yml/badge.svg)](.github/workflows/ci.yml)

**[Live application](https://lecturesight.ngocky-2601.workers.dev) · [Manual demonstration](https://lecturesight.ngocky-2601.workers.dev/watch/manual-flowchart-demo) · [Public source](https://github.com/Edward2106/lecture-vision-voice)**

The public playable example is manually prepared from original slides and synthetic narration, visibly marked as mock data. Real inference research packs remain private.

---

## Import your lecture packs

Choose **Import Lecture Pack (.zip)** in the Library. Prepared pipeline packs stay on this browser/device, with no uploads, backend or runtime AI. Open, play and remove them under My Lectures. See the [local import guide and limits](docs/LOCAL_LECTURE_IMPORT.md). The complete manual demonstration is the primary built-in example; the incomplete `demo-mock` remains directly accessible only for development verification.

The original LectureSight ear-and-sound-waves icon now appears in the header, browser favicon, Apple/PWA icons and social preview. Historical AI-use disclosure remains below.

## Table of Contents

1. [The Problem](#the-problem)
2. [What LectureSight Does](#what-lecturesight-does)
3. [Key Features](#key-features)
4. [How It Works](#how-it-works)
5. [Repository Structure](#repository-structure)
6. [Quick Start (Web App)](#quick-start-web-app)
7. [Running the Offline Pipeline (Google Colab)](#running-the-offline-pipeline-google-colab)
8. [Pack & Evidence Schemas](#pack--evidence-schemas)
9. [Evaluation Methodology](#evaluation-methodology)
10. [Accessibility](#accessibility)
11. [Privacy & Security](#privacy--security)
12. [Limitations & Known Issues](#limitations--known-issues)
13. [Hackathon Context & Demo Guide](#hackathon-context--demo-guide)
14. [AI-Use Disclosure](#ai-use-disclosure)
15. [License & Credits](#license--credits)
16. [Acknowledgements](#acknowledgements)

---

## The Problem

In recorded STEM and university lectures, instructors routinely refer to visual material without reading it aloud—saying *"as you can see here"*, *"plugging this into the second term"*, or *"notice where the curve flattens"* while gesturing at a slide, equation, or plot. Students who are blind or have low vision hear the spoken transcript while losing the visual referent needed to follow the argument.

---

## What LectureSight Does

Commercial and assistive AI tools already exist that describe an entire screen or image on demand, or generate full-video audio description tracks. Rather than reading every slide from top to bottom or running live cloud inference while a student listens, LectureSight explores an **evaluated, gap-targeted offline design**:

1. **Targets unspoken visual gaps:** An offline pipeline compares what the lecturer says against what appears on screen and drafts concise descriptions only where visual information is referenced or essential to comprehension.
2. **Fits the lecture timeline:** Short descriptions (`placement: "gap"`) play inside natural speech pauses while ducking lecture audio to 30%, whereas denser equations or chart explanations (`placement: "pause"`) can automatically pause the lecture and resume cleanly afterward.
3. **Separates AI generation from student playback:** All AI processing runs offline ahead of time to produce a static lecture pack. The student-facing web player (`web/`) contains **no runtime AI, no backend database, no accounts, and no telemetry**.

---

## Key Features

- **Four Description Modes:**
  - **Audio (mixed):** Plays description audio over lecture media while ducking lecture volume to `30%`.
  - **Pause and describe:** Pauses lecture playback for pause-placed (or all) descriptions, batches consecutive pause items smoothly, and auto-resumes unless the student manually paused or sought.
  - **Text only:** Announces descriptions silently via `aria-live="polite"` status banners without interrupting audio.
  - **Off:** Standard lecture playback with synchronized captions and panels.
- **Detail Levels:** Toggle between **All descriptions** (`priority` 1 and 2) and **Essential only** (`priority` 1).
- **Explicit Uncertainty Labels:** Descriptions marked `"uncertain"` render a visible **Uncertain** badge and prepend **"Possibly:"** when spoken so lower-confidence AI drafts are never presented as ground truth.
- **Multi-Tier Local Fallback:** When a description has no recorded audio clip (or has been edited locally), LectureSight falls back to an **on-device** browser speech voice (`voice.localService === true`), and degrades to polite text announcements if no local OS voice exists or autoplay is blocked.
- **Scoped Keyboard Shortcuts:** `Space` / `K` (play/pause), `J` / `L` (±10 s seek), `M` (mute), `C` (captions), `D` (descriptions on/off), and `?` (shortcuts help)—active strictly while focus is inside the player region (WCAG 2.1.4).
- **Synchronized Panels, Slide-Linked Transcript & Local Editing:** WebVTT **Transcript** (preserving math inequalities such as `0 < x` and `x > 1` with click-to-seek, `aria-current`, optional per-segment slide thumbnails, and high-contrast `<mark>` highlighting of slide-OCR domain terms for Deaf and hard-of-hearing learners), **Description log** (with browser-local editing and **Download descriptions (JSON)** export), and **Slides** (thumbnails + OCR text).
- **Deaf/HoH Caption Readability & Optional Slide-OCR Term Biasing (Offline Pipeline):** Caps generated WebVTT cues at `2` lines, `42` characters per line, and `17.0` characters per second, with switchable slide-derived `faster-whisper` term biasing (`asr.biasing.enabled`, default `false`) and deterministic WER + reference-term recall evaluation (`eval/caption_eval.py`).
- **Accessible Display & Audio Settings:** Versioned settings dialog controlling description mode, detail level, fallback voice speed, caption/transcript text size, reading font (**Atkinson Hyperlegible**, **Lexend**, or **System**), color theme (**Light**, **Dark**, **System**), **Reduce motion**, **Low-bandwidth mode**, and UI language, applied before first paint to prevent visual flash.
- **Low-Bandwidth Audio-Only Mode:** Plays an optional audio-only lecture file (`files.audio`) and synchronizes slide text while suppressing all video HTTP probes and downloads, displaying estimated byte savings when `sizes` metadata is provided.
- **Bilingual Interface:** Complete typed **English (`en`)** and **Vietnamese (`vi`)** UI localization (while keeping lecture media in its original source language).
- **Installable Offline PWA:** Production builds generate a hashed service worker (`sw.js`) that caches the app shell and allows saving individual lecture packs (`manifest.json`, `captions.vtt`, slides, description audio, and audio-only lecture tracks with HTTP `206` byte-range support) in browser Cache Storage.
- **Honest Evaluation Viewer (`/evidence`):** Validates optional static evaluation output (`web/public/packs/evidence.json`) and renders accessible comparison tables with row/column headers alongside visual bars.

---

## How It Works

```mermaid
flowchart LR
  subgraph Pipeline["Offline Pipeline (Python / Colab)"]
    V["Lecture Video"] --> ASR["ASR Captions (.vtt)"]
    V --> OCR["Slide Frames & OCR"]
    ASR --> GAP["Visual-Gap Detection & Grounded Descriptions"]
    OCR --> GAP
    GAP --> TTS["Description Audio + Optional Audio-Only Lecture"]
  end

  subgraph Pack["Static Pack (web/public/packs/<id>/)"]
    MAN["manifest.json"]
    CAP["captions.vtt"]
    AUD["audio/* + lecture-audio.*"]
    SLI["slides/*"]
  end

  subgraph WebApp["LectureSight Web Player (web/ — No Runtime AI)"]
    VAL["Schema & Path Validator"]
    ENG["Timeline Scheduler & Description Engine"]
    PWA["Service Worker Cache + localStorage"]
  end

  Pipeline --> Pack
  Pack --> VAL
  VAL --> ENG
  PWA <--> ENG
```

1. **Offline pack creation (`pipeline/`):** The Python package in [pipeline/](pipeline/) (run locally or on free Google Colab T4 via [notebooks/build_pack_colab.ipynb](notebooks/build_pack_colab.ipynb)) processes a lecture recording once to produce WebVTT captions, settled slide thumbnails with OCR text, timestamped visual-gap descriptions (`"ocr"`, `"vlm"`, or `"human_edit"`), grounding verification scores, offline Piper TTS audio clips, and an optional audio-only lecture file.
2. **Static pack validation (`web/`):** In the browser, [web/src/lib/packs.ts](web/src/lib/packs.ts) validates every JSON and media asset, rejects SPA HTML fallback responses as missing files, and confines all paths inside `/packs/<id>/`.
3. **Deterministic playback (`web/`):** [web/src/lib/scheduler.ts](web/src/lib/scheduler.ts) and [web/src/hooks/useDescriptionEngine.ts](web/src/hooks/useDescriptionEngine.ts) synchronize descriptions against the HTML5 `<video>` or `<audio>` timeline without calling any external AI service.

See [docs/architecture.md](docs/architecture.md) and [docs/pipeline.md](docs/pipeline.md) for full stage-by-stage technical details.

---

## Repository Structure

```text
lecture-vision-voice/
├── README.md                    # Project overview, setup, schemas, and verification scope
├── LICENSE                      # Apache License 2.0 (software source code)
├── NOTICE                       # Attribution notice under Apache-2.0
├── CREDITS.md                   # Libraries, fonts, icons, browser APIs, and asset credits
├── THIRD_PARTY_LICENSES.md      # Full license inventory of 526 installed npm packages
├── CODE_OF_CONDUCT.md           # Contributor Covenant 2.1
├── AGENTS.md                    # Project coding-agent and architectural guardrails
├── pyproject.toml               # Python package & pytest configuration for pipeline/ and eval/
├── .gitignore                   # Node/Bun/Vite/Nitro, Playwright, Python/Colab, caches, media rules
├── .env.example                 # Optional build & pipeline environment variable names (no secrets)
├── .editorconfig                # Consistent cross-editor indentation and line endings
├── .github/workflows/ci.yml     # GitHub Actions CI (web typecheck/Vitest/build + Python pytest)
│
├── web/                         # React + TanStack Start + Vite + Tailwind web application (zero AI)
│   ├── package.json             # Web scripts and dependencies
│   ├── bun.lock                 # Frozen Bun lockfile
│   ├── vite.config.ts           # TanStack Start + Nitro + offline service-worker build plugin
│   ├── vitest.config.ts         # Vitest + jsdom unit/component test configuration
│   ├── playwright.config.ts     # Chromium dev-server E2E & axe-core configuration
│   ├── playwright.production.config.ts # Chromium Nitro production & offline PWA configuration
│   ├── tsconfig.json            # Strict TypeScript configuration
│   ├── public/
│   │   ├── manifest.webmanifest # PWA web app manifest
│   │   ├── icons/               # 192px, 512px, and maskable PWA icons
│   │   └── packs/               # public manual demo and labeled mock fixture
│   ├── scripts/
│   │   ├── offline-worker.js    # Service worker template injected with hashed shell assets
│   │   └── generate-test-fixtures.mjs # Isolated synthetic WAV/VTT/SVG test generator
│   ├── src/
│   │   ├── components/          # Player, Evidence, Offline, Preferences, SettingsDialog, Notices, ui/
│   │   ├── context/             # SettingsContext provider
│   │   ├── hooks/               # useDescriptionEngine, useAnnouncer
│   │   ├── i18n/                # Typed English (en.json) and Vietnamese (vi.json) dictionaries
│   │   ├── lib/                 # packs, scheduler, settings, storage, vtt, transcript-links, low-bandwidth, offline, evidence
│   │   ├── routes/              # /, /watch/$id, /evidence, /about, __root.tsx
│   │   ├── test/                # 14 Vitest unit, integration, axe-core & Python-compat suites (86 tests)
│   │   └── types/               # PackManifest TypeScript definitions
│   ├── e2e/                     # Development Chromium E2E & WCAG 2.2 AA playback suite
│   └── e2e-production/          # Production Nitro offline PWA & multilingual accessibility matrix
│
├── pipeline/                    # Offline Python pack-generation package (Colab T4 / local CLI)
│   ├── requirements.txt         # Pinned Colab ML & pipeline runtime dependencies
│   ├── requirements-dev.txt     # Lightweight local development & pytest dependencies (no GPU weights)
│   ├── configs/                 # default.yaml and deixis_patterns.yaml
│   ├── prompts/                 # describe_style.md audio-description style rules
│   ├── ingest.py, asr.py, vtt.py, slides.py, ocr.py, terms.py
│   ├── gap_detector.py, llm.py, describe.py, verify.py
│   └── tts.py, placement.py, export_pack.py, orchestrator.py, cli.py, strip_notebook.py
│
├── notebooks/
│   └── build_pack_colab.ipynb   # Thin Google Colab T4 wrapper notebook (outputs stripped)
│
├── eval/                        # Offline evaluation suite & human gold annotation tooling
│   ├── annotate_guide.md        # Human gold annotation schema & instructions
│   ├── annotate_helper.py       # Timestamped WebVTT cue lister & skeleton initializer
│   ├── gold/EXAMPLE_TEMPLATE.json # Empty template (refuses eval until real gold files are added)
│   └── gold_validator.py, metrics.py, baselines.py, qa_proxy.py, runner.py, caption_eval.py
│
├── tests/                       # Python pytest suite (30 unit/integration tests using deterministic fakes)
│
└── docs/                        # Architecture, pipeline, schemas, accessibility, limitations & reports
    ├── architecture.md
    ├── pipeline.md
    ├── schema.md
    ├── a11y-checklist.md
    ├── test-log.md
    ├── limitations.md
    ├── LICENSES.md
    ├── phase2-verification-report.md
    ├── phase3-verification-report.md
    ├── phase3-progress.md
    ├── CLEANUP_PLAN.md
    ├── CLEANUP_REPORT.md
    ├── PIPELINE_REPORT.md
    └── CAPTIONS_REPORT.md
```

---

## Quick Start (Web App)

### Prerequisites

- **Bun** (`>= 1.3`, matching `web/bun.lock`)
- **Node.js** (`^20.19.0` or `>= 22.12.0`, required by Vite 8 and Playwright)
- **Chromium** (optional, required only for Playwright browser tests)

### Install, Run & Test

All web commands run inside `web/`:

```bash
cd web
bun install --frozen-lockfile

# Start development server
bun run dev

# Run unit & component tests (86 tests) and TypeScript typecheck
bunx vitest run
bunx tsc --noEmit

# Build default production bundle (.output/)
bun run build
```

### Production SSR & Offline PWA Preview

Service worker caching (`sw.js`) is enabled only in production builds over `localhost` / `127.0.0.1` or HTTPS. To build and run the local Node production server:

```bash
cd web
NITRO_PRESET=node-server bun run build
HOST=127.0.0.1 PORT=4180 node .output/server/index.mjs
```

In Windows PowerShell (including machines where Device Guard blocks `.bin/*.exe` shims):

```powershell
cd web
$env:NITRO_PRESET = 'node-server'
node ./node_modules/vite/bin/vite.js build
$env:HOST = '127.0.0.1'
$env:PORT = '4180'
node .output/server/index.mjs
```

Open http://127.0.0.1:4180. To run the Chromium Playwright suites:

```bash
cd web
bunx playwright install chromium
bunx playwright test
# After building with NITRO_PRESET=node-server (with port 4180 free):
bunx playwright test -c playwright.production.config.ts
```

---

## Running the Offline Pipeline (Google Colab)

The offline pack-generation pipeline lives in [pipeline/](pipeline/) with a thin Google Colab T4 wrapper at [notebooks/build_pack_colab.ipynb](notebooks/build_pack_colab.ipynb). Full configuration and stage details are documented in [docs/pipeline.md](docs/pipeline.md).

### Option A: Google Colab (Free T4 GPU)
1. Open [notebooks/build_pack_colab.ipynb](notebooks/build_pack_colab.ipynb) in Google Colab and select **Runtime → Change runtime type → T4 GPU**.
2. **Colab Secrets (by variable name only):** The default configuration runs local open-source weights (`faster-whisper` `small`, `Qwen/Qwen2.5-3B-Instruct` 4-bit, `Tesseract`/`PaddleOCR`, and offline `Piper TTS`). If you switch `llm.provider` to `"openai_compatible"`, store your key strictly in Colab Secrets (`google.colab.userdata`) by name (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `LECTURESIGHT_LLM_API_KEY`)—never paste keys into cells or YAML files.
3. Run the build cell on a licensed lecture clip and download the zipped `<pack-id>/` archive.

### Option B: Local CLI & Unit Tests
```bash
# Lightweight unit tests (fakes only; no GPU or heavy model weights required)
pip install -r pipeline/requirements-dev.txt
pytest

# Full pack build (requires FFmpeg, Tesseract/PaddleOCR, Piper voice, and pipeline/requirements.txt)
python -m pipeline build path/to/lecture.mp4 \
  --out packs_out/my-lecture \
  --config pipeline/configs/default.yaml \
  --title "My Accessible Lecture" \
  --license "CC BY 4.0"
```

### Registering a Built Pack in the Web App
1. Copy `<pack-id>/` (`manifest.json`, `captions.vtt`, `slides/`, `audio/`, optional `lecture-audio.wav`) and your licensed `video.mp4` into `web/public/packs/<pack-id>/`.
2. Add `{ "id": "<pack-id>" }` to the `"packs"` array in `web/public/packs/index.json`.
3. Start the web app and verify media playback, caption sync, slide OCR, and uncertainty badges before publishing.

> **Honest verification status:** All pipeline stages, slide-OCR term biasing, 2-line/17-CPS caption formatting, schema validators, evaluation metrics (including deterministic WER & reference-term recall), and TypeScript cross-checks (`web/src/test/pipeline-compat.test.ts`) are verified locally via `pytest` (`30` tests) and `Vitest` (`86` tests) using deterministic fakes. Real ML model output quality on live lecture clips (including whether slide-OCR term biasing improves or fails to improve real `faster-whisper` WER / term recall) and Colab T4 GPU execution must be measured on Colab by the human owner.

---

## Pack & Evidence Schemas

Full field rules and validation behavior are documented in [docs/schema.md](docs/schema.md).

### Pack Manifest (`web/public/packs/<id>/manifest.json`)

```ts
{
  lecture: {
    id: string, title: string, lang: string,
    duration_s: number, license: string, mock: boolean
  },
  files: {
    video: string, captions: string,
    audio?: string | null                 // optional audio-only lecture track
  },
  sizes?: {                               // optional positive byte counts for savings estimates
    video_bytes?: number, audio_bytes?: number,
    captions_bytes?: number, descriptions_audio_bytes?: number
  },
  descriptions: Array<{
    id: string, t: number, text: string, audio: string | null, duration_s: number,
    placement: "gap" | "pause", priority: 1 | 2,
    source: "ocr" | "vlm" | "human_edit",
    grounded_score: number,               // 0..1; never displayed as measured accuracy
    confidence_label: "high" | "uncertain"
  }>,
  slides: Array<{ t: number, thumb: string, ocr_text: string }>,
  transcript_segments?: Array<{           // optional per-cue slide link & highlighted slide-OCR terms
    start: number, end: number,
    slide_index: number | null,
    highlighted_terms: string[]
  }>
}
```

### Offline Evaluation Summary (`web/public/packs/evidence.json`, optional)

```ts
{
  schema_version: 1,
  generated_at?: string,
  n_clips: number, n_gold_items: number,
  detection: {
    pipeline: { precision: number, recall: number, f1: number },
    baseline: { name?: string, precision: number, recall: number, f1: number }
  },
  grounding_rate: number,
  gap_fit_rate: number,
  qa_proxy: {
    with_descriptions: number, without_descriptions: number,
    n_questions?: number, judge?: string
  },
  notes?: string
}
```

---

## Evaluation Methodology

The offline evaluation package in [eval/](eval/) (documented in [eval/annotate_guide.md](eval/annotate_guide.md) and [docs/pipeline.md](docs/pipeline.md)) compares gap-targeted descriptions against human-annotated **gold visual-reference cues** (`eval/gold/<clip-id>.json`), the Stage A **lexical rules-only baseline**, and a non-gap-aware **"describe-every-slide-change" control baseline**:

1. **Cue detection (`detection`):** One-to-one greedy minimum-distance matching within `±2.0 s` (`eval.match_tolerance_s`), reporting raw `TP`/`FP`/`FN` counts, precision, recall, F1, and closed-form **Wilson 95% score confidence intervals** for `(1) rules_only` and `(2) rules + LLM`.
2. **Visual grounding & verbosity (`grounding_rate`, `added_wpm`):** Verifies numeric and named-entity claims against slide OCR, transcript context, and VLM facts (`pipeline/verify.py`), and compares description words per lecture minute (`added_wpm`) against the `"describe-every-slide-change"` control baseline.
3. **Speech-gap timing fit (`gap_fit_rate`):** Share of descriptions whose measured audio file duration fits cleanly inside padded ASR/VAD silence intervals (`placement === "gap"`).
4. **Question-answering proxy (`qa_proxy`):** Exact multiple-choice index match (`temperature = 0`, zero LLM judge) across `(a) transcript only`, `(b) transcript + pipeline descriptions`, and `(c) transcript + slide-change control descriptions`.
5. **Deaf/HoH caption accuracy (`eval/caption_eval.py`):** Exact word-level Levenshtein **WER** (`(S + D + I) / N_ref`) and **domain term recall** (where evaluated terms come strictly from human `reference_transcript` / `reference_terms` in `eval/gold/`, never from slide OCR), paired with and without slide-OCR biasing (`python -m pipeline caption-eval`), with zero LLM judge and plain reporting when biasing shows no improvement.

**Where results are reported:** `eval/gold/` currently ships **only** with the empty template [eval/gold/EXAMPLE_TEMPLATE.json](eval/gold/EXAMPLE_TEMPLATE.json) (`"template": true`), and `python -m pipeline eval` refuses to emit `evidence.json` until real human annotations exist. The public `web/public/packs/evidence.json` contains actual exploratory aggregates with provisional reference labels, separate from human-verified evaluation. For future human-verified results, once you run `eval` on real annotated clips and review `eval/results/<run-id>/summary.json`, pass `--publish` to copy validated results to `web/public/packs/evidence.json` for `/evidence`.

**Methodological caveats:**
- Small gold-annotated clip sets have wide statistical uncertainty (reported via raw counts and 95% Wilson intervals) and may not generalize across disciplines.
- Automated multiple-choice QA proxy scores measure information presence in text, **not** comprehension or learning outcomes for blind or low-vision students.
- The offline `"heuristic"` fallback provider (`HeuristicOfflineLLM`) is a deterministic string/OCR stub—**not** a language model—and must never be used to report LLM verification or QA benchmark metrics.
- Offline pipeline metrics are not a human user study with blind learners.

---

## Accessibility

> **Important:** LectureSight is built around WCAG 2.2 Level AA engineering practices and automated verification, **but makes no certified WCAG conformance claim**.

### Implemented & Automated Verification
- **Semantic structure & navigation:** Landmarks (`header`, `nav`, `main`, `footer`), `"Skip to main content"` first Tab stop, single `<h1>` per route, and captioned `<table`> headers on `/evidence`.
- **Keyboard & focus management:** `3 px` solid `:focus-visible` outlines, `44×44` px minimum primary control targets, scoped `#player-region` single-key shortcuts, modal focus trapping, and deterministic focus restoration (`FocusReturnTracker`) across Settings, Shortcuts, and Edit dialogs.
- **Visual & motion adaptation:** Light/Dark/System high-contrast `oklch` tokens, Atkinson Hyperlegible & Lexend reading fonts, 4 caption/transcript size presets, `prefers-reduced-motion` + manual Reduce Motion override (`0.01ms`), `@media (forced-colors: active)` system-color mapping, `320 px` reflow, `200%` CSS zoom, and WCAG 1.4.12 text-spacing overrides in both English and Vietnamese.
- **Automated test results:** `86` passing Vitest unit/component/pipeline-compat tests, `30` passing Python `pytest` pipeline/evaluation tests, and `12` passing Chromium Playwright + `@axe-core/playwright` (`wcag2a`–`wcag22aa`) tests with `0` axe violations across dev and offline production servers.

### Checks NOT Performed
- Real screen-reader testing with **NVDA**, **JAWS**, **VoiceOver** (macOS/iOS), or **TalkBack** (Android).
- Real voice-control / dictation testing (Windows Voice Access, Dragon, macOS Voice Control).
- Physical hardware display inspection under OS-level Windows Contrast Themes.
- Fluent assistive-technology speaker review of Vietnamese (`vi`) UI phrasing.
- User study with blind and low-vision students.

See [docs/a11y-checklist.md](docs/a11y-checklist.md), [docs/test-log.md](docs/test-log.md), [docs/phase2-verification-report.md](docs/phase2-verification-report.md), and [docs/phase3-verification-report.md](docs/phase3-verification-report.md).

---

## Privacy & Security

- **No accounts, no backend database, no analytics, and no telemetry.**
- **Zero external runtime requests except Google Fonts** (`fonts.googleapis.com` and `fonts.gstatic.com`), verified in automated Chromium network-guard tests.
- **Local-only fallback speech:** Web Speech synthesis filters strictly for `voice.localService === true` so locally edited descriptions never leave the browser.
- **Device-local storage only:** Preferences (`lecturesight-settings-v1`), per-pack description edits (`lecturesight-edits:<id>`), and saved offline packs live strictly in the user's browser `localStorage` and `Cache Storage`, and can be reset or deleted at any time from the UI.

See [SECURITY.md](README.md#ai-use-contribution-and-security) for path-confinement details and vulnerability reporting.

---

## Limitations & Known Issues

- **AI descriptions can misread math or charts:** Offline OCR/VLM outputs can contain errors even when marked `"high"` confidence; LectureSight does not replace human audio describers or institutional disability accommodations.
- **Checked-in demo pack omits media files:** `demo-mock` intentionally omits `.mp4`, `.vtt`, and `.mp3` assets so mock metadata is never confused with real lecture media; missing-asset notices appear by design.
- **Offline cache excludes full `.mp4` video:** Saved offline packs cache text, slides, description audio clips, and optional audio-only lecture files (`files.audio`), while full video remains online-only to respect browser storage quotas.
- **OS local voice availability:** Browsers or minimal Linux systems without local OS speech voices degrade unrecorded descriptions automatically to `aria-live` text announcements.

See [docs/limitations.md](docs/limitations.md) for the complete list.

---

## Hackathon Context & Demo Guide

Built for **Ryze Hacks 2026** — **Accessible Education** track.

<!-- TODO: Replace with public Devpost project URL once published -->

### Quick Demo Guide (Mock vs. Real Data)
1. **Library (`/`) & Mock Pack (`/watch/demo-mock`):** Ships in the repository with `"mock": true`, displaying the persistent **`MOCK DATA: not real pipeline output`** banner, three SVG slides on linear regression, six sample descriptions (with priority, placement, source, and **Uncertain** badges), local edit + JSON export, English/Vietnamese toggle, and the Settings dialog. Media absence notices are intentional.
2. **Timed Audio Playback & Offline PWA Verification:** Run `bunx playwright test` and `bunx playwright test -c playwright.production.config.ts` inside `web/` (which generate isolated synthetic WAV/WebVTT/WebM test fixtures under gitignored `web/test-fixtures/`), or drop a real offline-pipeline pack into `web/public/packs/<id>/` and register it in `web/public/packs/index.json`.
3. **Evaluation Page (`/evidence`):** Displays actual aggregate exploratory results with visible AI-assisted, unverified-reference labels. No human-verified evaluation is claimed.

---

## AI-Use Disclosure

- **Development:** Built with assistance from AI coding tools (**Lovable**, **Google Antigravity**, and **OpenAI Codex**, as recorded in Git commit history and verification reports), with automated verification and human review by the project owner.
- **Runtime vs. Offline Pipeline:** **Zero AI runs in the web application (`web/`).** AI models (ASR, OCR, VLM/LLM, TTS) are used strictly offline during pack generation.

Read the full disclosure in [AI_USAGE.md](README.md#ai-use-contribution-and-security).

---

## License & Credits

- **Source code:** Licensed under the [Apache License 2.0](LICENSE) — see [NOTICE](NOTICE).
- **Documentation & self-created demo fixtures:** Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) by default (owner confirmation pending) — see [docs/LICENSES.md](docs/LICENSES.md).
- **Attributions & dependency licenses:** See [CREDITS.md](CREDITS.md) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

## Acknowledgements

- [Braille Institute of America](https://www.brailleinstitute.org/freefont/) for the **Atkinson Hyperlegible** typeface.
- Bonnie Shaver-Troup and Thomas Jockin for the **Lexend** typeface.
- The open-source maintainers of **React**, **TanStack**, **Nitro**, **Vite**, **Tailwind CSS**, **Radix UI**, **shadcn/ui**, **Lucide**, **Vitest**, **Playwright**, and **Deque axe-core**.
- The **Ryze Hacks 2026** organizers and Accessible Education track mentors.

## Release preparation, 16 December 2026

Current release preparation and test evidence are in docs/FINAL_PROJECT_REPORT.md and docs/PHASE_E2_FINAL_VERIFICATION_REPORT.md. All four D3 inference runs and D4 exploratory comparisons are complete; results are mixed and references remain AI-assisted and unverified. See docs/DEVELOPMENT_TIMELINE.md for prototype disclosure.


Final release audit — the public Evidence page now includes only aggregate experimental results with visible exploratory and AI-assisted reference labels. Complete real lecture packs remain private pending the asset and voice decisions in docs/FINAL_LICENSE_AUDIT.md. The public demo keeps its visible mock label.


## Public manual demonstration
The new 43.527-second manual-flowchart-demo uses original project slides, a new narration script and synthetic eSpeak formant speech. It is visibly marked manually prepared and keeps the mock warning. It demonstrates playback, captions and descriptions without representing pipeline inference. See docs/MANUAL_DEMO_PROVENANCE.md. Real research lecture packs remain private.


## AI use, contribution and security

AI coding assistants including Lovable and Codex contributed to scaffolding, implementation, debugging, tests and documentation. Offline experiments use Faster-Whisper, Tesseract, Qwen and Piper. The browser consumes static packs and uses local-device speech fallback where available. AI-assisted reference annotations remain unverified. See docs/DEVELOPMENT_TIMELINE.md, docs/FINAL_LICENSE_AUDIT.md and docs/DEVPOST_SUBMISSION.md for provenance and limitations.

For contributions use a focused branch, run the existing tests, preserve keyboard and screen-reader semantics, keep research media and credentials out of Git, and retain explicit mock/provisional labels. Source contributions use Apache-2.0 and documentation uses the terms in docs/LICENSES.md. Keep the web application free of runtime AI, telemetry and authentication.

For a suspected vulnerability, use GitHub private vulnerability reporting when enabled. Avoid public disclosure of exploit details or credentials. The repository has no confirmed dedicated security email. Include affected versions, a minimal reproduction and impact in a private report. Sensitive keys belong in environment variables outside tracked files.

The complete development history records releases and fixes. Current experimental results are in the phase reports under docs/. Optional standalone policy and changelog files were consolidated here without changing historical commits.
