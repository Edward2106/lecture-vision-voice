# LectureSight Colab execution and artifact recovery

## Phase A2 completed on 13 December 2026

**PASS.** The VS Code Colab extension transferred the private input and downloaded the new results bundle from the existing T4. The owner authorized its existing compute balance. One production build completed in 321.52 seconds. All paths below are under the Git-ignored Windows folder `runs/colab-live/cs50-binary-search/`.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| cs50-private-results.zip | 31,160,094 | `eab2d9b39e047a4416d218cc6b2a1dc5c7acf09a011d96e730836cd4414b8ff6` |
| cs50-binary-search-excerpt_pack.zip | 31,074,625 | `c0f38d0d89c39d1b040df7848bf281287c2ea7e0b1a0ed22a87167b8dba5ce87` |

The Colab and Windows results digests match. Windows CRC checks passed for all 73 outer entries and all 17 pack entries. The embedded video matched the approved local excerpt byte for byte. A second verified Windows copy is at `private-backup/cs50-private-results.zip` on the same drive. The executed notebook is `phase-a2-recovery.ipynb`. The bundle preserves stage logs, build output, model call records, effective YAML, installed versions, GPU diagnostics and asset verification.

The live T4 reported 15,360 MiB and driver 580.82.07. Python 3.12.13 ran faster-whisper 1.1.1 English small with CTranslate2 4.9.3, PyAV 14.2.0 and PyTorch 2.11.0+cu128. The build used local 4-bit Qwen/Qwen2.5-3B-Instruct with Transformers 4.49.0, Accelerate 1.4.0 and bitsandbytes 0.45.3. The inference subprocess isolated Pillow 11.1.0 from the notebook kernel. Run metadata records automatic OCR selection with pytesseract installed and PaddleOCR absent, rules plus LLM gap detection, VLM disabled, ASR biasing disabled and Piper CLI with en_US-lessac-medium.

The 187.354-second pack contains 2 slides, 7 spoken descriptions (7 pause placements, 0 gap placements, 1 uncertain), 70 caption cues and 70 transcript segments. The manifest contains 44 highlighted term occurrences across 31 segments. The manifest and required assets passed validation. FFmpeg decoded the embedded video, lecture audio and all seven description WAVs. Both thumbnail images passed image verification. Caption timings passed ordering and duration checks. As a readability observation, 33 cues exceeded 17 characters per second and the maximum was 30.88.

The manifest and packaged attribution credit Doug Lloyd and CS50 at Harvard University under CC BY-NC-SA 4.0. All derived assets stayed private. Steps 11 and 12 were skipped pending verified human gold. No evaluation metrics were generated.

## Earlier Phase A recovery record

**Historical Phase A, 13 December 2026 - PARTIAL.** The saved VS Code notebook records successful private Colab builds, manifest validation and ZIP CRC checks. During recovery the VS Code Colab extension showed no assigned server. Searches of the local workspace, common Windows download locations and the connected Drive did not locate either output pack or the results bundle. No runtime was started and no inference was repeated.

## Pack comparison

All three exports report 187.354 seconds, 2 slides with thumbnails, 7 audio descriptions (0 gap placements, 7 pause placements, 1 uncertain), 70 WebVTT cues and 70 transcript segments. The summary counts 44 slide-OCR term highlights. These are output counts. Steps 11 and 12 refused evaluation because human gold was missing.

| Colab export, in execution order | ZIP | Entries | Directory | Video and attribution |
| --- | ---: | ---: | ---: | --- |
| cs50-binary-search-excerpt_pack.zip, first build | 29.64 MiB | 17 | 31.42 MiB | Export requested the re-encoded lecture excerpt and wrote ATTRIBUTION.txt. This version was included in the private results bundle. |
| cs50-binary-search-excerpt_pack.zip, later build | 29.49 MiB | 17 | 31.32 MiB | Same remote filename and named-pack export settings. Sizes distinguish the two builds. |
| sample-lecture_pack.zip | 6.38 MiB | 15 | 8.03 MiB | Copy-video disabled. The generic CC BY 4.0 metadata is incorrect for this Harvard-derived pack. Keep it private. |

Both paths were under `/content/lecturesight_workspace/repo_uploaded/packs_out/`. The named pack embeds **the excerpt** as its source video. The full original lecture is preserved separately on Windows. Video inclusion follows from the executed export settings and successful validation. The individual output ZIP members could not be reopened on Windows.

