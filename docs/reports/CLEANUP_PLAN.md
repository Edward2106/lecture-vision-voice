# LectureSight Repository Cleanup Plan (Step 0 Audit)

**Date:** 2026-12-11  
**Branch:** `repo-cleanup` (starting from commit `ac664936761ac8ac0eee51a0cb030bda62b15bc4` on `phase3`; `main` / `origin/main` is at `1dec97864d8d65922da13b96b94f97edac797f7c`)

---

## 1. Current Structure Summary & Baseline Verification

### Current Layout
- The React / TanStack Start web application currently lives at the **repository root** (`package.json`, `bun.lock`, `vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`, `playwright.production.config.ts`, `public/`, `src/`, `scripts/`, `e2e/`, `e2e-production/`).
- Verification documentation lives in `docs/` (`phase2-verification-report.md`, `phase3-progress.md`, `phase3-verification-report.md`).
- **Offline pipeline & evaluation folders (`pipeline/`, `notebooks/`, `eval/`, `data/`, Python `tests/`):** Not present in this Git repository. Per project rules, no empty placeholder directories or fabricated pipeline/evaluation files will be created; documentation will clearly describe how external Colab pipeline outputs (`manifest.json`, media, `evidence.json`) plug into `web/public/packs/`.
- **Tracked footprint before cleanup:** 133 tracked files totaling **779,297 bytes** (~761.0 KiB); Git object store `491.69 KiB` loose + `174.15 KiB` packed.

### Baseline Verification Results (Before Any Changes)
Note: `bun` is not on the global system `PATH` on this Windows host (cached under `%LOCALAPPDATA%\npm-cache\_npx\...\bun.exe`), and Windows Device Guard blocks unsigned `.bin\*.exe` shims when spawned via `cmd.exe`, so commands are verified via direct Node CLI entry points (matching Phase 2 and Phase 3 verification reports):

1. **Unit & Component Tests (`node ./node_modules/vitest/vitest.mjs run`):**
   - `Test Files: 13 passed (13)`
   - `Tests: 83 passed (83)`
   - Exit code: `0`
2. **TypeScript Typecheck (`node ./node_modules/typescript/bin/tsc --noEmit`):**
   - `0` diagnostics
   - Exit code: `0`
3. **Production Build (`node ./node_modules/vite/bin/vite.js build`):**
   - Built client (`1989` modules, including `.output/public/sw.js`), SSR (`90` modules), and Nitro (`2022` modules) cleanly.
   - Exit code: `0`

