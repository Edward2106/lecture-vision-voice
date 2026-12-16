# LectureSight
Accessible Education · Ryze Hacks 2026

## Inspiration
A lecturer can refer to a diagram or highlighted cell without saying what it contains. LectureSight explores how offline processing and an accessible player can help learners follow that material.

## What it does
The player provides descriptions, captions, linked slides and transcript, term highlights, local description edits, keyboard controls, English and Vietnamese interfaces, and saved audio playback.

## How we built it
The offline Python pipeline uses Faster-Whisper, Tesseract, local Qwen, grounding checks and Piper. Static packs feed a React application with TanStack Start, Nitro and a service worker.

## Challenges we ran into
OCR confused positions with values. Speech preceded visual changes. Drafts repeated narration and were cut mid-sentence. Colab interruptions complicated recovery. Cue-frame evidence and sentence-aware budgets address confirmed failure modes.

## Accomplishments that we're proud of
A real CS50 T4 pack passed private asset and player verification. Regression tests cover media modes, keyboard behavior and failure states.

## What we learned
On one CS50 development excerpt, temporal matching gave 3 TP, 4 FP and 4 FN against AI-assisted intervals. Publisher-caption WER rose from 2.54% to 4.33% with OCR hotwords. Model QA was 3/6 with transcript alone and 2/6 in either description condition. Independent comparisons are recorded below. Human validation remains pending.

## What's next for LectureSight
Obtain reviewed annotations, clear redistribution rights and test usefulness with learners.

## Timeline and AI disclosure
A working prototype predates 10 December 2026 at 08:00 UTC. Actual commits are listed in DEVELOPMENT_TIMELINE.md. The owner reports organizer Ehan KH approved prototype inclusion with disclosure and public history. Local verification on 12–16 December falls within the official period. AI coding assistance supported implementation, debugging and documentation. AI-assisted references carry provisional labels.

Repository — https://github.com/Edward2106/lecture-vision-voice
Live app — https://lecturesight.ngocky-2601.workers.dev
Demo video — [OWNER TO PROVIDE]
Ryze Submission ID — [OWNER TO PROVIDE]

Automated accessibility checks cover tested states. Human screen-reader and comprehension studies remain pending. Current public example uses a visible mock label.


## Independent research update
Four real T4 runs were recovered with matching checksums and private backups. Against provisional AI-assisted anchors, Jaccard temporal F1 changed from 0.1539 to 0.1111, while graph F1 changed from 0.3846 to 0.4286. Qwen QA scores were unchanged between pipeline versions. Both new lectures share a speaker and course. These mixed findings require human reference review and learner validation. Real packs remain private pending media and voice rights review.


Final release audit — the public Evidence page now includes only aggregate experimental results with visible exploratory and AI-assisted reference labels. Complete real lecture packs remain private pending the asset and voice decisions in FINAL_LICENSE_AUDIT.md. The public demo keeps its visible mock label.


## Public manual demonstration
The new 43.527-second manual-flowchart-demo uses original project slides, a new narration script and synthetic eSpeak formant speech. It is visibly marked manually prepared and keeps the mock warning. It demonstrates playback, captions and descriptions without representing pipeline inference. See MANUAL_DEMO_PROVENANCE.md. Real research lecture packs remain private.
