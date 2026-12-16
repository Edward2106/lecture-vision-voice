# Final verification

The current Windows run passed 42 Python tests with FFmpeg available, 86 Vitest tests, TypeScript noEmit and production compilation. Logs are in ignored runs/final-* files.

Development Chromium passed 6/6 on retry. The initial run passed 5/6 and missed the short-lived uncertain description display. The retry used FFmpeg on PATH. No code change was justified by this single transient result.

The default Cloudflare production build passed compilation. Starting its entry using Node failed because the generated target was cloudflare-module. Rebuilding with NITRO_PRESET=node-server produced a compatible local server. All six production tests passed, covering English and Vietnamese in light and dark themes, reflow, spacing, zoom, system preferences, saved audio, byte ranges, offline hydration and missing media.

The existing development suite covers axe checks on routes and dialogs, keyboard focus restoration, forced colors, reduced motion and 320px layout. The prior Phase B report records 375px private real-pack inspection. New independent-pack playback remains pending D3 recovery. Human screen-reader testing and comprehensive accessibility conformance remain unverified.

Evidence rendering tests passed. No new exploratory result was published into the public pack index. D4 statistics remain pending.

The local Node preview returned HTTP 200 for /, /about, /evidence and /watch/demo-mock. A probe of /settings returned 404. Settings are presented by the existing dialog flow rather than a standalone route. The preview listens on port 3000 by default.

A subsequent targeted regression run passed 8 tests covering cue-frame evidence and pack/TTS placement. The first attempt was blocked during fixture setup by sandbox access to the Windows temp directory. The authorized rerun passed. Four new real packs also passed the private media smoke checks in E1.


Final release run passed 42 Python tests, 91 Vitest tests, TypeScript noEmit, the Node production build, 6 development Chromium tests and 6 production accessibility/PWA tests. The production test expectation was updated for the third Evidence table. A subsequent 320px overflow failure was fixed through fixed table layout and wrapping. The production suite then passed in English and Vietnamese, light and dark, both zoom levels and forced-color/reduced-motion settings. Logs are in runs/release-final/.
