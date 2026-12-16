# Private product integration

Four real packs are served through the loopback-only proxy at http://127.0.0.1:5190/. The proxy reads ignored experiment folders and forwards the existing application from port 3000. All four manifest routes, real videos and caption tracks loaded in Chromium. Playback advanced with readyState 4 and correct lecture durations.

For a selected actual cue in each pack, video paused, the description text appeared, the actual WAV completed and video resumed. Repeating the cue in text-only mode kept video running. Private screenshots and JSON evidence are under runs/phase-d/experiments/. No confirmed player defect required a product change.

All four real packs subsequently passed saved-audio playback after network disconnection. Each low-bandwidth test recorded zero video requests. Evidence is in experiments/private-offline.json. The existing E2 suite covers remaining modes, keyboard controls and missing assets with synthetic fixtures. Exhaustive all-cue timing and independent-pack edit/export combinations remain unverified. Human listening and screen-reader review remain pending. Public media clearance remains pending.