The first results bundle at `/content/cs50-private-results.zip` measured **31,165,998 bytes** with SHA-256 `9ebb565f2c8b31dad5fd4aebd963df6948a89f1864a6c6213ad04a86ce2700d8` in Colab. Its creation cell archived the first named pack, effective YAML, build and decoder logs, stage outputs, package versions, GPU diagnostics and selected run/cache records. The recorded digest can authenticate a recovered copy. Step 10 verified remote exports and did not establish a Windows download.

## Inference evidence and limitations

| Component | Recorded execution or configuration |
| --- | --- |
| GPU | NVIDIA Tesla T4, 15,360 MiB, driver 580.82.07 reporting CUDA 13.0. PyTorch 2.11.0+cu128 reported CUDA available and 14.46 GiB free of 14.56 GiB visible. Python 3.12.13. |
| ASR | The build used the production faster-whisper path. Configuration selected English Whisper small and beam size 5. Auto settings select CUDA and float16 on this runtime. Installed faster-whisper 1.1.1 and CTranslate2 4.9.2. After an initial PyAV decoder failure, PyAV 14.2.0 decoded 2,997,589 samples. |
| Language model | Preflight identified local Hugging Face Qwen/Qwen2.5-3B-Instruct. The configuration requests 4-bit loading. Build output records two checkpoint shards loading and greedy-generation warnings. Transformers 4.49.0, Accelerate 1.4.0, bitsandbytes 0.45.3. |
| Speech synthesis | Preflight selected Piper CLI with the en_US-lessac-medium ONNX voice. A standalone diagnostic produced 34,874 frames at 22,050 Hz. The generated description WAVs remain unavailable for independent listening or decoding. |
| OCR and visual processing | OCR was configured for automatic selection. Tesseract was available with eng, osd and vie. The retained output does not identify the backend used for each slide. The optional chart VLM was disabled. |
| Rules, fallback and mocks | The pipeline uses deterministic gap candidates, grounding checks and placement alongside the local LLM. The recorded CLI used the production providers and Step 9 disallowed mock packs. One uncertain description was reported. Per-item fallback use, cache hits, and immutable upstream model revisions cannot be established from the recovered stdout. |

## Local evidence

All names below are relative to `runs/colab-live/cs50-binary-search/` in the Windows workspace. The machine-readable `phase-a-inventory.json` records file sizes, SHA-256 hashes and archive member CRCs. The input ZIP and nested source ZIP passed CRC verification. Its excerpt, source ZIP and attribution matched the standalone copies byte for byte.

| Preserved file | Bytes | Purpose |
| --- | ---: | --- |
| phase-a-executed.ipynb | 114,914 | Full executed notebook with recovery cells, configurations and outputs |
| phase-a-cell-outputs.txt | 19,633 | Readable cell-output transcript |
| original-720p.mp4 | 152,052,478 | Official source video |
| excerpt.mp4 | 24,667,160 | Actual pipeline input, SHA-256 `ef3e0ab781c4e4ec13c68661b25cf675182a1fa1f0cd9a6d080d4f6b46f62e68` |
| official-en.srt / candidate-en.srt | 17,348 / 5,970 | Publisher captions and the 70 excerpt-aligned candidate cues |
| cs50-private-recovery.zip | 24,798,707 | Input recovery archive, SHA-256 `cfdfb4bf6066c5481064111eb25113f7d3c5038cc6acb1677c6ac315d886bc33` |
| ATTRIBUTION.txt / HUMAN_REVIEW.md / human-gold.draft.json | 768 / 1,887 / 456 | Private attribution and human annotation materials |
| decoder-recovery.log / step8-first-output.json | 3,783 / 19,188 | Decoder recovery log and original failure |

The private snapshot preserves the live notebook before removal of run-specific cells and outputs from the reusable project copy. Locally missing are both generated packs, the outer results bundle and the generated manifests, caption VTT, transcripts, description audio, thumbnails, effective YAML and complete per-build logs inside them. The local publisher SRT is a different artifact from the generated caption VTT. Local pack integrity, playback and per-file completeness remain unverified.

## Source, rights and evaluation

