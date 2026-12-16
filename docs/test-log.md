# Automated Test & Verification Log

This log summarizes the automated verification suites included in `web/` and links to the full phase verification reports.

---

## Test Suites in `web/`

1. **Vitest Unit, Hook, Component & Pipeline-Compatibility Suite (`web/src/test/*.test.{ts,tsx}` — 14 files, 84 tests):**
   - `scheduler.test.ts` (16 tests): monotonic timeline cursor, exact-timestamp seeks, backward/forward seeks, `2×` background-throttled ticks, priority ordering, `pickLocalVoice`, and `"Possibly:"` prefix formatting.
   - `description-engine.test.tsx` (12 tests): `Audio (mixed)` 30% ducking, consecutive `Pause and describe` batching, user Play/Pause cancellation, `NotAllowedError` autoplay fallback, `voiceschanged` async voice discovery, and unmount volume restoration.
   - `low-bandwidth.test.tsx` (10 tests): audio-only playback without video HTTP probes, synchronized slide tracking, state preservation when toggling modes, byte-savings estimation, and strict pack-path confinement.
   - `offline.test.ts` (9 tests): Cache Storage pack saving, partial availability, MIME/HTML fallback rejection, quota errors, and cache removal.
   - `evidence.test.tsx` (9 tests): `evidence.json` (`schema_version: 1`) validation, 404/HTML missing state, partial invalid sections, and accessible comparison tables.
   - `vtt-storage.test.tsx` (7 tests): WebVTT parsing (preserving math `<` and `>` inequalities and numeric HTML entities), `localStorage` `SecurityError` resilience, local description edits, and JSON export.
   - `settings.test.tsx` (5 tests) & `settings-dialog.test.tsx` (1 comprehensive integration + `axe-core` test): versioned settings persistence, legacy migration, DOM attribute application, and inline reset confirmation.
   - `i18n.test.tsx` (5 tests): English/Vietnamese key parity, pluralization/interpolation, and live language switching.
   - `packs.test.ts` (4 tests): manifest validation, malformed-item skipping, and SPA fallback handling.
   - `player.test.tsx` (2 integration tests), `accessibility.test.tsx` (2 `axe-core` tests), `app-routing.test.tsx` (1 route-tree test), and `pipeline-compat.test.ts` (1 live Python-to-TypeScript compatibility test verifying `parseManifest`, `parseVtt`, `validAsset`, and `parseEvidence`).

2. **Playwright Development Browser Suite (`web/e2e/phase2.spec.ts` — 6 tests in Phase 3):**
   - Real Chromium WCAG 2.2 AA `@axe-core/playwright` scans across routes, tabs, and modals in Light and Dark themes.
   - `320 px` reflow, `200%` zoom, WCAG 1.4.12 text-spacing overrides, keyboard focus rings, dialog focus restoration, `prefers-reduced-motion`, and `forced-colors` emulation.
   - Real HTML5 media playback across `Audio (mixed)`, `Pause and describe`, `Text only`, and low-bandwidth audio-only modes using synthetic fixtures generated into `web/test-fixtures/` (with zero video network requests in audio-only mode and zero external requests other than Google Fonts).

3. **Playwright Production Offline & Accessibility Matrix (`web/e2e-production/*.spec.ts` — 6 tests):**
   - `offline.spec.ts`: Runs against the Nitro Node production server (`http://127.0.0.1:4180`), caches a synthetic pack via the service worker, disconnects Chromium (`context.setOffline(true)`), reloads `/watch/...` and `/` offline, plays cached WAV audio, and verifies HTTP `206` byte-range and `416` responses plus cache removal.
   - `accessibility.spec.ts`: Exercises all four routes and dialogs across English and Vietnamese, Light and Dark themes, `320 px` reflow with text-spacing overrides, and `640 px` at `200%` zoom with `forced-colors: active`.

4. **Python Offline Pipeline & Evaluation Suite (`tests/test_m1_*.py`–`test_m7_*.py` — 7 files, 24 passing tests + 1 optional live-FFmpeg test):**
   - Verifies JSON Schema and `safeAssetPath` parity, YAML config & run metadata, FFmpeg ingestion error/command handling, ASR disk caching & silence extraction, WebVTT cue splitting, block-SSIM & histogram slide detection, JPEG thumbnails (`\xff\xd8\xff`), OCR fallback, Stage A deixis rules, Stage B LLM JSON retry & uncertain fallback, silence-budgeted descriptions, numeric/entity grounding formulas, PCM WAV synthesis (`RIFF....WAVE`), conflict-free gap/pause placement, hand-computed detection & Wilson 95% intervals, exact-match QA proxy, empty-gold CLI refusal, and Colab notebook JSON/output hygiene.

---

## Detailed Verification Reports

- [Phase 2 Verification & Accessibility Repair Report](phase2-verification-report.md)
- [Phase 3 Verification Report](phase3-verification-report.md)
- [Phase 3 Recovery Progress Log](phase3-progress.md)
- [Repository Cleanup & Submission Verification Report](CLEANUP_REPORT.md)
- [Offline Pipeline & Evaluation Implementation Report](PIPELINE_REPORT.md)

## Release preparation, 16 December 2026

16 December 2026 verification passed 42 pytest, 86 Vitest, 6 development Chromium on retry and 6 production Chromium with NITRO_PRESET=node-server. TypeScript and both production presets compiled. Default Cloudflare output requires its generated preview adapter. Detailed limits are in PHASE_E2_FINAL_VERIFICATION_REPORT.md.
