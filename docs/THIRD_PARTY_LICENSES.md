# Third-party licenses and attribution

## Release licensing summary

Original source code and tests use [Apache-2.0](../LICENSE); retain the root [NOTICE](../NOTICE). Original project documentation and self-created artwork/demo assets carry the declared CC BY 4.0 terms, with the existing copyright-holder placeholder still requiring owner confirmation. Third-party material keeps its own terms; it is not relicensed by this repository.

The public playable demonstration is manually assembled from original slides, narration text and descriptions with eSpeak formant speech. It is not an AI pipeline result. See [manual-demo provenance](reports/MANUAL_DEMO_PROVENANCE.md). The ear-and-sound-waves icon and social preview are original project artwork. Font files and model weights are not bundled.

Harvard-derived research packs remain private under their recorded CC BY-NC-SA 4.0 research scope. Wikimedia research packs remain private pending illustration/branding and voice-output clearance. Qwen model-weight redistribution, permission to run inference, and rights in generated text are separate questions. The exact Lessac voice revision/output grant remains unresolved. See the [revision-specific licensing audit](reports/FINAL_LICENSE_AUDIT.md) for permissions, restrictions and open decisions; the cleanup does not change them.

The [dependency license inventory](reports/DEPENDENCY_LICENSE_INVENTORY.md) preserves the generated license tables and required notices from the prior release, including the complete fflate MIT notice. It is a dated inventory, not a regenerated current SBOM. [web/bun.lock](../web/bun.lock), [web/package.json](../web/package.json) and the experiment configurations remain authoritative for exact versions. fake-indexeddb is test-only. eSpeak binaries and research media are not distributed.

## Project and component credits

The following credits are retained from the former root docs/THIRD_PARTY_LICENSES.md. Earlier default-version tables are historical; consult the lockfile and experiment manifests for actual versions. Later audit corrections below take precedence over earlier unresolved assumptions.

### Retained credits and attributions

This document lists the libraries, frameworks, fonts, icon sets, browser APIs, and checked-in data assets actually used in this repository, along with their licenses and upstream links.

For the complete transitive dependency inventory generated from `web/node_modules/` (`526` installed packages), see [docs/reports/DEPENDENCY_LICENSE_INVENTORY.md](reports/DEPENDENCY_LICENSE_INVENTORY.md).

---

## 1. Web Application Frameworks & Runtime Libraries (`web/`)

Verified from [web/package.json](../web/package.json) and active imports under `web/src/`:

| Component | Version (Installed) | License | Link | Purpose in LectureSight |
| --- | --- | --- | --- | --- |
| **React** (`react`, `react-dom`) | `19.2.0` | MIT | https://react.dev | UI rendering and hydration |
| **TanStack Start** (`@tanstack/react-start`) | `1.168.61` | MIT | https://tanstack.com/start | Full-document SSR shell and client entry |
| **TanStack Router** (`@tanstack/react-router`, `@tanstack/router-plugin`) | `1.170.42` / `1.168.43` | MIT | https://tanstack.com/router | File-based routing (`/`, `/watch/$id`, `/evidence`, `/about`) |
| **TanStack Query** (`@tanstack/react-query`) | `5.101.1` | MIT | https://tanstack.com/query | Client-side fetching and caching of static pack manifests and `evidence.json` |
| **Nitro** (`nitro`) | `3.0.260603-beta` | MIT | https://nitro.build | Production SSR server and static asset serving |
| **Vite** (`vite`, `@vitejs/plugin-react`, `vite-tsconfig-paths`) | `8.1.7` | MIT | https://vite.dev | Bundler, dev server, and custom service-worker asset hash injection |
| **Tailwind CSS** (`tailwindcss`, `@tailwindcss/vite`, `tailwind-merge`, `clsx`, `tw-animate-css`) | `4.3.5` | MIT | https://tailwindcss.com | Accessible styling, `oklch` Light/Dark tokens, `forced-colors` and `prefers-reduced-motion` rules |
| **Radix UI Primitives** (`@radix-ui/react-dialog`, `@radix-ui/react-switch`, `@radix-ui/react-tabs`) | `1.1.15` / `1.2.6` / `1.1.13` | MIT | https://www.radix-ui.com | Accessible modal dialogs, switch controls, and tabbed lecture panels |
| **shadcn/ui** (`dialog.tsx`, `switch.tsx`, `tabs.tsx`) | — | MIT | https://ui.shadcn.com | Accessible component wrappers customized for 44×44 px touch targets, visible focus rings, and focus restoration |
| **Lucide Icons** (`lucide-react`) | `0.575.0` | ISC | https://lucide.dev | Decorative UI icons (`aria-hidden="true"` paired with text or `sr-only` labels) |
| **Lovable TanStack Vite Config** (`@lovable.dev/vite-tanstack-config`) | `2.28.0` | MIT | https://lovable.dev | Unified Vite + TanStack Start + Tailwind + Nitro configuration plugin |

