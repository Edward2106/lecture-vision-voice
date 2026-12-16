# Project report
The application, offline pipeline and first private real CS50 pack exist. C3.3 improvements have regression coverage. D2 independent inputs and references are frozen. All four D3 archives were recovered and verified on Windows with separate private backups. D4 exploratory temporal and QA comparisons are saved. Four private player smoke tests passed.

Current checks include 42 Python tests with FFmpeg, 86 Vitest tests, TypeScript and production build. Development Chromium passed 6/6 on retry after the first run missed a short-lived description state. Production results require their own report.

The CS50 findings are exploratory and include unfavorable OCR-bias and QA results. Independent exploratory comparison is complete. Human gold remains pending. Publication depends on rights clearance and owner approval.


Final release audit — the public Evidence page now includes only aggregate experimental results with visible exploratory and AI-assisted reference labels. Complete real lecture packs remain private pending the asset and voice decisions in FINAL_LICENSE_AUDIT.md. The public demo keeps its visible mock label.


Final release review adds public aggregate Evidence labels and research-pack isolation tests. A new narrow-screen table overflow was reproduced and corrected. Full real-pack public redistribution remains blocked by rights verification. See RELEASE_READINESS_REPORT.md and FINAL_LICENSE_AUDIT.md.


## Completed public release checkpoint

Supersedes earlier approval/deployment blockers. The owner explicitly authorized cleanup, push, history-preserving merge, safe remote-branch deletion, public visibility and free deployment. PR [#4](https://github.com/Edward2106/lecture-vision-voice/pull/4) merged as `40fb44a62574b3cff2b9b5742493a8244b2c0587`; both CI jobs passed on main in [run 49874289127](https://github.com/Edward2106/lecture-vision-voice/actions/runs/49874289127). The only remote branch is `main`; five deleted remote tips were first verified as ancestors of main and backed up locally under `backup/remote-*`. No history or original timestamps were rewritten.

Public repository: https://github.com/Edward2106/lecture-vision-voice

Live application: https://lecturesight.ngocky-2601.workers.dev

Public playable example: https://lecturesight.ngocky-2601.workers.dev/watch/manual-flowchart-demo — original, manually prepared slides and synthetic eSpeak narration, explicit manual/mock labels. Harvard/Wikimedia research packs and model weights remain private. Four optional documents were removed from the current tree only: AI_USAGE.md, CONTRIBUTING.md, SECURITY.md, CHANGELOG.md. Essential AI disclosure, contribution/security guidance and attribution were retained. Historical copies remain in Git.

Verification: Python 42 passed; web 91 passed; TypeScript passed; Cloudflare production build and private-pack guard passed. The Storage mock test fix passed Linux CI. Live Chromium checks cover four HTTPS routes, nine media assets, advancing video, one caption track, pause/resume descriptions, linked transcript, mobile layout, settings/language, zero video requests in low-bandwidth mode and saved offline reload. No page errors or axe violations were detected in the four tested mobile page states; this is not a WCAG conformance claim. Logs and screenshots remain under ignored `runs/github-release/`.

Remaining: record and link the demo video, enter Ryze Submission ID and confirm eligibility/organizer evidence, review and submit Devpost manually. Public distribution of real research packs still requires outstanding rights clearance. No experiments were rerun and no new purchases were made. Human-verified metrics and student-comprehension improvements are not claimed.
