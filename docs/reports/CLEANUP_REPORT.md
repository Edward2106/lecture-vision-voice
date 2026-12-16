# LectureSight Repository Cleanup & Submission Readiness Report

**Date:** 2026-12-11  
**Branch:** `repo-cleanup` (local only — **not pushed**)

---

## 1. Git State & Commit History

- **Starting state:**
  - Branch: `repo-cleanup` (clean working tree, starting at `ac664936761ac8ac0eee51a0cb030bda62b15bc4`, identical to `phase3`)
  - `main` / `origin/main`: `1dec97864d8d65922da13b96b94f97edac797f7c`
- **History & remote safety:** Zero pushes, zero force-pushes, zero history rewrites, zero deleted branches or remotes.
- **Commits created on `repo-cleanup` (oldest to newest):**
  1. `1050cd9` — `docs(cleanup): add Step 0 repository audit and cleanup plan`
  2. `ebe9515` — `refactor(repo): move web application into web/ directory`
  3. `a21b93f` — `chore(cleanup): remove unused Lovable metadata and template UI components`
  4. `e14ac6d` — `chore(config): update .gitignore and add .env.example, .editorconfig, and CI workflow`
  5. `95ee035` — `docs(legal): add Apache-2.0 LICENSE, NOTICE, CREDITS, THIRD_PARTY_LICENSES, AI_USAGE, and governance docs`
  6. `5a31648` — `docs: rewrite README.md and add consolidated architecture, schema, a11y, test, and limitations guides`
  7. *(Final commit recording this `docs/reports/CLEANUP_REPORT.md` and `docs/reports/DEPENDENCY_LICENSE_INVENTORY.md` link normalization; inspect exact hash via `git log -1 --oneline`)*

---

## 2. Before vs. After Repository Tree & Size

### Tracked Footprint Comparison

| Metric | Before Cleanup (`ac66493`) | After Cleanup (`repo-cleanup`) | Change |
| --- | ---: | ---: | --- |
| **Tracked files** | `133` | `106` | `-27` net (`-47` boilerplate deleted, `+20` legal/CI/config/docs added) |
| **Tracked source bytes** | `779,297` B (~761.0 KiB) | ~`811` KiB | Includes 526-package `docs/reports/DEPENDENCY_LICENSE_INVENTORY.md` (~58 KiB) & full Apache-2.0 `LICENSE` (~11 KiB) |
| **Production CSS bundle (`styles-*.css`)** | `77.51` kB (`13.46` kB gzip) | `30.45` kB (`6.60` kB gzip) | **-60.7% smaller** after removing 43 unreferenced template UI components |
| **Largest tracked file** | `bun.lock` (`165,985` B) | `web/bun.lock` (`165,985` B) | Well under 5 MB and GitHub's 100 MB limit |

### Before Tree (Summary)
```text
lecture-vision-voice/
├── .gitignore, .prettierignore, .prettierrc, AGENTS.md, README.md
├── .lovable/project.json
├── package.json, bun.lock, bunfig.toml, components.json, eslint.config.js
├── tsconfig.json, vite.config.ts, vitest.config.ts, playwright*.config.ts
├── docs/ (phase2-verification-report.md, phase3-progress.md, phase3-verification-report.md)
├── public/ (favicon.ico, robots.txt, manifest.webmanifest, icons/*, packs/*)
├── scripts/ (generate-test-fixtures.mjs, offline-worker.js)
├── src/ (components/* including 46 ui/*.tsx files, context/, hooks/, i18n/, lib/, routes/, test/, types/)
├── e2e/ (phase2.spec.ts)
└── e2e-production/ (accessibility.spec.ts, offline.spec.ts)
```