### Evaluation of Moving Web App into `web/`
- Every path in `vite.config.ts`, `@lovable.dev/vite-tanstack-config` (`process.cwd()`), `tsconfig.json`, `vitest.config.ts` (`__dirname`), `playwright.config.ts`, `playwright.production.config.ts`, `src/styles.css` (`@source "../src"`), `scripts/generate-test-fixtures.mjs`, and `e2e*/*.spec.ts` resolves cleanly relative to `web/` when commands run with `web/` as the working directory.
- Service worker scope (`/sw.js`, `/manifest.webmanifest`, `/packs/...`) remains rooted at `/` of the served web app.
- **Plan:** Move all web application files into `web/` via `git mv` (and relocate local untracked `node_modules/` to `web/node_modules/`), then re-verify Vitest, `tsc --noEmit`, `vite build`, Nitro Node-preset build, and Playwright production checks inside `web/`. *(Human decision note: if the owner intends to continue editing via Lovable's hosted editor sync, Lovable expects `package.json` at the repository root.)*

---

## 2. Top-Level Item Mapping

| Current Top-Level Item | Tracked? | Action | Target Location | Reason |
|---|---|---|---|---|
| `.gitignore` | Yes | **Keep & Rewrite** | `.gitignore` | Expand for `web/` build/cache directories, Python, Jupyter, `.env*`, OS/editor files, `data/raw/`, model weights, and large media. |
| `README.md` | Yes | **Keep & Rewrite** | `README.md` | Rewrite to open-source hackathon submission standard grounded in verified code and reports. |
| `AGENTS.md` | Yes | **Needs decision (Keep)** | `AGENTS.md` | Project AI/Lovable workflow rules file; kept untouched at root and flagged for human decision before public release. |
| `docs/` | Yes | **Keep & Expand** | `docs/` | Retain `phase2-verification-report.md`, `phase3-verification-report.md`, and `phase3-progress.md` verbatim; add `CLEANUP_PLAN.md`, `CLEANUP_REPORT.md`, `LICENSES.md`, `architecture.md`, `schema.md`, `a11y-checklist.md`, `test-log.md`, and `limitations.md`. |
| `.lovable/` | Yes | **Delete** (`git rm`) | *(removed)* | Leftover Lovable template metadata (`.lovable/project.json`), unused by runtime, build, or tests. |
| `package.json` | Yes | **Move** (`git mv`) | `web/package.json` | Web application package manifest; dependencies kept in sync with frozen `bun.lock`. |
| `bun.lock` | Yes | **Move** (`git mv`) | `web/bun.lock` | Web application lockfile; content preserved untouched per Non-Negotiable Rule 5. |
| `bunfig.toml` | Yes | **Move** (`git mv`) | `web/bunfig.toml` | Bun install configuration for the web package. |
| `components.json` | Yes | **Move** (`git mv`) | `web/components.json` | shadcn/ui configuration scoped to `web/src`. |
| `eslint.config.js` | Yes | **Move** (`git mv`) | `web/eslint.config.js` | ESLint configuration for the TypeScript/React web app. |
| `.prettierrc` | Yes | **Move** (`git mv`) | `web/.prettierrc` | Prettier formatting config for the web app. |
| `.prettierignore` | Yes | **Move** (`git mv`) | `web/.prettierignore` | Prettier ignore list for the web app. |
| `tsconfig.json` | Yes | **Move** (`git mv`) | `web/tsconfig.json` | TypeScript config (`@/* -> ./src/*`) for the web app. |
| `vite.config.ts` | Yes | **Move** (`git mv`) | `web/vite.config.ts` | Vite + TanStack Start + offline service-worker build configuration. |
| `vitest.config.ts` | Yes | **Move** (`git mv`) | `web/vitest.config.ts` | Vitest unit/component test configuration. |
| `playwright.config.ts` | Yes | **Move** (`git mv`) | `web/playwright.config.ts` | Playwright dev-server E2E and `axe-core` configuration. |
| `playwright.production.config.ts` | Yes | **Move** (`git mv`) | `web/playwright.production.config.ts` | Playwright Nitro production PWA/offline configuration. |
| `public/` | Yes | **Move** (`git mv`) | `web/public/` | Static web assets, PWA manifest/icons, and `packs/demo-mock` (kept untouched). |
| `scripts/` | Yes | **Move** (`git mv`) | `web/scripts/` | Service worker template (`offline-worker.js`) and synthetic test fixture generator (`generate-test-fixtures.mjs`). |
| `src/` | Yes | **Move & Clean** | `web/src/` | React app routes, player engine, i18n, and Vitest tests (removing confirmed-unused Lovable boilerplate in Step 2). |
| `e2e/` | Yes | **Move** (`git mv`) | `web/e2e/` | Phase 2 Playwright Chromium accessibility and playback test suite (preserved untouched). |
| `e2e-production/` | Yes | **Move** (`git mv`) | `web/e2e-production/` | Phase 3 Playwright production offline and accessibility matrix suite (preserved untouched). |
| `node_modules/` | No (gitignored) | **Move (local disk)** | `web/node_modules/` | Local installed dependencies relocated into `web/` for offline verification. |
| `.output/`, `.tanstack/`, `.wrangler/`, `playwright-report/`, `test-results/`, `test-fixtures/` | No (gitignored) | **Delete stale caches** | *(gitignored)* | Untracked build/test artifacts on disk; cleaned before final verification (`test-fixtures/` regenerates automatically during E2E runs). |

---

## 3. Secrets & Sensitive-Data Scan

Scanned all **133 tracked files** (`git grep`) and the **entire Git commit history across all refs** (`git log --all -p`, commit headers, and remotes) for API keys (`AIza...`, `sk-...`, `ghp_...`, `github_pat_...`, `AKIA...`, `xox...`), JWTs (`eyJ...`), private keys (`BEGIN ... PRIVATE KEY`), `LOVABLE_API_KEY` values, `.env` files, passwords, bearer tokens, Google Drive/Colab/Docs URLs, email addresses, phone numbers, and student data.

### Findings
- **Secrets, API keys, tokens, `.env` files, credentials, student data, Colab/Drive links:** **NONE FOUND** in tracked files or anywhere in Git history.
- **Informational / Non-Secret Findings Flagged for Human Awareness:**
  1. **Local Windows checkout path in `docs/reports/phase2-verification-report.md`:** Commit `e8e1241` (present on local unpushed branches `phase2-verification`, `phase3`, and `repo-cleanup`; *not* on `origin/main`) contains `C:\Users\Ken\Downloads\lecture-vision-voice` in raw test output and `file:///c:/Users/Ken/Downloads/lecture-vision-voice/...` markdown links. Per Step 1 rules (*"Keep verification reports ... do not edit their factual content"*), this file is not modified; the human owner should decide whether to keep as-is or replace `C:\Users\Ken\...` with repo-relative paths before publishing.
  2. **Lovable project URL in historical README (`160ce3c` / `1dec978` on `origin/main`):** Earlier Lovable template commits included the standard public project URL `https://lovable.dev/projects/67993a3a-47f8-4adc-aea1-b9463c6c1802` and preview URL `https://lecture-vision-voice.lovable.app`. These are not secrets or credentials and were already removed from `README.md` in commit `09e7ee9`.
  3. **Commit author emails in Git history:** Only bot/local addresses appear (`noreply@lovable.dev`, `159125892+gpt-engineer-app[bot]@users.noreply.github.com`, `159125892+lovable-dev[bot]@users.noreply.github.com`, `verification@lecturesight.local`, `codex@localhost`). No personal email addresses appear in history.

Because no secrets, credentials, or personal student/owner PII were found, cleanup proceeds directly to Step 1.

---

## 4. Tracked File Size Scan (Top 20 Largest Files)

- **GitHub 100 MB limit check:** Passed (`0` files near 100 MB).
- **Files over 5 MB:** `0` files.
- **Stray video/audio check:** `0` tracked `.mp4`, `.webm`, `.mp3`, or `.wav` files in Git (`public/packs/demo-mock/` ships only `manifest.json` and 3 small SVG slides totaling ~3.8 KiB; synthetic `.wav`/`.webm` test fixtures are generated into gitignored `test-fixtures/`).

| Rank | Size (Bytes) | Size (KiB) | Tracked Path | Notes |
|---:|---:|---:|---|---|
| 1 | 165,985 | 162.1 | `bun.lock` | Lockfile (keep untouched per Rule 5) |
| 2 | 41,429 | 40.5 | `src/components/Player.tsx` | Core accessible lecture player |
| 3 | 36,045 | 35.2 | `docs/reports/phase2-verification-report.md` | Phase 2 verification report (keep untouched) |
| 4 | 24,055 | 23.5 | `src/components/ui/sidebar.tsx` | Unused shadcn template file -> **delete in Step 2** |
| 5 | 23,489 | 22.9 | `src/test/description-engine.test.tsx` | Unit test suite (keep untouched) |
| 6 | 21,642 | 21.1 | `e2e/phase2.spec.ts` | Playwright test suite (keep untouched) |
| 7 | 20,744 | 20.3 | `src/i18n/vi.json` | Vietnamese UI strings |
| 8 | 20,373 | 19.9 | `public/favicon.ico` | Browser favicon referenced in `__root.tsx` |
| 9 | 19,208 | 18.8 | `src/hooks/useDescriptionEngine.ts` | Core audio/TTS/text description engine |
| 10 | 16,787 | 16.4 | `src/i18n/en.json` | English UI strings |
| 11 | 13,046 | 12.7 | `src/components/SettingsDialog.tsx` | Accessible settings dialog |
| 12 | 12,237 | 12.0 | `src/test/low-bandwidth.test.tsx` | Low-bandwidth unit tests (keep untouched) |
| 13 | 11,460 | 11.2 | `src/test/player.test.tsx` | Player component tests (keep untouched) |
| 14 | 11,019 | 10.8 | `docs/reports/phase3-verification-report.md` | Phase 3 verification report (keep untouched) |
| 15 | 10,886 | 10.6 | `src/lib/settings.ts` | Versioned global settings store |
| 16 | 10,570 | 10.3 | `src/components/ui/chart.tsx` | Unused shadcn template file -> **delete in Step 2** |
| 17 | 10,187 | 9.9 | `README.md` | Root README (rewrite in Step 4) |
| 18 | 8,807 | 8.6 | `src/styles.css` | Tailwind v4 & accessible theme tokens |
| 19 | 8,555 | 8.4 | `src/components/ui/menubar.tsx` | Unused shadcn template file -> **delete in Step 2** |
| 20 | 8,475 | 8.3 | `src/test/settings.test.tsx` | Settings unit tests (keep untouched) |

---

## 5. Proposed Deletion List (Grouped)

### A. Generated Artifacts & Caches
- **Tracked in Git:** None (`0` tracked files).
- **Untracked on local disk (clean stale build/report directories and enforce in `.gitignore`):**
  - `.output/`, `.tanstack/`, `.wrangler/`, `playwright-report/`, `test-results/`

### B. Editor & OS Files
- **Tracked in Git:** None (`0` tracked files). Covered in rewritten `.gitignore`.

### C. Duplicate or Unused Assets
- **Tracked in Git:** None removed. Note that `public/icons/lecture-512.png` and `public/icons/lecture-maskable.png` have identical byte content (`3,832` bytes), but both filenames are explicitly required by `public/manifest.webmanifest` (`purpose: "any"` and `purpose: "maskable"`) and hashed by `vite.config.ts` during service-worker generation, so both are retained.

### D. Leftover Lovable Template Boilerplate (47 Tracked Files -> `git rm`)
Verified via static import graph analysis and `git grep` across all source, test, script, and config files:

1. **Lovable metadata & unused editor runtime reporting (3 files):**
   - `.lovable/project.json`
   - `src/lib/lovable-error-reporting.ts` (zero imports; error boundary does not invoke editor telemetry)
   - `src/routes/README.md` (generic Lovable template routing instructions)
2. **Unused template hook (1 file):**
   - `src/hooks/use-mobile.tsx` (only imported by unused `src/components/ui/sidebar.tsx`)
3. **Unused `shadcn/ui` template components (43 files — keeping the 3 actively imported components `dialog.tsx`, `switch.tsx`, `tabs.tsx` plus `src/lib/utils.ts`):**
   - `src/components/ui/accordion.tsx`
   - `src/components/ui/alert-dialog.tsx`
   - `src/components/ui/alert.tsx`
   - `src/components/ui/aspect-ratio.tsx`
   - `src/components/ui/avatar.tsx`
   - `src/components/ui/badge.tsx`
   - `src/components/ui/breadcrumb.tsx`
   - `src/components/ui/button.tsx`
   - `src/components/ui/calendar.tsx`
   - `src/components/ui/card.tsx`
   - `src/components/ui/carousel.tsx`
   - `src/components/ui/chart.tsx`
   - `src/components/ui/checkbox.tsx`
   - `src/components/ui/collapsible.tsx`
   - `src/components/ui/command.tsx`
   - `src/components/ui/context-menu.tsx`
   - `src/components/ui/drawer.tsx`
   - `src/components/ui/dropdown-menu.tsx`
   - `src/components/ui/form.tsx`
   - `src/components/ui/hover-card.tsx`
   - `src/components/ui/input-otp.tsx`
   - `src/components/ui/input.tsx`
   - `src/components/ui/label.tsx`
   - `src/components/ui/menubar.tsx`
   - `src/components/ui/navigation-menu.tsx`
   - `src/components/ui/pagination.tsx`
   - `src/components/ui/popover.tsx`
   - `src/components/ui/progress.tsx`
   - `src/components/ui/radio-group.tsx`
   - `src/components/ui/resizable.tsx`
   - `src/components/ui/scroll-area.tsx`
   - `src/components/ui/select.tsx`
   - `src/components/ui/separator.tsx`
   - `src/components/ui/sheet.tsx`
   - `src/components/ui/sidebar.tsx`
   - `src/components/ui/skeleton.tsx`
   - `src/components/ui/slider.tsx`
   - `src/components/ui/sonner.tsx`
   - `src/components/ui/table.tsx`
   - `src/components/ui/textarea.tsx`
   - `src/components/ui/toggle-group.tsx`
   - `src/components/ui/toggle.tsx`
   - `src/components/ui/tooltip.tsx`

### E. Unused `package.json` Dependencies (Identified, Retained for Lockfile Integrity)
Static import analysis shows 35 packages in `package.json` (`@hookform/resolvers`, 23 unused `@radix-ui/react-*` primitives, `class-variance-authority`, `cmdk`, `date-fns`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-hook-form`, `react-resizable-panels`, `recharts`, `sonner`, `vaul`, `zod`) were installed by the initial Lovable template solely for the unused `shadcn/ui` components above (note: `@tailwindcss/vite`, `@tanstack/router-plugin`, `vite-tsconfig-paths`, `react-dom`, `@types/*`, and `eslint-config-prettier` are required by `@lovable.dev/vite-tanstack-config`, React SSR, TypeScript, and ESLint).

**Why not removed automatically:** Non-Negotiable Rule 5 strictly prohibits modifying lockfiles (*"NEVER delete or modify the content of: ... lockfiles"*). Editing `package.json` without regenerating `bun.lock` breaks `bun install --frozen-lockfile`. Both files are therefore kept in sync and the exact optional `bun remove` command is documented under **Needs Human Decision** in the final report.

### F. Stray Notes / Prompts & Empty Folders
- `.lovable/` folder removed automatically when `.lovable/project.json` is removed via `git rm`.
- `AGENTS.md` and `docs/reports/phase3-progress.md` are retained and listed under **Needs Human Decision**.
