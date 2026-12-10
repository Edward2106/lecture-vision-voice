# Known Limitations & Caveats

LectureSight is an open-source research and hackathon prototype built for **Ryze Hacks 2026**. Users, educators, and reviewers should be aware of the following technical, accessibility, and evaluation limitations.

---

## 1. AI Description Accuracy & Professional Audio Description

- **Offline AI outputs can be wrong:** Slide OCR and vision-language models used in offline pack generation can misread mathematical notation, misinterpret chart trends, or omit crucial visual nuances.
- **Uncertainty labels reduce—but do not eliminate—risk:** Descriptions flagged `"uncertain"` display an **Uncertain** badge and speak `"Possibly:"`, and students or instructors can edit descriptions locally and export corrected JSON, but `"high"` confidence labels can still contain errors.
- **Not a replacement for human accommodation:** LectureSight does not replace trained audio describers, tactile graphics, accessible source LaTeX/MathML slide decks, or institutional disability services.

---

## 2. Accessibility Verification Boundaries

- **No WCAG conformance claim:** While automated `@axe-core/playwright` (`wcag22aa`), `320 px` reflow, `200%` zoom, text-spacing, keyboard-navigation, `prefers-reduced-motion`, and `forced-colors` emulation tests pass in Chromium, **manual testing with NVDA, JAWS, VoiceOver, TalkBack, voice dictation tools, and blind or low-vision students has not yet been performed**.
- **Simultaneous speech collision with screen readers:** During live playback, `aria-live="polite"` status announcements or fallback speech may compete with a user's screen reader speech rate and verbosity preferences until tuned with real assistive-technology users.
- **Vietnamese UI translation review:** Vietnamese (`vi`) interface translations were verified for structural key parity and layout reflow, but still require review by a fluent Vietnamese screen-reader user for natural assistive-technology phrasing.

---

## 3. Repository Contents, Demo Pack & Evaluation Caveats

- **Demo pack ships without playable media by design:** `web/public/packs/demo-mock/` includes `manifest.json` and three SVG slides (`s1.svg`–`s3.svg`), intentionally omitting `video.mp4`, `captions.vtt`, and `audio/*.mp3`. It displays a persistent **`MOCK DATA: not real pipeline output`** banner and graceful missing-media notices so mock numbers are never mistaken for real pipeline output.
- **Offline pipeline & evaluation datasets are external:** This repository contains the web player (`web/`). No `eval/results/` directory or `web/public/packs/evidence.json` file is shipped in the repository by default; `/evidence` truthfully reports *"No evaluation data yet"* until real evaluation output is supplied.
- **Evaluation metric caveats (when `evidence.json` is supplied):** Offline precision/recall/F1 on small gold-annotated clip sets and automated QA proxy scores measure pipeline behavior on test clips—they do **not** measure student comprehension or real-world learning outcomes for blind learners.

---

## 4. Browser, TTS & Offline Storage Constraints

- **On-device fallback voice availability:** To prevent leaking lecture text to cloud TTS providers, `pickLocalVoice` accepts only browser voices with `localService === true`. Systems without local OS voices installed (common on minimal Linux setups) automatically fall back to polite text-only announcements.
- **Offline cache scope & eviction:** Offline pack caching intentionally excludes full lecture `.mp4` videos to avoid exhausting browser storage quotas; offline audio playback requires packs that provide an audio-only track (`files.audio`) and Low-bandwidth mode. Browser storage eviction, private/incognito windows, or non-HTTPS origins (other than `localhost` / `127.0.0.1`) disable or clear Cache Storage.
- **Local-only description edits:** Edits made in the player are stored in browser `localStorage` (`lecturesight-edits:<id>`) on that device only unless exported via **Download descriptions (JSON)**.