### After Tree
```text
lecture-vision-voice/
├── README.md
├── LICENSE
├── NOTICE
├── docs/THIRD_PARTY_LICENSES.md
├── docs/reports/DEPENDENCY_LICENSE_INVENTORY.md
├── AI_USAGE.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
├── CHANGELOG.md
├── AGENTS.md
├── .gitignore
├── .env.example
├── .editorconfig
├── .github/
│   └── workflows/ci.yml
├── web/
│   ├── package.json, bun.lock, bunfig.toml, components.json
│   ├── eslint.config.js, .prettierrc, .prettierignore
│   ├── tsconfig.json, vite.config.ts, vitest.config.ts
│   ├── playwright.config.ts, playwright.production.config.ts
│   ├── public/ (favicon.ico, robots.txt, manifest.webmanifest, icons/*, packs/index.json, packs/demo-mock/*)
│   ├── scripts/ (generate-test-fixtures.mjs, offline-worker.js)
│   ├── src/
│   │   ├── components/ (Evidence, Notices, Offline, Player, Preferences, SettingsDialog, usePacks, ui/{dialog,switch,tabs}.tsx)
│   │   ├── context/ (SettingsContext.tsx)
│   │   ├── hooks/ (useAnnouncer.ts, useDescriptionEngine.ts)
│   │   ├── i18n/ (en.json, index.ts, vi.json)
│   │   ├── lib/ (error-capture, error-page, evidence, low-bandwidth, offline, packs, scheduler, settings, storage, utils, vtt)
│   │   ├── routes/ (__root.tsx, index.tsx, about.tsx, evidence.tsx, watch/$id.tsx)
│   │   ├── test/ (13 test files + setup.ts)
│   │   └── types/ (pack.ts)
│   ├── e2e/ (phase2.spec.ts)
│   └── e2e-production/ (accessibility.spec.ts, offline.spec.ts)
└── docs/
    ├── CLEANUP_PLAN.md
    ├── CLEANUP_REPORT.md
    ├── LICENSES.md
    ├── a11y-checklist.md
    ├── architecture.md
    ├── limitations.md
    ├── phase2-verification-report.md
    ├── phase3-progress.md
    ├── phase3-verification-report.md
    ├── schema.md
    └── test-log.md
```

*(Note: `pipeline/`, `notebooks/`, `eval/`, `data/`, and Python `tests/` were not present in the repository and were intentionally not created as empty placeholder directories.)*

---

## 3. Files Moved, Files Deleted & Dependency Audit

### Files Moved (`git mv`, 100% rename similarity across 126 files at time of move)
All web application files were moved from the repository root into `web/`:
- Configs & lockfile: `package.json`, `bun.lock`, `bunfig.toml`, `components.json`, `eslint.config.js`, `.prettierrc`, `.prettierignore`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `playwright.production.config.ts`
- Directories: `public/` → `web/public/`, `scripts/` → `web/scripts/`, `src/` → `web/src/`, `e2e/` → `web/e2e/`, `e2e-production/` → `web/e2e-production/`

### Files Deleted (`git rm`, 47 tracked files)

| Deleted Path | Category / Reason |
| --- | --- |
| `.lovable/project.json` | Leftover Lovable editor template revision metadata |
| `web/src/lib/lovable-error-reporting.ts` | Unused Lovable editor preview telemetry hook (0 imports) |
| `web/src/routes/README.md` | Generic Lovable template routing instructions |
| `web/src/hooks/use-mobile.tsx` | Unused template hook (only imported by unused `sidebar.tsx`) |
| `web/src/components/ui/accordion.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/alert-dialog.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/alert.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/aspect-ratio.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/avatar.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/badge.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/breadcrumb.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/button.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/calendar.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/card.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/carousel.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/chart.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/checkbox.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/collapsible.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/command.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/context-menu.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/drawer.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/dropdown-menu.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/form.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/hover-card.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/input-otp.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/input.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/label.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/menubar.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/navigation-menu.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/pagination.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/popover.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/progress.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/radio-group.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/resizable.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/scroll-area.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/select.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/separator.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/sheet.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/sidebar.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/skeleton.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/slider.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/sonner.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/table.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/textarea.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/toggle-group.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/toggle.tsx` | Unused shadcn/ui template component (0 app/test imports) |
| `web/src/components/ui/tooltip.tsx` | Unused shadcn/ui template component (0 app/test imports) |

### Dependencies Removed
- **Automatically removed:** `0` (`web/package.json` and `web/bun.lock` were kept untouched in lockstep to honor Non-Negotiable Rule 5: *"NEVER delete or modify the content of: ... lockfiles"*, ensuring `bun install --frozen-lockfile` succeeds).
- **Confirmed-unused template dependencies identified for optional human pruning (35 packages):** `@hookform/resolvers`, `@radix-ui/react-accordion`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-avatar`, `@radix-ui/react-checkbox`, `@radix-ui/react-collapsible`, `@radix-ui/react-context-menu`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-hover-card`, `@radix-ui/react-label`, `@radix-ui/react-menubar`, `@radix-ui/react-navigation-menu`, `@radix-ui/react-popover`, `@radix-ui/react-progress`, `@radix-ui/react-radio-group`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-separator`, `@radix-ui/react-slider`, `@radix-ui/react-slot`, `@radix-ui/react-toggle`, `@radix-ui/react-toggle-group`, `@radix-ui/react-tooltip`, `class-variance-authority`, `cmdk`, `date-fns`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-hook-form`, `react-resizable-panels`, `recharts`, `sonner`, `vaul`, `zod` (36 packages total).

