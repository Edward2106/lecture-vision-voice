# Final release readiness

## READY

- Four D3 packs and logs are locally verified with matching remote SHA-256 and private backups.
- D4 mixed temporal and model-QA findings are documented with AI-assisted UNVERIFIED provenance.
- The public Evidence page displays only aggregate values, distinguishes the CS50 development example and retains negative findings.
- Apache-2.0 source is isolated from model weights and lecture media.
- The public build index contains only demo-mock with its visible mock label.
- The build guard rejects the four restricted research IDs in directories and metadata.
- The public notebook has stripped outputs and execution counts.
- The staged source, tests and documentation have a path classification and limited secret scan.
- The Node production artifact is deployable through its verified Nitro configuration.
- English submission and short demo drafts, actual timeline and exact launch commands are prepared.

## BLOCKED

- No complete real pack has sufficient redistribution clearance. Header/component mapping and exact Lessac checkpoint/output rights remain unresolved.
- Model use, model redistribution and output distribution are distinct in FINAL_LICENSE_AUDIT.md. The Qwen weight revision is known, while the voice revision was not captured.
- The public mock example supports truthful interface demonstration. A complete public real-inference video/audio demonstration remains blocked.
- Owner approval is required for commits/push, deployment and Devpost submission. Demo recording and Ryze ID remain owner inputs.
- Human verification of the references remains pending. Current reports are explicitly exploratory.

## Reviewable changes

All candidate paths are classified in runs/release-final/path-classification.csv. Research ZIPs, ignored logs and model outputs are excluded. The staging area holds only reviewed source, tests, notices and documentation. No release commit has been made. Preserve the original commit history.

Three commit groups are prepared as pipeline, web and documentation in runs/release-final/commit-groups.json. Review using git diff --cached --stat, git diff --cached --check and git diff --cached. The public-safe payload is captured by git diff --cached --binary in runs/release-final/review.patch.

After approval, either commit the reviewed staged set as one release-preparation commit, or unstage the reviewed paths and stage each recorded group separately. Then use git push origin colab-fix. No force push, rebase or timestamp rewriting is part of this plan.

## Verification evidence

Logs are in runs/release-final/. See PHASE_E2_FINAL_VERIFICATION_REPORT.md for final counts and failures resolved. Production testing initially found a 320px overflow in the new Evidence table. Fixed table layout and wrapping addressed that confirmed defect. No inference algorithm or frozen result changed.

Use DEPLOYMENT_GUIDE.md for build and local start commands. Public deployment remains approval-gated. Use FINAL_SUBMISSION_CHECKLIST.md for recording, link and submission inputs.


Local commit handoff supersedes the earlier staged-only checkpoint. See FINAL_GIT_HANDOFF.md for actual commit IDs, checks and approval-gated push/PR commands. The original manual public demo is now complete and validated. Research-pack public clearance remains pending.


## Completed public release checkpoint

Supersedes earlier approval/deployment blockers. The owner explicitly authorized cleanup, push, history-preserving merge, safe remote-branch deletion, public visibility and free deployment. PR [#4](https://github.com/Edward2106/lecture-vision-voice/pull/4) merged as `40fb44a62574b3cff2b9b5742493a8244b2c0587`; both CI jobs passed on main in [run 49874289127](https://github.com/Edward2106/lecture-vision-voice/actions/runs/49874289127). The only remote branch is `main`; five deleted remote tips were first verified as ancestors of main and backed up locally under `backup/remote-*`. No history or original timestamps were rewritten.

Public repository: https://github.com/Edward2106/lecture-vision-voice

Live application: https://lecturesight.ngocky-2601.workers.dev

Public playable example: https://lecturesight.ngocky-2601.workers.dev/watch/manual-flowchart-demo — original, manually prepared slides and synthetic eSpeak narration, explicit manual/mock labels. Harvard/Wikimedia research packs and model weights remain private. Four optional documents were removed from the current tree only: AI_USAGE.md, CONTRIBUTING.md, SECURITY.md, CHANGELOG.md. Essential AI disclosure, contribution/security guidance and attribution were retained. Historical copies remain in Git.

Verification: Python 42 passed; web 91 passed; TypeScript passed; Cloudflare production build and private-pack guard passed. The Storage mock test fix passed Linux CI. Live Chromium checks cover four HTTPS routes, nine media assets, advancing video, one caption track, pause/resume descriptions, linked transcript, mobile layout, settings/language, zero video requests in low-bandwidth mode and saved offline reload. No page errors or axe violations were detected in the four tested mobile page states; this is not a WCAG conformance claim. Logs and screenshots remain under ignored `runs/github-release/`.

Remaining: record and link the demo video, enter Ryze Submission ID and confirm eligibility/organizer evidence, review and submit Devpost manually. Public distribution of real research packs still requires outstanding rights clearance. No experiments were rerun and no new purchases were made. Human-verified metrics and student-comprehension improvements are not claimed.
