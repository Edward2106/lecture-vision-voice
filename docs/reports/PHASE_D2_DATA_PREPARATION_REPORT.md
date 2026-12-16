# Phase D2 data preparation and freeze

**16 December 2026 · PASS for private D3 inference preparation. References remain UNVERIFIED.**

Both examples are independent of the CS50 development excerpt. They share a speaker and course, so they offer limited variation in voice and style. Selection used source video frames, rendered slides and the original speech before any LectureSight prediction. No D3 inference or scoring occurred.

## Selection and media checks

| Folder under runs/phase-d/ | Original interval, end exclusive | Duration | Frames | MP4 bytes | SHA-256 |
|---|---|---:|---:|---:|---|
| jaccard-similarity | 00:29.840–04:05.680 | 215.840 s | 5,396 | 10,877,072 | 0bd732af99c51326607efe50752f8771237244e7283cc0138acf88b82f9a8c06 |
| graph-linear-algebra | 01:59.360–05:14.600 | 195.240 s | 4,881 | 11,472,587 | 102fcaf9ce27f53ba5df0c8efb99286e56e0ec759e275db9aa11aec838c12ec1 |

Jaccard starts after the objectives and ends after the normalization explanation. The example contrasts repeated words with a single set entry, compares self-intersections and displays reciprocal fractions. The graph segment opens on the transition to choosing a basis, links vertices to vectors, shows a notation warning and ends after the row-versus-column demonstrations. It includes moving emphasis, a directed diagram and dense matrices. The ends omit closing contact cards. [Source and license review](PHASE_D1_SOURCE_REPORT.md)

The full source audio was decoded to mono 16 kHz for offline Vosk small-en-us-0.15 CPU inspection. Contiguous English explanations matched the visible examples, including the repeated token near 86–95 seconds and the multiplication direction near 260–314 seconds in the respective originals. The inspection WAV was only used for analysis. FFmpeg 9.1 encoded the selected original streams directly with libx264 CRF 16, veryfast, yuv420p, native 1080p25 and stereo AAC at a target 192 kb/s, with faststart. Both MP4 streams start at zero and match the intended duration. Full FFmpeg -xerror decoding succeeded for both audio and video. Mean audio levels were -29.7 and -28.7 dB respectively.

Each prepared/ directory contains excerpt.mp4, excerpt.mp4.ffprobe.json, decode.log, 20 full-size PNG source frames and contact-sheet.png with source and relative times. The inspection/ directory contains the whole-lecture overview, rendered slide sheet, page text and recognition evidence. Source-frame filenames use original seconds. Subtract 29.840 or 119.360 to convert to excerpt seconds.

## Reference status

Neither WebM includes subtitles. Commons returned no TimedText pages under either filename prefix in namespace 102. Both Wikiversity Script sections point to slides. No publisher transcript was located. The independent CPU drafts contain recognition errors, especially technical vocabulary, symbol names and letters. They are unsuitable for final WER until corrected against audio.

| Review items | Transcript segments | Term candidates | Visual anchors | QA with answer keys |
|---|---:|---:|---:|---:|
| Jaccard | 32 | 10 | 6 | 6 |
| Graphs | 27 | 10 | 8 | 6 |

Under references/, transcript.UNVERIFIED.json links each segment to source and clip time. inspection/vosk-unverified.json stores word times and confidence. candidate.UNVERIFIED.json passes the existing schema as a template. evidence.UNVERIFIED.json links each AI-assisted term, moment and question to frames, PDF pages and nearby draft segments. The visual windows are provisional one-second review anchors. Some content may already be spoken. Human review must check the actual boundaries, visual necessity, spoken terms, exact transcript, question modality and answer keys. Preserve the freeze when exporting reviewed copies. The existing human-gold safeguards apply.

## Freeze and D3 proposal

D2-freeze.json binds both SHA256SUMS inventories and snapshots the pipeline sources and configuration. Its SHA-256 is 5e8988a4489fa7fe03ddfe3fdb833bc86704f9d686136ad4a8ee304025245431. Recheck the inventories and source hashes before inference. The two per-lecture D3-proposed.yaml files loaded successfully through the project configuration reader. Use prepared/excerpt.mp4 as the sole media input, the folder slug as pack ID and a fresh private d3/packs/ directory under each lecture. Keep the attribution with the outputs.

Use the A2 production stack on a T4 with Faster-Whisper 1.1.1 small English, CTranslate2 4.9.3, PyAV 14.2.0, local Qwen2.5-3B-Instruct NF4, Transformers 4.49.0, Accelerate 1.4.0, bitsandbytes 0.45.3 and Piper en_US-lessac-medium. Pin Tesseract to reproduce the earlier available OCR backend. Keep ASR bias and VLM off, temperature zero, the existing 2-second matching tolerance and C3.3 cue-frame, uncertainty, sentence, repetition and timing logic. Use the isolated model subprocess and prior Piper compatibility path. Keep the references out of inference. Human-verified scoring and public distribution remain pending.