---

## 4. Baseline vs. Final Verification Results

| Check | Baseline (Root, `ac66493`) | Final (`web/`, `repo-cleanup`) | Status |
| --- | --- | --- | --- |
| **Vitest (`vitest run`)** | `13 passed (13)` files, `83 passed (83)` tests (`8.39s`, exit `0`) | `13 passed (13)` files, `83 passed (83)` tests (`5.36s`, exit `0`) | **PASS (Equivalent)** |
| **TypeScript (`tsc --noEmit`)** | `0` errors (exit `0`, Node) | `0` errors (exit `0`, verified with both Node and Bun `1.4.5`) | **PASS (Equivalent)** |
| **Production Build (`vite build`)** | Client (`1989` modules, `sw.js` `5.93 kB`, CSS `77.51 kB`), SSR (`90` modules), Nitro (`2022` modules), exit `0` | Client (`1989` modules, `sw.js` `5.93 kB`, CSS `30.45 kB`), SSR (`90` modules), Nitro (`2022` modules), exit `0` (Node & Bun `1.4.5`) | **PASS (Equivalent, smaller CSS)** |
| **Nitro Node Preview + Hydrated Chromium Routes** | Verified in Phase 3 (`ac66493`) | `/` (`h1="Lecture library"`, `mockBanner=true`), `/watch/demo-mock` (`h1="Introduction to Linear Regression (demo pack)"`, `mockBanner=true`), `/about` (`h1="About LectureSight"`), `/evidence` (`h1="Evaluation evidence"`), all HTTP `200` | **PASS** |
| **Playwright Production Offline & A11y Matrix (`playwright.production.config.ts`)** | `6 passed` in Phase 3 | `6 passed` (`en`/`vi` × `light`/`dark` reflow/zoom/spacing/forced-colors + offline WAV playback & byte-range responses) | **PASS** |
| **Markdown Relative Link & Anchor Check** | N/A | `20` Markdown files checked, `0` broken relative file links or heading anchors | **PASS** |
| **Working-Tree Secrets Scan** | `0` secrets | `0` secrets | **PASS** |

---

## 5. Licensing & Provenance Summary

- **Added files:** `LICENSE` (unmodified Apache License 2.0), `NOTICE`, `docs/THIRD_PARTY_LICENSES.md`, `docs/reports/DEPENDENCY_LICENSE_INVENTORY.md`, `docs/THIRD_PARTY_LICENSES.md`, `AI_USAGE.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`.
- **Dependency license audit (`526` installed packages in `web/node_modules/`):**
  - Permissive licenses (`521` packages): `MIT` (444), `ISC` (27), `Apache-2.0` (25), `BSD-2-Clause` (10), `BSD-3-Clause` (9), `BlueOak-1.0.0` (2), `0BSD` (1), `MIT AND ISC` (1), `Python-2.0` (1), `Unlicense` (1).
  - Attribution data (`1` package): `CC-BY-4.0` (`caniuse-lite`, build-time browser compatibility table).
  - Weak file-level copyleft (`4` packages, all `MPL-2.0`, compatible with Apache-2.0 and used only in dev/test/build): `axe-core@4.14.1`, `@axe-core/playwright@4.14.1`, `lightningcss@1.33.0`, `lightningcss-win32-x64-msvc@1.33.0`.
  - **Strong copyleft (`GPL` / `AGPL` / `LGPL`), non-commercial (`NC`), or `UNKNOWN` licenses:** **`0` packages.**
- **Media & font provenance:**
  - Zero third-party lecture videos or audio recordings are tracked in Git.
  - Zero font files are vendored (Atkinson Hyperlegible and Lexend, both `OFL-1.1`, load from Google Fonts).
  - `web/public/packs/demo-mock/slides/s1.svg`–`s3.svg` and `web/public/icons/lecture-*.png` are project-authored assets.
  - `web/public/favicon.ico` (`20,373` bytes) comes from the initial TanStack Start / Lovable template scaffold — flagged below for owner confirmation or replacement.

---

## 6. Secrets & Sensitive-Data Findings

