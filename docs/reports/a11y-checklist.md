# Accessibility Checklist & Verification Scope

> **Plain statement on conformance:** LectureSight is engineered toward WCAG 2.2 Level AA criteria and passes automated `axe-core` and Chromium browser checks listed below, **but no WCAG 2.2 AA conformance claim is made**. Automated tooling detects only a subset of accessibility barriers and does not replace testing with real screen readers and blind or low-vision learners.

---

## 1. Implemented & Automated Checks (Verified)

| Area | What Was Implemented & Verified | Automated Evidence |
| --- | --- | --- |
| **Landmarks & Skip Link** | `<header>`, `<nav>`, `<main id="main" tabIndex={-1}>`, `<footer>`, and first-focusable `"Skip to main content"` link across all routes. | `web/e2e/phase2.spec.ts`, `web/e2e-production/accessibility.spec.ts` |
| **Headings** | Exactly one `<h1>` per route (`/`, `/watch/$id`, `/evidence`, `/about`) with logical `<h2>`/`<h3>` nesting. | `web/e2e-production/accessibility.spec.ts` |
| **Keyboard Operation & Shortcut Scoping** | All controls reachable and operable via keyboard; single-key player shortcuts (`Space`/`K`, `J`, `L`, `M`, `C`, `D`, `?`) active only when focus is inside `#player-region` and suppressed inside text inputs/sliders (WCAG 2.1.4). | `web/src/test/player.test.tsx`, `web/e2e/phase2.spec.ts` |
| **Focus Visibility & Modal Focus Return** | `3 px` solid `:focus-visible` outline (`outline-offset: 3px`); Radix dialog focus trapping; `FocusReturnTracker` restores focus to the opener button on `Escape`, `Close`, or `Cancel` across Settings, Shortcuts, and Edit dialogs. | `web/src/components/ui/dialog.tsx`, `web/e2e/phase2.spec.ts`, `web/e2e-production/accessibility.spec.ts` |
| **Live Regions & Uncertainty Warnings** | Non-focus-stealing `role="status"` (`aria-live="polite"`) announcements for player state, mode switches, text-only descriptions, and fallback notices; uncertain descriptions show a visible **Uncertain** badge and speak **"Possibly:"**. | `web/src/hooks/useAnnouncer.ts`, `web/src/test/description-engine.test.tsx` |
| **Target Sizes** | Primary buttons, links, dialog close buttons, switches, and nav items sized to at least `44×44` CSS pixels (`min-h-11 min-w-11`). | `web/e2e/phase2.spec.ts`, `web/e2e-production/accessibility.spec.ts` |
| **Reflow (320 px), 200% Zoom & Text Spacing** | Zero horizontal overflow (`scrollWidth <= clientWidth`) at `320×568`, `375×667`, `640×400` at `200%` CSS zoom, and `1280×800` with WCAG 1.4.12 text-spacing overrides across English and Vietnamese in Light and Dark themes. | `web/e2e/phase2.spec.ts`, `web/e2e-production/accessibility.spec.ts` |
| **Reading Fonts, Themes, Reduced Motion & Forced Colors** | Pre-paint hydration of Light/Dark/System themes and Atkinson Hyperlegible / Lexend / System fonts; `prefers-reduced-motion` and manual Reduce Motion setting collapse transitions to `0.01ms`; `@media (forced-colors: active)` maps tokens to CSS system colors (`Canvas`, `CanvasText`, `ButtonFace`, `ButtonText`, `Highlight`). | `web/src/styles.css`, `web/src/test/settings.test.tsx`, `web/e2e-production/accessibility.spec.ts` |
| **Accessible Data Tables** | `/evidence` renders `<table`> elements with `<caption>`, `<th scope="col">`, and `<th scope="row">` pairing every visual comparison bar with exact tabular figures. | `web/src/components/Evidence.tsx`, `web/src/test/evidence.test.tsx` |
| **Automated `axe-core` WCAG 2.2 AA Scans** | `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` rule tags report `0` violations across Library, Watch (tabs + dialogs), Evidence, and About in Light and Dark themes and English and Vietnamese. | `web/src/test/accessibility.test.tsx`, `web/e2e/phase2.spec.ts`, `web/e2e-production/accessibility.spec.ts` |

---

## 2. Manual & Assistive-Technology Checks NOT Performed

The following checks have **not** been executed and are required before claiming full assistive-technology readiness:

- [ ] **NVDA** (Windows + Chrome / Edge / Firefox) interactive lecture playback and live-region announcement timing check.
- [ ] **JAWS** (Windows) interactive lecture playback and virtual-cursor navigation check.
- [ ] **VoiceOver** (macOS Safari and iOS Safari) playback, dialog focus, and touch-rotor navigation check.
- [ ] **TalkBack** (Android Chrome) playback and touch navigation check.
- [ ] **Voice control / dictation** (Windows Voice Access, Dragon, macOS Voice Control) command activation check.
- [ ] **Physical OS High-Contrast / Windows Contrast Themes** visual inspection on hardware displays (verified only under Chromium `forcedColors: "active"` emulation).
- [ ] **Fluent speaker review of Vietnamese (`vi`) UI translations** for assistive-technology naturalness and academic terminology.
- [ ] **Usability evaluation with blind and low-vision students** listening to full real-pipeline lectures.

See [phase2-verification-report.md](phase2-verification-report.md) and [phase3-verification-report.md](phase3-verification-report.md) for detailed test logs.
