# Accessibility, privacy and limitations

## Implemented support

LectureSight provides semantic page landmarks, a skip link, keyboard navigation, scoped player shortcuts, focus-managed dialogs, captions, seekable transcripts and slide links. Description modes are mixed audio, pause-and-describe, text only and off. Users can adjust caption size, fonts, theme, motion, interface language and audio-only playback. Uncertain drafts carry explicit labels; grounding scores are not displayed as measured accuracy.

The interface is available in English and Vietnamese. Lecture media and imported text are not automatically translated. Recorded description audio falls back to an available local-device speech voice, then to text if playback or a local voice is unavailable.

## Verified scope

The local-import release recorded 42 passing Python tests, 110 passing Vitest tests, 9 development Chromium cases and 7 production/PWA cases. Browser checks include captions and scheduling, local import/persistence/deletion, focus return, mobile reflow, zoom, text spacing, light/dark themes, reduced motion, emulated forced colors, and English/Vietnamese routes. Live production checks covered import/offline playback and four language/theme accessibility cases. The ear icon was observed on a Brave tab and in its PWA installation dialog after updating the old service worker.

Automated axe checks found no violations in the tested states. This is not a WCAG conformance claim. Human NVDA/JAWS/VoiceOver/TalkBack testing, learner studies and physical iOS/Android home-screen installation are not verified. See [the latest feature verification](reports/LOCAL_IMPORT_RELEASE_REPORT.md), [earlier checklist](reports/a11y-checklist.md) and [historical test log](reports/test-log.md).

## Privacy and storage

No runtime AI, upload service, accounts, analytics or telemetry were added. Existing Google Fonts requests remain. Preferences and edits use localStorage; built-in offline assets use Cache Storage; imported packs use browser IndexedDB and scoped Blob URLs. Imported files and text are not sent to a server or copied into public assets.

Imports have documented compressed/expanded limits, path and type validation, CRC checks and atomic storage. Browser quota failures leave no partially listed pack. Deleting an imported lecture removes its stored assets, metadata and local description edits. Browser data can still be cleared, restricted or evicted, so retain the original ZIP. See [import safety and supported formats](reports/LOCAL_LECTURE_IMPORT.md).

Low-bandwidth mode loads separate lecture audio and does not resolve or request video. Saved built-in packs omit full video; imported complete ZIPs retain their video locally. Offline reopening requires a cached application shell and visited route. Codec support, local speech voices, autoplay rules and storage capacity depend on the device/browser.

## Research limitations

OCR and generated descriptions can misread numbers, equations, layout and visual meaning. Confidence labels and lexical grounding checks do not establish semantic truth. Processing is not a replacement for professional description or institutional accommodations. Current exploratory results are mixed and reference annotations remain unverified. No student comprehension gain is claimed; see [evaluation](evaluation.md).

The [historical limitations record](reports/limitations.md) preserves earlier implementation constraints. Later import and release reports supersede its older fixture/library and storage descriptions.