*Binary Search*, presented by Doug Lloyd for CS50 at Harvard University. The proposed English excerpt runs from 00:02:03.220 to 00:05:10.561 (187.341 seconds). It follows the search for 19 in a 15-element array through the successful comparison. The publisher supplies the lecture MP4, slides and timed captions. [Original source and download options](https://cs50.harvard.edu/x/shorts/binary_search/) · [English cue timings](https://cdn.cs50.net/2017/fall/shorts/binary_search/lang/en/binary_search.srt)

The course uses CC BY-NC-SA 4.0. Noncommercial adaptations and redistribution require credit, a license link, identification of changes, and the same license for the adaptation. The published slides for this example show array values, indices, pseudocode and search bounds. I found no separate third-party credit for those teaching materials in the published deck. Review the excerpt itself for additional notices before distributing the pack. [Publisher’s license](https://cs50.harvard.edu/x/license/) · [License terms](https://creativecommons.org/licenses/by-nc-sa/4.0/) · [Slide deck](https://cdn.cs50.net/2017/fall/shorts/binary_search/binary_search.pdf)

LectureSight selected and re-encoded the excerpt, retimed publisher cues 44?113 by subtracting 123.220 seconds, and generated captions, a slide-linked transcript, thumbnails and spoken descriptions. Attribute Doug Lloyd and CS50 at Harvard University and retain CC BY-NC-SA 4.0 for applicable adaptations. The organizer's project eligibility approval does not change the media license. The private assets are stored outside the public player and the Apache-2.0 source distribution.

Both evaluators refused to compute metrics from missing human gold. The publisher cues need human verification against the excerpt. Audio-description evaluation also needs human-annotated visual moments and comprehension items. No measured WER, term recall or audio-description quality scores are available.

## Initial runtime diagnostics

The VS Code Jupyter extension ran the notebook on the Google Colab kernel. The local source was branch `colab-fix`, commit `d9ec1b70d4b3ec5bd0fb5fca80fab48b47d0027d`. A live GitHub heads query returned main, phase2-verification, phase3, pipeline and repo-cleanup. The notebook's default branch, captions, and the local fix branch were both absent.

| Cell | Live result |
| --- | --- |
| 1. Diagnostics | Completed in 25.3 seconds. Python 3.12.13 at `/usr/bin/python3`, Linux 6.6.159+ x86_64 with glibc 2.35, working directory `/content`, 2 CPUs, 13,286,924 kB RAM and 112.46 GiB free disk. |
| Source selection | Uploaded `lecturesight-src-d9ec1b7.zip` via the VS Code Colab extension. The kernel verified SHA-256 `24b8b5009ff4bbcddbc94b38ffd771997285426421ecbb0d24307a147d94ca09` and printed the full commit above from the ZIP comment. The archive contained pipeline and evaluator sources, configuration, the annotation template, pyproject.toml and LICENSE. |
| 2. Repository | Completed in 2.0 seconds using `upload_zip`. Root and working directory were both `/content/lecturesight_workspace/repo_uploaded`. The cell successfully imported `main` from `pipeline.cli`. |
| 3. Dependencies | Completed in 116.7 seconds. Both apt commands and pip returned zero. |
| 4. Providers | Completed in 3.0 seconds. FFmpeg and FFprobe resolved under `/usr/bin`. Tesseract listed eng, osd and vie. The standalone Piper binary and en_US-lessac-medium ONNX voice and sidecar were present. |
| Provider smoke test | Piper synthesized a diagnostic phrase, exited zero and produced 34,874 WAV frames at 22,050 Hz. A fresh Python process imported faster-whisper, CTranslate2, bitsandbytes, pytesseract and the Qwen2 causal model class successfully. These checks did not load lecture ASR or Qwen weights. |
| 5. Optional secrets | Completed in 40.0 seconds. The cell reported no secrets loaded. |

An earlier local regression run recorded 36 Python tests passed and one skipped, plus 86 passing Vitest tests. Those checks predate Phase A.

Phase A notebook hygiene and workflow checks passed (7 tests) using the project virtual environment and normal Windows temporary-directory permissions.


Phase C1.6 was local review work. No new Colab evaluation run or GPU time was used. Step 11 and Step 12 are awaiting the verified gold and matching decision record.

## Subsequent Phase C exploratory scoring

Local Windows CPU scoring reused the private A2 pack and its effective configuration. No new T4 run was performed. The latest Jupyter logs recorded removal of the old Colab kernel controller; the Windows environment did not provide the matched model stack. Baseline caption and temporal detection results, unavailable metrics and artifact paths are recorded in the [Phase C exploratory report](PHASE_C2_EXPLORATORY_REPORT.md).
