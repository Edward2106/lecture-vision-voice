# Phase B integration and functional verification

**PASS for private preview.** Open [the real lecture](http://127.0.0.1:5188/watch/cs50-binary-search-excerpt) or [the local library](http://127.0.0.1:5188/). The preview binds to loopback and uses the existing production player. A separate listener on port 5189 serves the public application. The preview supplies a private library index and serves only the real pack's manifest, attribution and media. Its extracted files and screenshots reside under the Git-ignored directory `runs/colab-live/cs50-binary-search/`. The real manifest retains CC BY-NC-SA 4.0 and identifies the pack as generated. The existing mock retains its warning.

## Real Chromium results

| Feature | Result | Observation |
| --- | --- | --- |
| Play, pause, resume and seek | PASS | Actual 1716 x 724 video advanced, paused, resumed and sought via transcript and keyboard. |
| Playback rate, volume and mute | PASS | Native media state reflected 1.5x playback, volume-slider adjustment and mute toggle. |
| Seven description WAVs, automatic pause and resume | PASS | Each distinct file emitted playing and ended. The video was paused at each audio start and resumed after each ending. |
| Mixed audio and pause-and-describe modes | PASS | Both delivered real WAVs. All seven authored placements request a pause, including in mixed mode. Real gap ducking could not be exercised on this pack. |
| Off and text-only modes | PASS | Off continued through a trigger without description audio. Text-only updated the polite live region during uninterrupted video. |
| Uncertainty and local edits | PASS | The description log showed the uncertain marker. A browser-local edit survived reload. |
| Captions and synchronization | PASS | Chromium loaded 70 cues. Caption visibility toggled, and seeking to 29.020 seconds selected only the corresponding native cue after the fix. |
| Interactive transcript, linked slides and technical terms | PASS | 70 clickable cues, 70 linked thumbnails and visible marked terms. Selecting a cue updated its current state. |
| Slide navigation | PASS | Two slide buttons. Selecting slide two sought to its manifest timestamp. |
| English, Vietnamese and saved accessibility preferences | PASS | Switched languages in Settings. Vietnamese and reduced-motion selection persisted after reload. |
| Keyboard navigation and shortcuts | PASS | Focused-player Space, K, J, L, M, C, D and question mark exercised. Tab navigation, help-dialog focus containment and Escape worked. |
| Accessible labels and announcements | PASS | Browser role/name selectors found controls, live text changed at a description trigger, and axe reported zero tagged WCAG A/AA violations in one desktop player state. |
| Mobile reflow | PASS | At 375 x 812 CSS pixels the page fit the viewport width; a full-page screenshot was saved. |
| Low-bandwidth audio and offline PWA | PASS | Saved the real pack, disconnected the browser context, reloaded and played lecture audio. No video request. Offline byte range returned HTTP 206. |
| Public mock and library isolation | PASS | Both packs discoverable in private preview; mock warning displayed. Clean public build contains only demo-mock and its index. A build guard rejected synthetic private index and ZIP fixtures. |
| Human screen-reader listening, physical mobile device, other browser engines | NOT TESTED | Chromium semantics, DOM announcements, emulated viewport and automated checks cover a narrower scope than assistive-technology user testing. |

## Description and placement inspection

The private seven-row review compares actual trigger frames, measured WAV lengths, narration context and generated text. Several descriptions repeat the lecturer or announce a table update early. One reads noisy OCR indices; two end mid-explanation. The final description matches the successful search but could identify the highlighted index more clearly. Only the second description is marked uncertain; other entries also contain errors. Trigger timing and source-description quality are separate findings.

The production ASR cache contains 14 silences, with a 1.24-second maximum. The placement code reserves 0.15 seconds at each end, leaving at most 0.94 seconds. Starts can move 0.5 seconds earlier or 2.5 seconds later. The shortest description lasts 4.684 seconds. An independent waveform check found 23 quiet intervals of at least 0.60 seconds at a -35 dBFS RMS threshold; even the longest was only 1.50 seconds. Zero gap placements are expected. The pack and placement algorithm were preserved.

## Fix and evidence

Chromium retained both touching native caption cues after a transcript seek. The player now ends the preceding in-memory display cue one millisecond before a shared boundary. Browser verification at 29.020 seconds and during resumed playback showed only the intended caption. Pack timestamps, transcript seek targets and description scheduling are preserved.

Production build, TypeScript check and 16 targeted Vitest tests passed. The targeted player test covers native cue boundaries. Phase B changed `web/src/components/Player.tsx`, `web/src/test/player.test.tsx`, `web/vite.config.ts`, `web/scripts/private-pack-guard.ts`, this report and the release-progress report. Private helpers and evidence stay under the ignored research directory. Screenshots and review files there include:

- `phase-b-desktop.png`, `phase-b-mobile.png` and `phase-b-frames.jpg`
- `phase-b-description-review.md` and `phase-b-silence.json`
- `phase-b-final.json`, `phase-b-accessibility.json`, `phase-b-build.log` and `phase-b-vitest.log`
- `phase-b-preview.cjs` and `player/packs/cs50-binary-search-excerpt/`

Phase C can begin. Human description review, caption reference verification and competition/media release decisions remain outstanding. Phase B produced no human-gold evaluation scores.
