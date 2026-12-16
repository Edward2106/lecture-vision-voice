# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates below reflect actual repository commit history.

## [Unreleased]

### Changed
- Reorganized the React / TanStack Start web application into `web/` while preserving Git history (`git mv`) and all 83 Vitest unit tests, TypeScript checks, and Nitro production PWA builds.
- Removed 47 unused Lovable template boilerplate files (`.lovable/project.json`, `lovable-error-reporting.ts`, template `src/routes/README.md`, `use-mobile.tsx`, and 43 unreferenced `shadcn/ui` components), reducing production CSS bundle size by 60%.
- Expanded `.gitignore` and added `.env.example`, `.editorconfig`, and GitHub Actions CI (`.github/workflows/ci.yml`).
- Added Apache-2.0 `LICENSE`, `NOTICE`, `CREDITS.md`, `THIRD_PARTY_LICENSES.md`, `AI_USAGE.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, and consolidated documentation under `docs/`.
- Rewrote `README.md` for public open-source and Ryze Hacks 2026 submission.

## [0.1.0] - 2026-12-10

### Added
- **Library, Watch, Evidence, and About routes** (`/`, `/watch/$id`, `/evidence`, `/about`) built with React 19, TanStack Start, TanStack Router, TanStack Query, Vite 8, and Tailwind CSS 4 (`7f66d99`, `fa16244`, `6bd327d`).
- **Static lecture pack loader & validator** (`packs.ts`) with strict pack-relative path confinement, SPA HTML fallback rejection, and persistent `MOCK DATA: not real pipeline output` warnings (`7f66d99`, `89a12d2`).
- **Timed description scheduler & playback engine** (`scheduler.ts`, `useDescriptionEngine.ts`, `useAnnouncer.ts`) supporting `Off`, `Audio (mixed)` (30% volume ducking), `Pause and describe`, and `Text only` modes, `All descriptions` vs `Essential only` detail filtering, `"Possibly:"` uncertainty prefixes, local-only Web Speech (`localService === true`) fallback, and `aria-live` polite text announcements (`2e27e8a`, `fa16244`, `608f75c`, `9870508`).
- **Interactive lecture panels & local editing** (`Player.tsx`, `vtt.ts`, `storage.ts`): synchronized WebVTT transcript with math inequality preservation, description log with browser-local editing and JSON export, and synchronized slide thumbnails with OCR text (`fa16244`, `0b11a5f`).
- **Global settings & English/Vietnamese localization** (`settings.ts`, `SettingsContext.tsx`, `SettingsDialog.tsx`, `i18n/`): versioned `localStorage` settings with pre-paint theme/font hydration (Atkinson Hyperlegible, Lexend, System; Light, Dark, System; reduced motion; caption sizes) and accessible inline reset confirmation (`2f01d36`, `9156f93`, `f97740a`).
- **Low-bandwidth audio-only mode** (`low-bandwidth.ts`, `Player.tsx`): plays optional audio-only lecture tracks (`files.audio`) with synchronized slide text while preventing lecture video HTTP probes and downloads (`89a12d2`, `72b5a25`).
- **Evaluation evidence viewer** (`evidence.ts`, `Evidence.tsx`): validates optional `/packs/evidence.json` (`schema_version: 1`) and renders accessible captioned comparison tables and bars without fabricating metrics when absent (`6bd327d`, `72b5a25`).
- **Installable PWA & offline pack caching** (`manifest.webmanifest`, `offline-worker.js`, `offline.ts`, `Offline.tsx`): versioned production service worker caching the app shell and per-pack manifest, captions, slides, description audio, and audio-only lecture files with HTTP byte-range playback support (`bfecbd1`, `72b5a25`).
- **Automated accessibility & playback verification suites**: 83 Vitest unit/component tests and 12 Chromium Playwright + `@axe-core/playwright` tests across dev and Nitro production servers (`c8c1890`, `e8e1241`, `72b5a25`, `ac66493`).

## Release preparation, 16 December 2026

16 December 2026 local release preparation added verified test evidence, prototype timeline and submission drafts. D3 recovery and D4 remain pending. These changes are uncommitted.
