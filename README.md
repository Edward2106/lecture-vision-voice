# LectureSight

Accessible lecture playback with audio descriptions, enhanced captions and linked slides.

[Live application](https://lecturesight.ngocky-2601.workers.dev) · [Interactive demonstration](https://lecturesight.ngocky-2601.workers.dev/watch/manual-flowchart-demo) · [Pipeline documentation](docs/pipeline.md) · [Evaluation report](docs/evaluation.md)

## Overview

A lecturer can point to a diagram, equation or highlighted cell without describing it aloud. LectureSight explores an offline workflow for preparing descriptions of those visual references, then lets learners control how they are presented alongside the lecture.

The Python pipeline produces a static lecture pack. The browser player provides playback, captions, slides and local edits without running AI. The public demonstration is **manually prepared** from original slides and synthetic narration, with a visible mock-data label. Real AI-generated research packs remain private.

## Features

- Audio descriptions with four modes: mixed audio, pause-and-describe, text only and off.
- Enhanced captions, technical-term highlighting and a slide-linked, seekable transcript.
- Keyboard navigation, playback controls and locally editable descriptions with JSON export.
- Caption sizing, reading fonts, light/dark themes and reduced-motion settings.
- English and Vietnamese interfaces; lecture content stays in its source language.
- Low-bandwidth audio-only playback when a separate lecture audio track is available.
- Offline PWA with saved built-in text/audio and browser-local ZIP lecture-pack importing.
- An Evidence page that separates exploratory results from human-verified evaluation.

## How It Works

```mermaid
flowchart LR
    V["Authorized lecture video"] --> P["Offline Python AI pipeline"]
    P --> Z["Static lecture pack ZIP"]
    Z --> B["Browser-based LectureSight player"]
```

Speech recognition, OCR, description generation and speech synthesis run before playback. Users import prepared packs into IndexedDB, or open distribution-cleared built-in packs. The deployed application has **no runtime AI, file-upload service, accounts or analytics**. See [architecture](docs/architecture.md) and [pack schemas](docs/schema.md).

## Getting Started

### Use the application

Open the [live Library](https://lecturesight.ngocky-2601.workers.dev) and choose the playable manual demonstration. In Watch, select a description mode and use the captions, transcript and slides. The incomplete `demo-mock` fixture is hidden from the Library but remains available by its direct development route.

To use your own lecture, choose **Import Lecture Pack (.zip)**. Import a complete pipeline pack containing `manifest.json`, video, captions and every referenced asset. Open it under **My Lectures**; it stays on this browser/device. Keep the original ZIP because browser storage can be cleared or evicted. Import limits and supported formats are in the [local import guide](docs/reports/LOCAL_LECTURE_IMPORT.md).

### Run the web application locally

Use Node.js 22.12 or newer and npm. Installation uses Bun through npm exec to honor the checked-in `web/bun.lock`; no global Bun installation is required.

```sh
cd web
npm exec --yes --package bun -- bun install --frozen-lockfile
npm run dev -- --host 127.0.0.1 --port 3000 --strictPort
```

Open `http://127.0.0.1:3000`. Run checks from `web/`:

```sh
npm test
npx tsc --noEmit
npm run build
```

The default production build targets Cloudflare Workers through Nitro. Node preview, browser tests and deployment commands are documented in [architecture](docs/architecture.md#development-and-deployment).

### Build a pack on Google Colab

Open [the existing notebook](https://colab.research.google.com/github/Edward2106/lecture-vision-voice/blob/main/notebooks/build_pack_colab.ipynb) and select a T4 runtime if available. Before its repository bootstrap cell, set the supported source-selection variables:

```python
import os
os.environ["LECTURESIGHT_SOURCE_MODE"] = "github"
os.environ["LECTURESIGHT_REPO_BRANCH"] = "main"
```

The notebook retains older source defaults, so select `main` explicitly. Follow the [pipeline guide](docs/pipeline.md) using an authorized video. Set `COPY_VIDEO_INTO_PACK = True` for an importable complete ZIP, run the build steps and download the ZIP. Default local-model inference needs no external API key. The web player does not process raw MP4 files using AI.

## Repository Structure

```text
lecture-vision-voice/
├── .github/          # Continuous integration
├── web/              # Player, local import, PWA, public demo and web tests
├── pipeline/         # Offline processing, model providers and configuration
├── eval/             # Annotation validation and evaluation workflows
├── notebooks/        # Google Colab wrapper
├── tests/            # Python regression tests
├── docs/             # Architecture, pipeline, schemas, evaluation and licenses
│   └── reports/      # Historical experiments, audits and release evidence
├── AGENTS.md         # Active engineering instructions
├── .env.example      # Supported environment-variable names; no secrets
├── pyproject.toml
├── LICENSE
└── NOTICE
```

## Technology Stack

| Area | Technologies used |
| --- | --- |
| Web application | React 19, TypeScript, TanStack Start/Router/Query, Nitro, Vite, Tailwind CSS, Radix UI; IndexedDB, Blob URLs and a service worker |
| Offline pipeline | Python, FFmpeg/FFprobe, Faster-Whisper English `small`, Tesseract OCR, Qwen2.5-3B-Instruct with 4-bit inference, Piper `en_US-lessac-medium` |
| Testing | pytest, Vitest, Testing Library, Playwright Chromium, axe-core and synthetic fixtures |
| Deployment | Existing Cloudflare Workers application with static assets and server-rendered routes |

Real research runs used the configured models on a Tesla T4. Deterministic fake/heuristic providers used in tests are not evidence of real model inference. Exact recorded revisions and licensing limitations are in the [D3 run report](docs/reports/PHASE_D3_EXPERIMENT_REPORT.md) and [license audit](docs/reports/FINAL_LICENSE_AUDIT.md).

## Evaluation

These are **exploratory metrics**, not human-verified evaluation. Visual anchors and QA references are AI-assisted and remain unverified. Temporal matching uses a 2-second tolerance; a timestamp match does not establish semantic correctness.

| Excerpt | Temporal F1: original → revised pipeline | Model-based QA proxy: transcript / descriptions / slide control |
| --- | --- | --- |
| CS50 development excerpt | 0.4286; revised run not scored | 3/6 · 2/6 · 2/6 |
| Jaccard independent excerpt | 0.1539 → 0.1111 | 4/6 · 5/6 · 5/6, unchanged between pipeline versions |
| Graph Linear Algebra independent excerpt | 0.3846 → 0.4286 | 3/6 · 4/6 · 5/6, unchanged between pipeline versions |

On CS50, the rules-only baseline F1 was 0.4615 and the slide-change baseline was 0.4444, both above the frozen pipeline result. OCR terminology biasing increased publisher-caption WER from **2.54% to 4.33%**. Results are mixed. WER was not evaluated for the two independent excerpts, which share a course and speaker.

The QA proxy measures model answers under supplied text contexts, not student comprehension. No measured learning improvement, generalizable performance or completed human-gold evaluation is claimed. See [methodology and results](docs/evaluation.md) for provenance, sample sizes and limitations.

## Accessibility and Privacy

The player includes semantic navigation, scoped shortcuts, focus-managed dialogs, caption controls and display settings. Automated checks cover English/Vietnamese, light/dark themes, mobile reflow, zoom, reduced motion and emulated forced colors. The latest feature release passed 42 Python tests, 110 web tests, 9 development Chromium cases and 7 production/PWA cases. Direct production import/offline and accessibility checks also passed. These checks do **not** establish WCAG conformance; human screen-reader and learner studies remain pending. See [accessibility and limitations](docs/accessibility.md).

Imported media stays in browser IndexedDB and is played through scoped Blob URLs. Preferences and edits remain local. There are no uploads or runtime AI calls; existing Google Fonts requests remain. Storage availability, eviction and media codecs depend on the browser. Physical iOS/Android home-screen installation has not been verified.

For contributions, preserve these boundaries and the explicit mock/provisional labels, run the existing checks and keep research media and credentials out of Git. Report suspected vulnerabilities privately through GitHub private vulnerability reporting when available; do not post keys or exploit details publicly. No dedicated security email is currently confirmed.

## Development History

The prototype began on 9 December 2026, before the official hacking period of 10 December 08:00 UTC–18 December 07:45 UTC. The owner reports organizer approval for including that prototype with disclosure and public Git history. Original commits and timestamps are preserved.

Real research execution followed on 12–16 December. Public release and local-import/branding improvements followed on 16–17 December, still within the recorded event period. No post-hackathon development is claimed at this checkpoint; later work must be dated separately. See the [development timeline](docs/DEVELOPMENT_TIMELINE.md).

Lovable, Google Antigravity and OpenAI Codex assisted with development, debugging, testing and documentation. Offline AI models generated research outputs; AI-assisted reference annotations are not human ground truth.

## License

Original source code is licensed under [Apache-2.0](LICENSE); retain [NOTICE](NOTICE). Documentation, original artwork and self-created demo assets use their declared terms, summarized with component attribution in [third-party licenses](docs/THIRD_PARTY_LICENSES.md). The existing copyright-holder placeholder still needs owner confirmation.

Third-party lectures, model weights, voice models and generated adaptations have separate permissions. **Private research packs are not distributed with the public application.** The playable public demo is manually prepared and is not presented as genuine offline AI pipeline output.
