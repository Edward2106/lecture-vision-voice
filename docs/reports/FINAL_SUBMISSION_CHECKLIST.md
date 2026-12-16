# Submission checklist
- [x] Prepare timeline from actual commits.
- [x] Disclose prototype and AI assistance.
- [x] Prepare English Devpost draft and demo script.
- [x] Recover four D3 packs with hashes and private backups.
- [x] Save D4 exploratory results and new-pack playback smoke checks.
- [x] Reconcile production browser checks with Node preset.
- [ ] Finish media, voice and model rights review.
- [ ] Owner supplies Ryze ID, approval evidence and eligibility confirmation.
- [ ] Record demo and supply link.
- [x] Owner authorized commits, push, merge, public visibility and free deployment; completed.
- [ ] Owner reviews and submits Devpost manually.

Official deadline is 17 December 2026 at 23:45 PST, equivalent to 18 December at 14:45 Asia/Saigon. [Official dates](https://ryzehacks.devpost.com/details/dates)


Final approval gates are media/voice rights, staged-change and push approval, deployment approval, a recorded demo link, Ryze Submission ID and Devpost submission. The current complete real-pack public-demo status is BLOCKED. The existing public mock demonstration is available for truthful interface capture.


A self-created manually prepared demonstration is now available at /watch/manual-flowchart-demo. Record it with the manual and mock labels visible. It is separate from the real research pipeline results.


## Completed public release checkpoint

Supersedes earlier approval/deployment blockers. The owner explicitly authorized cleanup, push, history-preserving merge, safe remote-branch deletion, public visibility and free deployment. PR [#4](https://github.com/Edward2106/lecture-vision-voice/pull/4) merged as `40fb44a62574b3cff2b9b5742493a8244b2c0587`; both CI jobs passed on main in [run 49874289127](https://github.com/Edward2106/lecture-vision-voice/actions/runs/49874289127). The only remote branch is `main`; five deleted remote tips were first verified as ancestors of main and backed up locally under `backup/remote-*`. No history or original timestamps were rewritten.

Public repository: https://github.com/Edward2106/lecture-vision-voice

Live application: https://lecturesight.ngocky-2601.workers.dev

Public playable example: https://lecturesight.ngocky-2601.workers.dev/watch/manual-flowchart-demo — original, manually prepared slides and synthetic eSpeak narration, explicit manual/mock labels. Harvard/Wikimedia research packs and model weights remain private. Four optional documents were removed from the current tree only: AI_USAGE.md, CONTRIBUTING.md, SECURITY.md, CHANGELOG.md. Essential AI disclosure, contribution/security guidance and attribution were retained. Historical copies remain in Git.

Verification: Python 42 passed; web 91 passed; TypeScript passed; Cloudflare production build and private-pack guard passed. The Storage mock test fix passed Linux CI. Live Chromium checks cover four HTTPS routes, nine media assets, advancing video, one caption track, pause/resume descriptions, linked transcript, mobile layout, settings/language, zero video requests in low-bandwidth mode and saved offline reload. No page errors or axe violations were detected in the four tested mobile page states; this is not a WCAG conformance claim. Logs and screenshots remain under ignored `runs/github-release/`.

Remaining: record and link the demo video, enter Ryze Submission ID and confirm eligibility/organizer evidence, review and submit Devpost manually. Public distribution of real research packs still requires outstanding rights clearance. No experiments were rerun and no new purchases were made. Human-verified metrics and student-comprehension improvements are not claimed.
