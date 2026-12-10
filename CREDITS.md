# Credits & Attributions

This document lists the libraries, frameworks, fonts, icon sets, browser APIs, and checked-in data assets actually used in this repository, along with their licenses and upstream links.

For the complete transitive dependency inventory generated from `web/node_modules/` (`526` installed packages), see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

## 1. Web Application Frameworks & Runtime Libraries (`web/`)

Verified from [web/package.json](web/package.json) and active imports under `web/src/`:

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

No font binaries are vendored in this repository. Both reading typefaces are loaded at runtime via Google Fonts stylesheet links in [web/src/routes/__root.tsx](web/src/routes/__root.tsx) with local `system-ui` fallbacks when offline:

| Font Family | Designer / Foundry | License | Link |
| --- | --- | --- | --- |
| **Atkinson Hyperlegible** (default reading font) | Braille Institute of America | SIL Open Font License 1.1 (OFL-1.1) | https://www.brailleinstitute.org/freefont/ · https://fonts.google.com/specimen/Atkinson+Hyperlegible |
| **Lexend** (optional reading font in Settings) | Bonnie Shaver-Troup & Thomas Jockin | SIL Open Font License 1.1 (OFL-1.1) | https://www.lexend.com · https://fonts.google.com/specimen/Lexend |

---

## 4. Browser Platform Capabilities

- **HTML5 Media (`<video>`, `<audio>`, `<track>`) & WebVTT:** Standard W3C browser media playback and synchronization.
- **Web Speech API (`window.speechSynthesis`):** Used strictly as a fallback when a description has no pre-recorded audio (`audio: null`), fails to load, or has been locally edited by the student. `pickLocalVoice` in [web/src/lib/scheduler.ts](web/src/lib/scheduler.ts) filters strictly for `voice.localService === true` so speech synthesis never transmits lecture text to cloud TTS services.
- **Service Worker & Cache Storage API:** Caches the production application shell and validated pack text, slides, description clips, and audio-only lecture tracks for offline playback.

---

## 5. Offline Pipeline Models (External to This Repository)

The offline pack-generation pipeline (Python / Google Colab) is not yet checked into this repository. The web player consumes static packs whose `manifest.json` records each description's provenance (`"ocr"`, `"vlm"`, or `"human_edit"`) and optional pre-synthesized audio clips.

- **ASR, OCR, VLM/LLM, and TTS models used in offline pack generation:** *To be confirmed and documented here by the project owner (with exact model names, versions, licenses, and links) when the offline pipeline notebook/code is added to the repository.*

---

## 6. Datasets & Checked-In Media Assets

- **Mock demo pack (`web/public/packs/demo-mock/`):** Project-created illustrative fixture (`manifest.json` and three SVG diagrams `slides/s1.svg`–`slides/s3.svg`) marked `"mock": true` and licensed under **CC BY 4.0** by the project owner (see [docs/LICENSES.md](docs/LICENSES.md)). Ships without third-party video or audio files.
- **Synthetic E2E test fixtures (`web/scripts/generate-test-fixtures.mjs`):** Procedurally generates short sine-wave PCM `.wav` tones, WebVTT cues, and an SVG slide into gitignored `web/test-fixtures/synthetic-pack/` during automated browser tests.
- **Application icons (`web/public/icons/lecture-*.png`, `web/public/favicon.ico`):** Project PWA icons and scaffold favicon (see [docs/LICENSES.md](docs/LICENSES.md)).