- **API keys, tokens, `.env` files, credentials, student records, personal emails/phones, private Colab/Drive URLs:** **None found** in the working tree or anywhere in Git history (`git log --all -p`). No secret revocation or Git history rewrite is required.
- **Non-secret items noted for owner review:**
  1. `docs/reports/phase2-verification-report.md` (committed on local unpushed branches `phase2-verification` / `phase3` / `repo-cleanup`) contains the local Windows checkout directory path `C:\Users\Ken\Downloads\lecture-vision-voice` and `file:///c:/Users/Ken/...` links. Left unedited per Step 1 rules (*"do not edit their factual content"*).
  2. Historical commits `160ce3c` and `1dec978` on `origin/main` contained the standard public Lovable template project URL `https://lovable.dev/projects/67993a3a-47f8-4adc-aea1-b9463c6c1802` and preview URL `https://lecture-vision-voice.lovable.app` (already removed from current `README.md`).

---

## 7. Needs Human Decision

Before pushing or submitting to Ryze Hacks 2026 / Devpost, please review and decide on the following items:

1. **Owner name & year placeholder:** Replace `[YOUR FULL NAME]` (and confirm `2026`) in [NOTICE](../../NOTICE), [docs/THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md), and [AI_USAGE.md](../../README.md#accessibility-and-privacy). (Optional: add `CITATION.cff` once legal author names are finalized.)
2. **License confirmation:** Confirm **Apache-2.0** for source code (versus MIT) and **CC BY 4.0** as your default license for documentation and self-created demo/evaluation data ([docs/THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md)).
3. **Contact email placeholders:** Fill in `[INSERT CONTACT EMAIL]` in [CODE_OF_CONDUCT.md](https://github.com/Edward2106/lecture-vision-voice/blob/2ccb01e142d818598ace8a593426c43dd01a7ab8/CODE_OF_CONDUCT.md) and `[INSERT SECURITY CONTACT EMAIL]` in [SECURITY.md](../../README.md#accessibility-and-privacy).
4. **Devpost URL & Screenshots:** Replace the `<!-- TODO -->` comments in [README.md](../../README.md) with your public Devpost submission link and real UI screenshots (with descriptive alt text) if desired.
5. **Offline pipeline notebook, models & evaluation results:** If you wish to include the Google Colab notebook (`notebooks/`), Python pipeline (`pipeline/`), or real `web/public/packs/evidence.json` in this repository, strip notebook outputs first (`nbstripout`), verify zero hardcoded keys/Drive IDs, and fill in exact offline ASR/OCR/VLM/TTS model names and licenses in [docs/THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md) and [AI_USAGE.md](../../README.md#accessibility-and-privacy).
6. **Optional dependency pruning (`web/package.json` + `web/bun.lock`):** If you want to remove the 36 unused template packages from `web/package.json` and regenerate `web/bun.lock` (plus optionally rename `"name": "tanstack_start_ts"` to `"lecturesight-web"`), run `bun remove ...` inside `web/` and regenerate `docs/reports/DEPENDENCY_LICENSE_INVENTORY.md`.
7. **Housekeeping & provenance choices:**
   - Confirm whether to keep `AGENTS.md` and `docs/reports/phase3-progress.md` in the public repository.
   - Decide whether to replace `C:\Users\Ken\...` / `file:///c:/Users/Ken/...` in `docs/reports/phase2-verification-report.md` with repo-relative links before pushing.
   - Confirm or replace template `web/public/favicon.ico` with an icon generated from `web/public/icons/lecture-192.png`.
   - Note that moving the web app into `web/` adopts the monorepo submission layout; if you still need automatic two-way sync with the hosted Lovable editor, Lovable expects `package.json` at the repository root.

---

## 8. Checks NOT Performed

- **Python unit tests & `.ipynb` JSON/output validation:** Not applicable because no Python files or `.ipynb` notebooks exist in this repository.
- **Manual screen-reader testing (NVDA, JAWS, VoiceOver, TalkBack):** Not performed.
- **Manual voice-control / dictation testing (Windows Voice Access, Dragon, macOS Voice Control):** Not performed.
- **Physical display inspection under OS-level Windows Contrast Themes:** Not performed (verified via Chromium `forcedColors: "active"` emulation only).
- **Playback verification with real offline-pipeline lecture media (`.mp4` / `.mp3`):** Not performed (verified with synthetic WAV/WebM/WebVTT fixtures and the `demo-mock` pack).
- **Fluent Vietnamese assistive-technology speaker review:** Not performed.
- **User study with blind or low-vision students:** Not performed.
