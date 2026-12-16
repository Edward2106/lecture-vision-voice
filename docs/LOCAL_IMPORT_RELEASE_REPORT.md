# Local import and branding release verification

Recorded 17 December 2026 Asia/Saigon, following the first public deployment. The implementation extends the existing application and player; no inference or evaluation experiments were rerun.

| Check | Actual result |
| --- | --- |
| Python pytest | 42 passed using existing `.venv` and FFmpeg on the process PATH |
| Vitest | 110 passed across 17 files |
| TypeScript | `tsc --noEmit` passed |
| Development Chromium suite | All 9 passed; the 3 new import cases also passed after the final focus fix |
| Production/PWA suite | All 7 passed, including 4 English/Vietnamese/light/dark accessibility/reflow cases and imported-pack offline playback |
| Node and Cloudflare production builds | Passed; public pack guard active |
| Public-safe changes and Markdown links | No credential-pattern matches or missing local Markdown targets in the reviewed change set |
| Private real-pack integration | Jaccard pack: 22,407,955-byte local test ZIP, 54 entries; video advanced, native captions had 65 cues, reload preserved it, zero uploads |
| Original public manual demo | Existing playback/captions/descriptions preserved by the player regression checks |

The private test archive was assembled solely from the original D3 archive's `pack/` subtree, preserving asset bytes. Original experiment archives and frozen outputs were not modified. The test ran only on localhost with no restricted screenshots or public uploads. Its local evidence lives under ignored `runs/import-verification/`. This does not constitute a new experimental result or human validation.

Implementation files: `web/src/lib/import-zip.ts`, `import-worker.ts`, `local-packs.ts`, `components/LocalLectures.tsx`, the existing pack loader/Player/Watch/Library, bilingual dictionaries, service-worker build integration and branding assets. The source manifest and attribution assets stay inside IndexedDB. IDs are isolated, writes atomic, object URLs scoped to Watch lifetime, and low-bandwidth mode does not resolve video.

Confirmed fixes during verification: use local GET instead of unsupported HEAD for Blob URLs; restore focus after React removes `disabled`; disable file selection until hydration; make production test origin configurable; retain direct incomplete-fixture tests while hiding the fixture from Library. The Python/web interoperability subprocess test now has a 30-second timeout because a concurrent Windows test run exceeded the old 5-second budget; assertions are unchanged.

Branding uses original vector ear geometry and two sound waves. Favicon SVG/ICO/16/32 PNG, 180 Apple Touch Icon, 192/512 PWA PNG, padded maskable 512 icon and 1200×630 social preview are checked in. Metadata is LectureSight with “Accessible lecture player with audio descriptions and enhanced captions.” The header icon is decorative and uses system colors in forced-colors mode. Asset-byte hashing updates the service-worker cache version. No AI-use disclosure or original history was removed.

Limits and supported formats are documented in [LOCAL_LECTURE_IMPORT.md](LOCAL_LECTURE_IMPORT.md). Imported codecs still depend on the browser. Browser storage can be restricted or evicted. Icons and install metadata are automatically validated; physical iOS/Android home-screen installation and every launcher/theme combination are not claimed as tested. Automated accessibility checks do not establish WCAG conformance. Existing Google Fonts requests remain; imported files and text are not uploaded.

Production target remains https://lecturesight.ngocky-2601.workers.dev using the authorized free Cloudflare configuration in [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). Release commands use a feature-branch PR and history-preserving merge. Final deployment/live verification evidence is retained locally under `runs/github-release/`; no private artifacts are added to the release.
