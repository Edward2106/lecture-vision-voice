# LectureSight Phase 2 Verification & Repair Report

**Date:** 2026-12-10  
**Scope:** Phase 2 only (player, description scheduler, description engine, fallback modes, panels, local edits/export, keyboard & WCAG 2.2 AA verification). Phase 3 was **not** started.

---

## 1. Environment & Git State

### Host Environment
- **OS:** Windows (`win32 x64`)
- **Node.js / npm:** `v26.14.0` / `npm.cmd 11.21.3`
- **Bun:** `v1.4.5 (a7733435c)` (invoked via cached `npx bun` binary; `bun` was not globally on `PATH`)
- **System `ffmpeg`:** Not installed on system `PATH` (documented synthetic fixture script created at [generate-test-fixtures.mjs](file:///c:/Users/Ken/Downloads/lecture-vision-voice/scripts/generate-test-fixtures.mjs))
- **Browser Engine for E2E & Accessibility:** Chromium `159.0.8154.6` via `@playwright/test@1.65.2` and `@axe-core/playwright@4.14.1` (`axe-core@4.14.1`)
- **Framework Configuration:** TanStack Start (`@tanstack/react-start@1.168.61`, `@tanstack/react-router@1.170.42`) in SSR + client hydration mode via `@lovable.dev/vite-tanstack-config@2.28.0` and Nitro (`cloudflare-module` build preset); pack manifests and media assets under `public/packs/` are fetched strictly client-side via `@tanstack/react-query` (`useQuery`).

### Starting Git State
- **Starting branch:** `main` (clean working tree, zero uncommitted changes)
- **Starting `HEAD`:** `1dec97864d8d65922da13b96b94f97edac797f7c` (`1dec978 Add project README`)
- **Comparison with last reported commit (`fa16244fcce3ed4046d32ec121f95624068f034a`):** `HEAD` was **1 commit ahead** of `fa16244`; commit `1dec978` modified only [README.md](file:///c:/Users/Ken/Downloads/lecture-vision-voice/README.md) (`+30/-11` lines) with zero source or test changes since `fa16244`.

### Working Branch & Incremental Commits Made (Not Pushed)
- **Active branch:** `phase2-verification` (branched from `1dec97864d8d65922da13b96b94f97edac797f7c`)
- **Commits on `phase2-verification`:**
  1. `608f75c` — `fix(scheduler): widen defensive tick gap for 2x throttled tabs and fix mode-change test`
  2. `9870508` — `fix(engine): harden queue cancellation, pause/play collisions, autoplay fallback, late voices, and unmount volume`
  3. `0b11a5f` — `fix(player,vtt,storage,a11y): harden VTT math parsing, safe storage, dialog target size, and player UI`
  4. `aed4ddf` — `fix(a11y): fix 320px reflow overflow, WCAG 2.5.3 label-in-name, and controlled dialog focus return`
  5. `c8c1890` — `test(a11y,e2e): add axe-core Vitest & Playwright Chromium verification suite and isolated synthetic fixture script`
  6. *(Final report commit adding [phase2-verification-report.md](file:///c:/Users/Ken/Downloads/lecture-vision-voice/docs/phase2-verification-report.md))*

---

## 2. Baseline Reproduction & Diagnosis of the Failing Test

### Baseline Results on `1dec978` (before changes)
- `bunx vitest run`: **16 passed / 1 failed (17 total)**
- `bunx tsc --noEmit`: **Passed (0 errors)**
- Production build (`vite build`): **Passed** (client + SSR + Nitro bundles built cleanly)

### Exact Reproduced Assertion Failure
```text
FAIL  src/test/scheduler.test.ts > scheduler > after a mode change nothing at the current time fires, only later crossings
AssertionError: expected [] to deeply equal [ 'e' ]
 ❯ src/test/scheduler.test.ts:65:41
     63|     const c = resetCursor(5);
     64|     expect(tick(c, 5, all).due).toEqual([]);
     65|     expect(ids(tick(c, 10.1, all).due)).toEqual(["e"]);
```

### Independent Root-Cause Analysis & Final Decision: **BOTH (Test Defect AND Implementation Weakness)**

1. **Why the test failed mechanically:**
   In [scheduler.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/lib/scheduler.ts), `tick(cursor, now, eligible)` contained a forward-jump guard:
   ```ts
   if (now - cursor.t > MAX_TICK_GAP_S) return { cursor: resetCursor(now), due: [] };
   ```
   with `MAX_TICK_GAP_S = 2`. Earlier in [scheduler.test.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/scheduler.test.ts), line 32 explicitly tested that unannounced-jump fallback (`tick({ t: 1, inclusive: false }, 18, all).due -> []`). However, on line 65, the test author reused the shared fixture `all` (where description `"e"` is at `t = 10`) after `resetCursor(5)` and jumped straight from `5` to `10.1` (`Δt = 5.1 s`) in a single `tick()` call without intermediate `timeupdate` ticks, inadvertently tripping `5.1 > MAX_TICK_GAP_S`.

2. **Why `MAX_TICK_GAP_S = 2` was also an implementation defect:**
   - **False-positive seek classification at 2× speed in background tabs:** LectureSight explicitly supports `2×` playback speed (`SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2]`). While foreground `timeupdate` fires roughly at 4–15 Hz (`~0.13–0.5 s` media delta at 2×), browsers throttle timers in background/occluded tabs (common when blind or low-vision students listen to a lecture while taking notes in another window) to ~1 Hz (`1.0 s` wall-clock = **`2.0 s` media time** at `2×`). Any routine main-thread jitter (`> 1.00 s` wall-clock, e.g. `1.05 s × 2 = 2.10 s` media delta) exceeded `MAX_TICK_GAP_S = 2` and **silently dropped descriptions during normal continuous playback**.
   - **False-negative seek classification on small seeks:** Conversely, a real forward seek of `+1.5 s` (e.g., 1–2 steps on the seek slider) has `Δt <= 2 s`, so a time-delta heuristic cannot detect small seeks anyway. Only authoritative `HTMLMediaElement` `seeking` / `seeked` events (and `video.seeking`) accurately detect real seeks of any magnitude.

3. **Resolution Applied:**
   - Kept authoritative `seeking` / `seeked` listeners (plus native `video.seeking` check in [useDescriptionEngine.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/hooks/useDescriptionEngine.ts)) as the primary seek mechanism for seeks of any size.
   - Widened the pure-scheduler defensive fallback `MAX_TICK_GAP_S` from `2` to `5` in [scheduler.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/lib/scheduler.ts) (giving 2.5× headroom for 2× playback in 1 Hz background-throttled tabs while still catching anomalous unannounced jumps `> 5 s`).
   - Updated the mode-change test in [scheduler.test.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/scheduler.test.ts) to step through realistic continuous playback increments (`5 -> 6.25 -> 7.5 -> 8.75 -> 9.75 -> 10.1`), and added three separate unit tests covering: (a) small and large authoritative seeks via `seekCursor`, (b) 2× background-throttled `~2.2 s` continuous playback steps without drops, and (c) unannounced large forward jumps (`> MAX_TICK_GAP_S`).

---

## 3. Defects Found, Severity, Fixes & Test Coverage

| # | Defect Description | Severity | Fix Applied | Covering Test(s) |
|---|---|---|---|---|
| **D1** | `MAX_TICK_GAP_S = 2` in `scheduler.ts` misclassified 2× playback in 1 Hz background-throttled tabs (`~2.0–2.5 s` media steps) as seeks and silently dropped descriptions; mode-change test jumped `5 -> 10.1 s` in one tick. | **High** | Widened defensive `MAX_TICK_GAP_S` to `5`; added `video.seeking` check in `useDescriptionEngine.ts`; updated mode-change test to continuous increments and added dedicated seek vs jump vs 2× tests. | [scheduler.test.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/scheduler.test.ts) |
| **D2** | `useDescriptionEngine.ts` passed hardcoded `null` instead of the active description ID as the 3rd argument to `enqueue(queue, due, activeId)`, bypassing duplicate-active suppression. | **Medium** | Tracked `activeIdRef.current` synchronously and passed it to `enqueue(...)`. | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D3** | Back-to-back `pauseVideo` descriptions called `video.play()` in the first item's `finally` block while `pump()` synchronously called `video.pause()` for the next queued item, causing HTML5 `play()`/`pause()` `AbortError` thrashing or losing `resumeAllowed`. | **High** | Preserved `pausedByEngine` and `resumeAllowed` across consecutive queued `pauseVideo` descriptions so the video pauses once and resumes once after the batch finishes. | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D4** | User-initiated `pause` during playback only cleared `resumeAllowed` without cancelling active audio/speech or pending queued descriptions; `internalPause` was not reset in `cancelAll()`; manual `play` mid-description left pause-mode descriptions speaking at 100% unducked volume over resumed video. | **High** | Called `cancelAll()` on user-initiated `pause`; reset `internalPause`/`internalPlay` in `cancelAll()` and post-task timers; added `play`/`playing` handlers that switch mid-description user `Play` to ducked playback (`30%`) and check due items immediately at `t = 0` or exact seek targets. | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D5** | Browser autoplay rejection (`NotAllowedError` from `audio.play()`) fell through to `speechSynthesis.speak()` (which often fails or hangs silently without user activation) instead of degrading directly to the text-announcement path; `speak()` also lacked a safety timeout for hung OS utterances. | **High** | Distinguished `NotAllowedError` (`"not-allowed"`) in `playAudio()` to degrade directly to polite text announcement with a status message and bounded hold timer; added safety timeout to `speak()`; prevented double `"Possibly:"` speech when `speechPrefix` succeeded before an audio file failed. | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D6** | `speak()` called `window.speechSynthesis.getVoices()` synchronously once and immediately returned `"unavailable"` when `getVoices()` returned `[]` during asynchronous Chromium voice initialization (`voiceschanged` was never awaited). | **High** | Added `loadVoices()` waiting up to `500 ms` (abortable) for `voiceschanged` when `getVoices()` is initially empty, plus mount-time priming, while strictly filtering `v.localService === true` (zero network TTS). | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D7** | Unmounting during ducked playback called `setDucked(false)` on an unmounting component without synchronously restoring `video.volume` to the user's chosen volume. | **Medium** | Passed `volume` into `useDescriptionEngine` and restored `video.volume = effectiveVolume(userVolumeRef.current, false)` synchronously inside `syncVolume(false)` / `cancelAll()` on completion, error, cancel, and unmount. | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D8** | `useAnnouncer.ts` never cleared `message` or `current.current` after the hold timer finished when the queue drained, leaving the Text-only visual banner stuck on screen indefinitely and preventing later identical text from mutating the `aria-live="polite"` region. | **Medium** | Reset `current.current = ""` and `setMessage("")` when `pump()` drains an empty queue, and ignored whitespace-only strings. | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D9** | Route change between `/watch/$id` packs reused `<Player>` without resetting `captionsError`, `videoError`, `videoCheck`, or engine `cursor` (when mode/level stayed unchanged). | **Medium** | Added `key={id}` on `<Player>` in [$id.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/routes/watch/$id.tsx), reset media/caption state at the start of `Player`'s fetch effect, and added `packId` tracking in `useDescriptionEngine`. | [description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) |
| **D10** | `cueText()` in `vtt.ts` stripped `/<[^>]*>/g`, deleting math inequalities such as `"0 < x and x > 1"` in lecture transcripts, and did not decode numeric entities (`&#39;`, `&#x27;`) or multi-blank-line separators. | **Medium** | Scoped tag stripping to valid WebVTT tags/timestamps, added single-pass decimal/hex numeric + punctuation entity decoding, and split on `/\n(?:[ \t]*\n)+/`. | [vtt-storage.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/vtt-storage.test.tsx), [player.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/player.test.tsx) |
| **D11** | `Preferences.tsx` called `localStorage.getItem`/`setItem`/`removeItem` without `try/catch` or `window` guards — throwing an uncaught `SecurityError` / `TypeError` and crashing every page when browser storage is blocked or undefined. | **High** | Wrapped all storage operations in `Preferences.tsx` and `storage.ts` inside `try/catch` with `typeof window === "undefined"` SSR guards and safe defaults. | [vtt-storage.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/vtt-storage.test.tsx) |
| **D12** | `Back 10 s` / `Forward 10 s` and `J` / `L` shortcuts computed offsets from lagging React `time` state instead of `videoRef.current.currentTime`; `C` toggled captions even when `captionsError` was present; letter shortcuts were blocked when focus was on radio buttons inside `#player-region`; uncertain items lacked an explicit visible badge alongside `"Possibly:"`. | **Medium** | Added `seekBy(delta)` reading `videoRef.current.currentTime`, guarded `C` when `captionsError` is truthy, allowed non-Space shortcuts on radio/checkbox controls inside `#player-region`, and rendered a visible `Uncertain` text badge + `"Possibly: "` prefix. | [player.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/player.test.tsx), [phase2.spec.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/e2e/phase2.spec.ts) |
| **D13** | **WCAG 2.2 SC 2.5.8 (Target Size Minimum) & SC 2.4.7 (Focus Visible):** Modal `Close` (`X`) button in `dialog.tsx` measured `18×18 px` (`< 24×24 px` AA minimum and `< 44×44 px` design target), and `dialog.tsx` / `tabs.tsx` used `outline-hidden`, suppressing the 3 px focus outline in `forced-colors: active`. | **High (A11y)** | Sized `DialogPrimitive.Close` to `min-h-11 min-w-11` (`44×44 px`) and removed `outline-hidden` overrides in `dialog.tsx` and `tabs.tsx` so the 3 px `:focus-visible` outline renders in standard and High Contrast (`forced-colors`) modes. | [phase2.spec.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/e2e/phase2.spec.ts) |
| **D14** | **WCAG 2.2 SC 1.4.10 (Reflow):** At `320 px` viewport width, `/watch/$id` overflowed horizontally by `11 px` (`scrollWidth = 331 px > 320 px`) due to browser default `fieldset { min-inline-size: min-content }` and non-wrapping control labels. | **High (A11y)** | Added `min-w-0` on player sections/container/`<fieldset>`, `flex-wrap` and `max-w-full` on control labels/selects/range inputs, and `break-words` on `ErrorNotice`. | [phase2.spec.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/e2e/phase2.spec.ts) |
| **D15** | **WCAG 2.2 SC 2.5.3 (Label in Name — Serious):** `LectureCard` link in `src/routes/index.tsx` had visible text `"Open lecture"` but `aria-label="Open <title>"` (omitting `"lecture"`), failing voice-control activation and `axe-core` `label-content-name-mismatch`. | **High (A11y)** | Updated `aria-label` to `` `Open lecture: ${lecture.title}` `` (and slide jump buttons to `` `Go to ${formatTime(s.t)}, slide ${i + 1}` ``) so visible text leads the accessible name contiguously. | [phase2.spec.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/e2e/phase2.spec.ts), [player.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/player.test.tsx) |
| **D16** | **WCAG 2.2 SC 2.4.3 (Focus Order — Dialog Focus Return):** Both Watch modals (`Keyboard shortcuts` and `Edit description`) used controlled `<Dialog open={...}>` without `<DialogTrigger>`. Radix `DialogContent` overrode `FocusScope` unmount restore and called `triggerRef.current?.focus()` (`null`), dropping focus to `document.body` whenever either dialog closed. | **High (A11y)** | Captured the active opener element before `FocusScope` mounts (`FocusReturnTracker` in `dialog.tsx` plus explicit opener refs in `Player.tsx`) and restored focus in `onCloseAutoFocus`. | [phase2.spec.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/e2e/phase2.spec.ts) |

---

## 4. Documented Scheduling & Description Engine Policies

Implemented and enforced in [scheduler.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/lib/scheduler.ts) and [useDescriptionEngine.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/hooks/useDescriptionEngine.ts):
1. **`t = 0` descriptions:** `initialCursor()` starts at `{ t: 0, inclusive: true }`. On playback start (`playing` / `timeupdate`), a description at `t = 0` fires once immediately, advancing the cursor to `{ t: now, inclusive: false }`.
2. **Seeking to exact timestamp `d.t`:** `seekCursor(target)` sets `{ t: Math.max(0, target), inclusive: true }`. Seeking to `d.t` while playing fires `d` once immediately upon `seeked`; seeking to `d.t` while paused holds the inclusive cursor without speaking while paused, then fires `d` once when the user presses Play.
3. **Forward & backward seeks:** Authoritative `seeking` and `seeked` events cancel active/queued work and reset the cursor via `seekCursor(video.currentTime)`. Forward seeks skip crossed descriptions; backward seeks allow descriptions at or after the new position to fire again when crossed.
4. **Duplicate suppression:** `enqueue(queue, due, activeId)` drops any description ID already queued or currently active, and `tick()` returns `inclusive: false` at `now` so repeated `timeupdate` events at the same timestamp never re-fire.
5. **Overlaps & `gap`/`pause` collisions:** Only one description runs at a time (`busy`). Collisions queue in deterministic `(t, priority, id)` order. Consecutive `pauseVideo` descriptions keep the video paused smoothly across the batch without play/pause thrashing; a `gap` followed by a `pause` runs ducked first, then pauses the video for the `pause` item and auto-resumes afterward.
6. **Queue cancellation:** `cancelAll()` increments the generation token, aborts the active `AbortController`, cancels `speechSynthesis`, clears `useAnnouncer`, empties `queue`, and restores volume on: seek, user pause, video ended, mode change, detail-level change, route/pack change, disable, and unmount.
7. **Volume ducking:** Ducks to `30%` (`DUCK_FACTOR = 0.3`) of the user's chosen volume (`effectiveVolume`). User volume changes mid-duck immediately update ducked output and become the target restored volume on completion, error, cancel, or unmount.
8. **Pause-and-describe & user Play/Pause mid-description:** Auto-resumes only if the video was playing before the engine paused it and the user neither manually paused nor sought. Pressing Play mid-description switches to ducked playback while finishing; pressing Pause mid-description cancels active/queued descriptions and leaves the video paused.
9. **Stale async callbacks:** Guarded by both per-run `AbortSignal` and monotonic `generation.current` check so late `ended`, `error`, `onend`, `onerror`, or promise callbacks cannot mutate state.
10. **Autoplay & local-only speech fallbacks:** `NotAllowedError` on `audio.play()` degrades directly to the polite text-announcement path with a status message and bounded hold timer. Missing/errored audio degrades to local-only `window.speechSynthesis` (`pickLocalVoice` requiring `v.localService === true`, waiting up to `500 ms` for `voiceschanged`), which degrades to polite text announcement if unavailable or failed.

---

## 5. Exact Commands Run & Actual Verification Results

> **Note on Windows binary execution:** `bun` was invoked via the cached `npx bun` binary (`...\bun\bin\bun.exe`). On this Windows host, Windows Device Guard blocks unsigned `.exe` wrapper shims inside `node_modules\.bin\*.exe` when spawned via `cmd.exe` (`bun run build`), whereas `bun --bun x vite build` and `node .\node_modules\vite\bin\vite.js build` run Vite directly and succeed cleanly with exit code `0`.

### 1. Unit, Hook, Component & Vitest `axe-core` Suite
**Command:**
```powershell
bunx vitest run
```
**Actual Output:**
```text
 RUN  v4.1.12 C:/Users/Ken/Downloads/lecture-vision-voice

 ✓ src/test/scheduler.test.ts (16 tests) 7ms
 ✓ src/test/packs.test.ts (4 tests) 4ms
 ✓ src/test/description-engine.test.tsx (12 tests) 49ms
 ✓ src/test/vtt-storage.test.tsx (7 tests) 70ms
 ✓ src/test/app-routing.test.tsx (1 test) 5ms
 ✓ src/test/player.test.tsx (2 tests) 502ms
 ✓ src/test/accessibility.test.tsx (2 tests) 822ms

 Test Files  7 passed (7)
      Tests  44 passed (44)
```

### 2. TypeScript Typecheck
**Command:**
```powershell
bunx tsc --noEmit
```
**Actual Output:**
```text
Exit code: 0 (0 errors)
```

### 3. Production Build (Client + SSR + Nitro) & Production Pack Isolation Check
**Command:**
```powershell
bun --bun x vite build
```
**Actual Output:**
```text
vite v8.1.7 building client environment for production...
✓ 1976 modules transformed.
.output/public/assets/styles-QwCD5hU8.css    75.78 kB │ gzip:  13.08 kB
.output/public/assets/evidence-DIwmItik.js    0.47 kB │ gzip:   0.32 kB
.output/public/assets/about-BO7-kZOT.js       2.23 kB │ gzip:   0.99 kB
.output/public/assets/routes-BMFo1rPr.js      2.90 kB │ gzip:   1.12 kB
.output/public/assets/usePacks-CVY2cwbK.js   12.11 kB │ gzip:   4.59 kB
.output/public/assets/_id-BxufHVix.js       111.16 kB │ gzip:  36.09 kB
.output/public/assets/index-DJuX_T0-.js     345.29 kB │ gzip: 110.21 kB
✓ built in 930ms

vite v8.1.7 building ssr environment for production...
✓ 79 modules transformed.
✓ built in 615ms

[nitro] √ Generated public .output/public
vite v8.1.7 building nitro environment for production...
✓ 2018 modules transformed.
✓ built in 1.46s
Exit code: 0
```
- Verified `.output/public/packs/` and [public/packs/index.json](file:///c:/Users/Ken/Downloads/lecture-vision-voice/public/packs/index.json) contain **only** `demo-mock` (`manifest.json`, `slides/s1.svg..s3.svg`). Synthetic test fixtures are completely excluded from production output and `axe-core` / `@playwright/test` are absent from production bundles.

### 4. Synthetic Test Fixture Generator
**Command:**
```powershell
node scripts/generate-test-fixtures.mjs
```
**Actual Output:**
```text
[TEST FIXTURE] Wrote synthetic fixtures to C:\Users\Ken\Downloads\lecture-vision-voice\test-fixtures\synthetic-pack
[TEST FIXTURE] ffmpeg is not installed on PATH; generated WAV audio, WebVTT captions, SVG slide, and manifest.json.
Exit code: 0
```

### 5. Real-Browser Chromium Playwright + `@axe-core/playwright` Suite
**Command:**
```powershell
node .\node_modules\@playwright\test\cli.js test
```
**Actual Output:**
```text
Running 3 tests using 1 worker

  ok 1 [chromium] › e2e\phase2.spec.ts:167:3 › Phase 2 Real-Browser Accessibility & Playback Verification › Step 5: WCAG 2.2 AA axe-core scans on Library, About, Evidence, and Watch (missing media + tabs + dialogs, Light & Dark) (13.4s)
  ok 2 [chromium] › e2e\phase2.spec.ts:243:3 › Phase 2 Real-Browser Accessibility & Playback Verification › Step 6: 320px reflow, 200% zoom, WCAG 1.4.12 text-spacing, keyboard focus & dialog focus return, reduced-motion, forced-colors (7.2s)
  ok 3 [chromium] › e2e\phase2.spec.ts:374:3 › Phase 2 Real-Browser Accessibility & Playback Verification › Step 3 & Step 7: Real browser playback across Audio mixed, Pause-and-describe, and Text-only modes with synthetic TEST FIXTURE (8.1s)

  3 passed (31.9s)
Exit code: 0
```

---

## 6. Files Changed

### Application Source Files Modified
- [src/lib/scheduler.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/lib/scheduler.ts) — Widened defensive `MAX_TICK_GAP_S` from `2` to `5` and documented seek/tick policy.
- [src/hooks/useAnnouncer.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/hooks/useAnnouncer.ts) — Cleared active announcement state after hold drain so banners clear and repeated identical announcements re-trigger `aria-live`.
- [src/hooks/useDescriptionEngine.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/hooks/useDescriptionEngine.ts) — Fixed active-ID deduplication, consecutive `pauseVideo` batching, user pause cancellation, mid-description user Play/Pause handling, `NotAllowedError` autoplay fallback, late `voiceschanged` loading, utterance hang timeout, `packId` reset, and synchronous unmount volume restoration.
- [src/lib/vtt.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/lib/vtt.ts) — Preserved math `<` / `>` inequalities while stripping WebVTT tags, decoded numeric/named entities, and handled multi-blank-line separators.
- [src/lib/storage.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/lib/storage.ts) — Added SSR `window` guards and array rejection in `validateSettings`.
- [src/components/Preferences.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/components/Preferences.tsx) — Wrapped all `localStorage` calls in `try/catch` with `window`/`document` guards.
- [src/components/Player.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/components/Player.tsx) — Reset media/caption state per pack, added `seekBy` from live `video.currentTime`, improved keyboard shortcut scoping and caption-error handling, added visible `Uncertain` text badge + `"Possibly:"` prefix, preserved dialog opener focus return, fixed WCAG 2.5.3 slide button label, and fixed 320 px `<fieldset>` reflow.
- [src/components/Notices.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/components/Notices.tsx) — Added `break-words` to `ErrorNotice` to prevent narrow-viewport URL overflow.
- [src/components/ui/dialog.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/components/ui/dialog.tsx) — Upgraded Close button target size to `44×44 px` (`min-h-11 min-w-11`), preserved visible focus outlines, and added `FocusReturnTracker` for controlled dialogs without `DialogTrigger`.
- [src/components/ui/tabs.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/components/ui/tabs.tsx) — Removed `outline-hidden` so 3 px `:focus-visible` outlines remain visible in standard and `forced-colors` modes.
- [src/routes/index.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/routes/index.tsx) — Fixed `LectureCard` `"Open lecture"` link `aria-label` for WCAG 2.5.3 Label in Name.
- [src/routes/watch/$id.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/routes/watch/$id.tsx) — Keyed `<Player key={id} ... />` on route param `id`.

### Test, Tooling & Documentation Files Added / Modified
- [src/test/setup.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/setup.ts) — Added in-memory `localStorage` shim for Node 26 + jsdom workers and stubbed `HTMLCanvasElement.prototype.getContext`.
- [src/test/scheduler.test.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/scheduler.test.ts) — Corrected mode-change continuous-playback test and added small/large seek, unannounced jump, 2× throttled playback, `pickLocalVoice`, and `spokenText` tests.
- [src/test/description-engine.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/description-engine.test.tsx) — New 12-test suite covering `useAnnouncer` and `useDescriptionEngine` policies and fallbacks.
- [src/test/vtt-storage.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/vtt-storage.test.tsx) — New 7-test suite covering WebVTT edge cases, storage corruption/`SecurityError` resilience, `Preferences`, `human_edit` overrides, and JSON export format.
- [src/test/player.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/player.test.tsx) — New component integration tests covering missing media, custom controls, transcript `aria-current` & seek, keyboard shortcut focus scoping, local edit dialog, JSON download, and slides.
- [src/test/accessibility.test.tsx](file:///c:/Users/Ken/Downloads/lecture-vision-voice/src/test/accessibility.test.tsx) — New Vitest `axe-core` structural accessibility suite across tabs and dialogs.
- [scripts/generate-test-fixtures.mjs](file:///c:/Users/Ken/Downloads/lecture-vision-voice/scripts/generate-test-fixtures.mjs) — Isolated synthetic `TEST FIXTURE` generator writing outside `public/packs/` into gitignored `test-fixtures/synthetic-pack/`.
- [playwright.config.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/playwright.config.ts) & [e2e/phase2.spec.ts](file:///c:/Users/Ken/Downloads/lecture-vision-voice/e2e/phase2.spec.ts) — Real Chromium E2E + `@axe-core/playwright` WCAG 2.2 AA, responsive/reflow/zoom/text-spacing, keyboard/focus-return, media-query, network-guard, and synthetic media playback verification suite.
- [package.json](file:///c:/Users/Ken/Downloads/lecture-vision-voice/package.json), [bun.lock](file:///c:/Users/Ken/Downloads/lecture-vision-voice/bun.lock), [.gitignore](file:///c:/Users/Ken/Downloads/lecture-vision-voice/.gitignore) — Added dev-only `axe-core`, `@playwright/test`, `@axe-core/playwright`, `test:e2e`/`test:fixtures` scripts, and gitignored `test-fixtures/`, `playwright-report/`, `test-results/`.
- [docs/phase2-verification-report.md](file:///c:/Users/Ken/Downloads/lecture-vision-voice/docs/phase2-verification-report.md) — This verification report.

---

## 7. Automated vs. Browser Checks Performed & Checks NOT PERFORMED

> **Important Distinction:** Automated `axe-core` scans catch roughly 30–50% of WCAG issues (programmatic ARIA roles, contrast ratios, label associations, target rules) and **do not** prove full WCAG 2.2 AA conformance.

### Verified in Real Chromium Browser (Playwright) & Inspection
- **Automated `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` including real-browser color contrast):** Passed with 0 violations on `/`, `/about`, `/evidence`, `/watch/demo-mock` (missing media), and `/watch/synthetic-fixture` across `Transcript`, `Description log`, and `Slides` tabs, with `Keyboard shortcuts` and `Edit description` dialogs open, in both **Light** and **Dark** themes.
- **Responsive & Reflow (`320×568`, `375×667`, `640×400` / 200% zoom, `1280×800`):** Verified `scrollWidth <= clientWidth` (zero horizontal scrolling) across Library, About, and Watch pages.
- **WCAG 1.4.12 Text Spacing Overrides:** Injected 1.5× line-height, 0.12em letter-spacing, 0.16em word-spacing, and 2em paragraph bottom margin at `1280×800` and `375×667`; verified zero horizontal overflow and zero `axe-core` violations.
- **Keyboard-only Operation & Focus Management:** Verified `"Skip to main content"` first Tab stop and Enter activation to `#main`; verified `>= 3 px` solid `:focus-visible` outlines; verified modal focus trapping while open and focus restoration to the opener button when closed via `Escape` or `Cancel`; verified `role="status"` announcements do not steal focus; verified single-key player shortcuts (`Space`, `K`, `J`, `L`, `M`, `C`, `D`, `?`) only activate inside `#player-region` (WCAG 2.1.4).
- **Media Queries:** Verified `prefers-reduced-motion: reduce` collapses transition/animation durations to `0.01ms` and `forced-colors: active` preserves solid focus outlines and notice/banner borders.
- **Runtime Network & Telemetry Guard:** Verified zero external network requests other than `fonts.googleapis.com` / `fonts.gstatic.com` across all routes and actions.

### Checks Explicitly **NOT PERFORMED**
- **Real assistive-technology testing with NVDA (Windows): NOT PERFORMED**
- **Real assistive-technology testing with JAWS (Windows): NOT PERFORMED**
- **Real assistive-technology testing with VoiceOver (macOS / iOS): NOT PERFORMED**
- **Real assistive-technology testing with TalkBack (Android): NOT PERFORMED**
- **Real voice-control dictation testing (Windows Voice Access / Dragon / macOS Voice Control): NOT PERFORMED**
- **OS-level Windows Contrast Themes interactive visual inspection on physical display: NOT PERFORMED** (tested via Chromium `forcedColors: "active"` emulation only)
- **End-to-end playback with real offline-pipeline lecture MP4/MP3 output: NOT PERFORMED** (`public/packs/demo-mock` ships without `video.mp4`, `captions.vtt`, or `audio/*.mp3`; playback was verified using clearly labelled synthetic `TEST FIXTURE` WebM/WAV/VTT assets only)

---

## 8. Short Manual Verification Checklist for Human Reviewer

1. **Start local preview:** Run `bun run dev` (or `node ./node_modules/vite/bin/vite.js dev`) and open the printed `http://localhost:...` URL.
2. **Screen reader pass (NVDA + Chrome/Edge or Firefox on Windows; VoiceOver + Safari on macOS):**
   - Press `Tab` from top of Library (`/`) -> confirm `"Skip to main content"` is announced and `Enter` moves to `<main>`.
   - Confirm `"MOCK DATA: not real pipeline output"` is announced on `demo-mock` in Library and Watch (`/watch/demo-mock`), along with clear missing-video and missing-transcript alerts.
   - Navigate to `Description log` tab -> press `Edit` on any item -> verify NVDA/VoiceOver announces the dialog title, traps Tab inside the dialog, saves locally as edited, and returns focus to the `Edit` button on close.
3. **Real lecture media pass (once real or local pack media files are placed in a local pack folder):**
   - Test all four modes (`Off`, `Audio (mixed)`, `Pause and describe`, `Text only`) and `Detail` (`All descriptions` vs `Essential only`).
   - Confirm `Audio (mixed)` ducks lecture audio to 30% of your selected volume slider level and restores cleanly.
   - Confirm `Pause and describe` pauses the lecture, speaks `"Possibly: ..."` on uncertain descriptions, and resumes automatically unless you manually paused or sought.
   - Test keyboard shortcuts (`Space`/`K`, `J`, `L`, `M`, `C`, `D`, `?`) inside the player group vs outside in the Transcript tab, confirming they never hijack screen-reader browse/virtual-cursor keys.
4. **Windows Contrast Themes & 200%/400% browser zoom:** Enable a Windows Contrast Theme (e.g., *Night Sky* or *Aquatic*) and 200%–400% browser zoom; confirm all controls, active transcript cue indicator, and focus rings remain unmistakable.

---

## 9. Unresolved Limitations & Blockers

1. **Demo pack ships without media files by design:** `public/packs/demo-mock/` contains `manifest.json` and `slides/s1.svg..s3.svg`, without `video.mp4`, `captions.vtt`, or `audio/*.mp3`. Missing media is handled gracefully with accessible notices; real lecture media must be supplied manually by the user when testing real pipeline output.
2. **Host `ffmpeg` and global `bun` availability:** `ffmpeg` is not installed on system `PATH` on this machine (documented in `scripts/generate-test-fixtures.mjs`; Playwright E2E synthesizes an in-memory `<canvas>` WebM fixture alongside generated PCM WAV tones), and Windows Device Guard on this host blocks unsigned `node_modules/.bin/*.exe` shims when invoked via `cmd.exe` (use `bun --bun x vite build` or `node ./node_modules/vite/bin/vite.js build` on Device-Guard-restricted Windows machines).
3. **On-device TTS voice availability varies by OS/browser:** Because `pickLocalVoice` strictly rejects cloud/network voices (`localService === false`) to uphold the zero-external-request privacy rule, browsers or Linux containers with zero local OS speech voices installed automatically degrade missing-audio descriptions to polite `aria-live` text announcements with a visible status message.
4. **No certified WCAG compliance claim:** Passing `axe-core` and Playwright browser checks reduces technical accessibility defects significantly, but full WCAG 2.2 AA evaluation requires manual assistive-technology testing with blind and low-vision users (listed as `NOT PERFORMED` above).
