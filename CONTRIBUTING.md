# Contributing to LectureSight

Thank you for your interest in improving LectureSight! Because LectureSight serves blind and low-vision students, accessibility, honesty about limitations, and zero-telemetry privacy are core engineering requirements for every contribution.

---

## Prerequisites

- **Bun** (`>= 1.3`, matching `web/bun.lock` and `web/bunfig.toml`)
- **Node.js** (`^20.19.0` or `>= 22.12.0`, required by Vite 8 and Playwright)
- **Chromium** (installed via Playwright for end-to-end and `axe-core` browser tests)

---

## Local Setup

All web application commands run inside the `web/` directory:

```bash
cd web
bun install --frozen-lockfile
bunx playwright install chromium
bun run dev
```

> **Windows Device Guard note:** On Windows machines that block unsigned `.exe` shims under `node_modules/.bin/`, invoke the Node CLI entry points directly from `web/`:
> ```powershell
> cd web
> node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 4173 --strictPort
> ```

---

## Required Checks Before Opening a Pull Request

Run all checks from `web/`:

```bash
cd web
bunx tsc --noEmit
bunx vitest run
bun run build
bunx playwright test
```

To verify the production SSR server, service worker, and offline pack caching:

```bash
cd web
NITRO_PRESET=node-server bun run build
bunx playwright test -c playwright.production.config.ts
```

---

## Branch & Pull Request Guidelines

1. Create a focused feature or bugfix branch from `main` (for example, `fix/transcript-focus` or `docs/pack-guide`).
2. Keep commits small, logical, and descriptive (Conventional Commits such as `fix(a11y): ...`, `feat(player): ...`, `docs: ...` are preferred).
3. Never commit secrets, `.env` files, build outputs (`.output/`), Playwright artifacts, or unlicensed third-party lecture videos/audio.
4. Keep the web player strictly offline-capable and privacy-preserving: **no runtime AI API calls, no analytics/telemetry, no auth/accounts, and no external network requests other than Google Fonts**.

---

## Accessibility Expectations

Every UI change must uphold LectureSight's baseline accessibility rules (see [docs/a11y-checklist.md](docs/a11y-checklist.md)):

- **Semantic landmarks & headings:** Preserve `<header>`, `<nav>`, `<main id="main">`, `<footer>`, the `"Skip to main content"` link, and a single `<h1>` per route with logical heading hierarchy.
- **Keyboard & focus:** All controls must be operable with a keyboard alone, expose a clear `:focus-visible` indicator (`>= 3 px` outline, including in `forced-colors: active`), never create keyboard traps, and restore focus to the opener when dialogs close. Single-key player shortcuts must stay scoped inside `#player-region` (WCAG 2.1.4).
- **Target size & reflow:** Interactive controls should meet at least `44×44` CSS pixels where practical (minimum `24×24` px), and pages must reflow cleanly down to `320` CSS pixels width and `200%` zoom with WCAG 1.4.12 text-spacing overrides without horizontal overflow.
- **Honest labeling:** Never present mock data without the `MOCK DATA: not real pipeline output` banner, never present `grounded_score` as measured accuracy, and never claim certified WCAG conformance without documented assistive-technology evaluation.

By submitting a contribution, you agree that your code contributions are licensed under the repository's [Apache License 2.0](LICENSE) and documentation contributions under [CC BY 4.0](docs/LICENSES.md).
