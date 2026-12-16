# Development timeline

Official submissions run from 10 December 2026 at 08:00 UTC to 18 December 2026 at 07:45 UTC. In Vietnam this is 10 December 15:00 through 18 December 14:45. The event rules and dates page agree on the PST boundary. [Official dates](https://ryzehacks.devpost.com/details/dates)

The owner reports organizer Ehan KH approved inclusion of the prototype provided the timeline is disclosed and Git history remains public. This statement is user-supplied. Preserve the original approval message for judging.

## Recorded commits

- 160ce3c · 2026-12-09T12:40:48Z · template: tanstack_start_ts_current-326412bbbf0a
- 7f66d99 · 2026-12-09T17:46:39Z · Add LectureSight library, about and placeholder pages with demo mock pack
- 2e27e8a · 2026-12-09T17:52:46Z · Add description scheduler, captions parser, settings storage and playback coordinator (player UI pending)
- fa16244 · 2026-12-10T00:22:41Z · Add full lecture player with descriptions, transcript, slides, edits and scheduler tests
- 1dec978 · 2026-12-10T06:40:51Z · Add project README
- 608f75c · 2026-12-10T14:12:26+07:00 · fix(scheduler): widen defensive tick gap for 2x throttled tabs and fix mode-change test
- 9870508 · 2026-12-10T14:15:21+07:00 · fix(engine): harden queue cancellation, pause/play collisions, autoplay fallback, late voices, and unmount volume
- 0b11a5f · 2026-12-10T14:18:56+07:00 · fix(player,vtt,storage,a11y): harden VTT math parsing, safe storage, dialog target size, and player UI
- aed4ddf · 2026-12-10T14:34:09+07:00 · fix(a11y): fix 320px reflow overflow, WCAG 2.5.3 label-in-name, and controlled dialog focus return
- c8c1890 · 2026-12-10T14:34:16+07:00 · test(a11y,e2e): add axe-core Vitest & Playwright Chromium verification suite and isolated synthetic fixture script
- e8e1241 · 2026-12-10T14:36:22+07:00 · docs(phase2): add Phase 2 verification and accessibility repair report
- 2f01d36 · 2026-12-10T14:44:49+07:00 · feat(settings): add typed versioned global settings store with legacy migration and DOM/TTS application
- 9156f93 · 2026-12-10T14:50:26+07:00 · feat(i18n): add typed English and Vietnamese translation layer and retrofit all UI routes and components
- f97740a · 2026-12-10T14:53:39+07:00 · feat(settings-ui): add accessible SettingsDialog with header/player triggers and inline reset confirmation
- 89a12d2 · 2026-12-10T15:26:56+07:00 · feat(player): restore audio-only playback and prevent video requests
- 6bd327d · 2026-12-10T15:29:03+07:00 · feat(evidence): validate offline evaluation sections and present accessible comparisons
- bfecbd1 · 2026-12-10T15:35:57+07:00 · feat(offline): cache the production shell and validated lecture audio and text
- 09e7ee9 · 2026-12-10T15:37:10+07:00 · docs: explain LectureSight packs, evidence, offline behavior and verification
- 72b5a25 · 2026-12-10T23:40:34+07:00 · fix(phase3): verify media lifecycle, offline assets and accessible reflow
- ac66493 · 2026-12-10T23:41:44+07:00 · docs(phase3): record final verification and manual checks
- 1050cd9 · 2026-12-11T00:27:36+07:00 · docs(cleanup): add Step 0 repository audit and cleanup plan
- ebe9515 · 2026-12-11T00:30:07+07:00 · refactor(repo): move web application into web/ directory
- a21b93f · 2026-12-11T00:32:04+07:00 · chore(cleanup): remove unused Lovable metadata and template UI components
- e14ac6d · 2026-12-11T00:33:24+07:00 · chore(config): update .gitignore and add .env.example, .editorconfig, and CI workflow
- 95ee035 · 2026-12-11T00:36:45+07:00 · docs(legal): add Apache-2.0 LICENSE, NOTICE, CREDITS, THIRD_PARTY_LICENSES, AI_USAGE, and governance docs
- 5a31648 · 2026-12-11T00:39:11+07:00 · docs: rewrite README.md and add consolidated architecture, schema, a11y, test, and limitations guides
- f418769 · 2026-12-11T00:44:37+07:00 · docs(cleanup): add final verification report and normalize license link
- 23f2315 · 2026-12-11T00:56:14+07:00 · feat(pipeline): add M1 schemas, config, cache, FFmpeg ingest, ASR, and VTT export
- 072219a · 2026-12-11T00:59:06+07:00 · feat(pipeline): add M2 slide change detection, thumbnails, and OCR interface
- f7e4863 · 2026-12-11T01:01:50+07:00 · feat(pipeline,eval): add M3 deixis gap detector, gold schema validator, and annotation helper
- e24ce0e · 2026-12-11T01:04:02+07:00 · feat(pipeline): add M4 LLM/VLM providers, silence-budgeted describe, and grounding verifier
- a4f345d · 2026-12-11T01:07:50+07:00 · feat(pipeline,test): add M5 TTS, placement, export_pack, and Vitest compatibility cross-check
- 083e83a · 2026-12-11T01:10:55+07:00 · feat(eval,cli): add M6 matching metrics, Wilson CIs, slide baseline, QA proxy, and CLI
- f912ce9 · 2026-12-11T08:00:06+07:00 · docs(pipeline): add M7 Colab notebook, pipeline guide, license updates, CI job, and report
- bba38d7 · 2026-12-11T08:18:00+07:00 · feat(captions): add slide-OCR term biasing and 2-line CPS caption formatting
- 1fe17e5 · 2026-12-11T08:18:25+07:00 · feat(eval): add deterministic caption WER and reference-term recall evaluator
- 50b08df · 2026-12-11T08:25:10+07:00 · feat(web): add backward-compatible slide-linked transcript view with highlighted terms
- 0ec04a4 · 2026-12-11T08:27:40+07:00 · docs(captions): update pipeline/schema docs, Colab wrapper, and add CAPTIONS_REPORT
- d9ec1b7 · 2026-12-11T13:27:52+07:00 · fix(colab): repair repository bootstrap, input validation, and notebook execution workflow

Commits before 10 December 08:00 UTC form the pre-event prototype. Later commits listed above fall within the official period. Local experiments and preparation on 12–16 December also fall within that period, but are uncommitted and have their own recorded logs. Subsequent changes require their actual dates to be added at release. A commit timestamp establishes a repository record, not independent proof of effort or authorship.


Final release preparation recorded on 16 December 2026 adds licensing distinctions, visible aggregate Evidence results and public-build isolation checks. This date is within the official event period. No post-event development is currently recorded. Future revisions after 18 December 2026 07:45 UTC must be marked post-event with their actual commit dates.


Final handoff on 16 December 2026 adds the original manually prepared flowchart demo and local release commits with their actual system timestamps. Original commits remain intact. Public push and deployment are pending approval.


Post-release improvement recorded at `2026-12-17T02:17:17+07:00` (local system time): browser-local lecture ZIP import, incomplete-fixture library cleanup and original ear branding. This work follows the first production release; it does not retroactively alter prototype or experiment dates. It is not being labeled post-event: compare the actual timestamp with the disclosed event cutoff. No original history was rewritten.


Documentation cleanup recorded at `2026-12-17T02:47:42+07:00` after the local-import release: README rewritten, current guides separated from historical reports, license attribution consolidated, and disposable root files removed. No experimental outputs were changed or models rerun. The timestamp is still within the recorded hacking period; no post-event work is being claimed. Earlier pending-release entries are historical checkpoints; PRs #4–#6 and public deployment are complete.