---

## 2. Testing, Accessibility Verification & Tooling (`web/`)

| Tool | Version (Installed) | License | Link | Purpose |
| --- | --- | --- | --- | --- |
| **TypeScript** (`typescript`) | `5.8.3` | Apache-2.0 | https://www.typescriptlang.org | Strict static type checking |
| **Vitest** (`vitest`, `jsdom`) | `4.1.12` / `20.0.3` | MIT | https://vitest.dev | Unit, hook, storage, VTT, and component test suite |
| **Testing Library** (`@testing-library/react`, `@testing-library/jest-dom`) | `16.0.0` / `6.6.0` | MIT | https://testing-library.com | Accessible role/label DOM queries in unit tests |
| **Playwright** (`@playwright/test`) | `1.65.2` | Apache-2.0 | https://playwright.dev | Chromium E2E playback, reflow, keyboard, network-guard, and offline PWA tests |
| **axe-core** (`axe-core`, `@axe-core/playwright`) | `4.14.1` | MPL-2.0 | https://github.com/dequelabs/axe-core | Automated WCAG 2.2 AA accessibility rule scanning in Vitest and Chromium |
| **ESLint & Prettier** (`eslint`, `typescript-eslint`, `prettier`) | `9.32.0` / `8.73.0` / `3.7.3` | MIT / BSD-2-Clause | https://eslint.org / https://prettier.io | Linting and code formatting |

---

## 3. Fonts

No font binaries are vendored in this repository. Both reading typefaces are loaded at runtime via Google Fonts stylesheet links in [web/src/routes/__root.tsx](../web/src/routes/__root.tsx) with local `system-ui` fallbacks when offline:

| Font Family | Designer / Foundry | License | Link |
| --- | --- | --- | --- |
| **Atkinson Hyperlegible** (default reading font) | Braille Institute of America | SIL Open Font License 1.1 (OFL-1.1) | https://www.brailleinstitute.org/freefont/ · https://fonts.google.com/specimen/Atkinson+Hyperlegible |
| **Lexend** (optional reading font in Settings) | Bonnie Shaver-Troup & Thomas Jockin | SIL Open Font License 1.1 (OFL-1.1) | https://www.lexend.com · https://fonts.google.com/specimen/Lexend |

---

## 4. Browser Platform Capabilities

- **HTML5 Media (`<video>`, `<audio>`, `<track>`) & WebVTT:** Standard W3C browser media playback and synchronization.
- **Web Speech API (`window.speechSynthesis`):** Used strictly as a fallback when a description has no pre-recorded audio (`audio: null`), fails to load, or has been locally edited by the student. `pickLocalVoice` in [web/src/lib/scheduler.ts](../web/src/lib/scheduler.ts) filters strictly for `voice.localService === true` so speech synthesis never transmits lecture text to cloud TTS services.
- **Service Worker & Cache Storage API:** Caches the production application shell and validated pack text, slides, description clips, and audio-only lecture tracks for offline playback.

---

## 5. Offline Pipeline Models, Engines & Libraries (`pipeline/`, `eval/`, `notebooks/`)

The offline pack-generation pipeline runs strictly ahead of time (locally or on free Google Colab T4 GPUs via [notebooks/build_pack_colab.ipynb](../notebooks/build_pack_colab.ipynb)) and is never bundled into the web player:

| Component / Model | Default Version / Checkpoint | License | Link | Role in Offline Pipeline |
| --- | --- | --- | --- | --- |
| **FFmpeg / FFprobe** (system CLI) | Host / Colab `apt` binary | LGPL-2.1+ or GPL-2.0+ (build-dependent; external CLI, not linked or distributed) | https://ffmpeg.org | Audio extraction (`16 kHz` mono WAV), frame sampling, duration probing |
| **faster-whisper** + **OpenAI Whisper `small`** | `faster-whisper==1.1.1` / `small` (~1.0 GB VRAM fp16) | MIT | https://github.com/SYSTRAN/faster-whisper · https://github.com/openai/whisper | Offline speech transcription with VAD and word timestamps |
| **PySceneDetect** (optional cut detector) | `scenedetect==0.6.5.2` | BSD-3-Clause | https://github.com/Breakthrough/PySceneDetect | Optional video scene-cut hints fused with Pillow/NumPy block-SSIM & RGB histogram differencing |
| **Tesseract OCR** & **pytesseract** | `pytesseract==0.3.13` | Apache-2.0 | https://github.com/tesseract-ocr/tesseract · https://github.com/madmaze/pytesseract | Default Colab slide OCR (`ocr.py`) |
| **PaddleOCR** (optional OCR backend) | Configurable (`ocr.engine: "paddleocr"`) | Apache-2.0 | https://github.com/PaddlePaddle/PaddleOCR | Optional alternative slide OCR engine |
| **Qwen2.5-3B-Instruct** (default local text LLM) | `Qwen/Qwen2.5-3B-Instruct` (~2.5 GB VRAM 4-bit NF4 / ~6.5 GB fp16) | License: to be verified on Hugging Face model card (Qwen Research License; swap to `Qwen/Qwen2.5-7B-Instruct` under Apache-2.0 if Apache-2.0 model weights are required) | https://huggingface.co/Qwen/Qwen2.5-3B-Instruct | Stage B gap verification, OCR-grounded description drafting, and offline QA proxy (`temperature=0.0`) |
| **Qwen2-VL-2B-Instruct** (optional local VLM, disabled by default) | `Qwen/Qwen2-VL-2B-Instruct` (~4.5 GB VRAM fp16) | Apache-2.0 (License: to be verified on Hugging Face model card for exact revision) | https://huggingface.co/Qwen/Qwen2-VL-2B-Instruct | Optional chart/diagram visual pass when `vlm.enabled: true` |
| **Hugging Face Transformers, Accelerate & bitsandbytes** | `transformers==4.49.0`, `accelerate==1.4.0`, `bitsandbytes==0.45.3` | Apache-2.0 (`transformers`, `accelerate`) / MIT (`bitsandbytes`) | https://github.com/huggingface/transformers | Local 4-bit / fp16 model loading on Colab T4 |
| **Piper TTS** + **`en_US-lessac-medium`** voice | `piper-tts==1.2.0` | MIT (`piper-tts` code); voice checkpoint license: to be verified on upstream `rhasspy/piper-voices` model card | https://github.com/rhasspy/piper · https://huggingface.co/rhasspy/piper-voices | Offline neural description speech synthesis (`.wav`) |
| **Python Core & Test Libraries** (`PyYAML`, `Pillow`, `numpy`, `jsonschema`, `httpx`, `pytest`) | Pinned in [pipeline/requirements-dev.txt](../pipeline/requirements-dev.txt) | MIT / MIT-CMU / BSD-3-Clause (see [docs/reports/DEPENDENCY_LICENSE_INVENTORY.md](reports/DEPENDENCY_LICENSE_INVENTORY.md)) | https://pypi.org | Config, SSIM/thumbnail processing, JSON Schema validation, HTTP client, unit tests |

---

## 6. Datasets & Checked-In Media Assets

- **Mock demo pack (`web/public/packs/demo-mock/`):** Project-created illustrative fixture (`manifest.json` and three SVG diagrams `slides/s1.svg`–`slides/s3.svg`) marked `"mock": true` and licensed under **CC BY 4.0** by the project owner (see [docs/THIRD_PARTY_LICENSES.md](#release-licensing-summary)). Ships without third-party video or audio files.
- **Synthetic E2E test fixtures (`web/scripts/generate-test-fixtures.mjs`):** Procedurally generates short sine-wave PCM `.wav` tones, WebVTT cues, and an SVG slide into gitignored `web/test-fixtures/synthetic-pack/` during automated browser tests.
- **Application icons (`web/public/icons/lecture-*.png`, `web/public/favicon.ico`):** Original LectureSight ear-and-two-sound-waves artwork and derived favicon/Apple/PWA/social assets, created with AI coding assistance; no stock/company logo copied (see [docs/THIRD_PARTY_LICENSES.md](#release-licensing-summary)).

## Release preparation, 16 December 2026

Qwen2.5-3B-Instruct upstream identifies qwen-research. The en_US-lessac-medium MODEL_CARD links a separate Lessac research-data license. Redistribution of exact weights and generated voice output remains to be verified. Source links are https://huggingface.co/Qwen/Qwen2.5-3B-Instruct/blob/main/LICENSE and https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/lessac/medium/MODEL_CARD .


Final correction and component-specific decisions are in docs/reports/FINAL_LICENSE_AUDIT.md. The prior claim that dataset terms necessarily cover all synthesized WAVs was broader than the available evidence. Exact voice provenance remains unresolved.


Final release audit — the public Evidence page now includes only aggregate experimental results with visible exploratory and AI-assisted reference labels. Complete real lecture packs remain private pending the asset and voice decisions in docs/reports/FINAL_LICENSE_AUDIT.md. The public demo keeps its visible mock label.


Local import uses fflate 0.8.4 (MIT, Arjun Barrett); fake-indexeddb 6.2.5 (Apache-2.0) is test-only. See docs/reports/DEPENDENCY_LICENSE_INVENTORY.md.
