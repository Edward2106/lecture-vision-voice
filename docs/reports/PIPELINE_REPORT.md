# LectureSight Offline Pipeline & Evaluation Report

**Date:** 2026-12-11  
**Branch:** `pipeline` (branched from `repo-cleanup` at `f418769`; local only — **not pushed**)

---

## 1. Milestone Summary & Commits

| Milestone | Scope | Status | Commit |
| --- | --- | --- | --- |
| **M1** | Exact schemas (`pack.ts` & `evidence.ts` parity), YAML config & run metadata, SHA-256 disk cache, FFmpeg/FFprobe ingest, `faster-whisper` ASR wrapper, WebVTT exporter | **DONE** | `23f2315` `feat(pipeline): add M1 schemas, config, cache, FFmpeg ingest, ASR, and VTT export` |
| **M2** | Block-SSIM + RGB histogram + optional PySceneDetect slide change detector, post-transition stable frame picker, JPEG thumbnails, PaddleOCR/Tesseract/NoOp OCR interface | **DONE** | `072219a` `feat(pipeline): add M2 slide change detection, thumbnails, and OCR interface` |
| **M3** | Configurable lexical deixis rules (`deixis_patterns.yaml`), Stage A rule detector, Stage B JSON retry/uncertain verifier, gold validator & empty-gold refusal, WebVTT annotation helper | **DONE** | `f7e4863` `feat(pipeline,eval): add M3 deixis gap detector, gold schema validator, and annotation helper` |
| **M4** | Pluggable LLM/VLM layer (`hf_local`, `openai_compatible` env-key, `heuristic` stub) with disk cache & `llm_logs/`, silence-budgeted `describe.py` + `describe_style.md`, numeric/entity `verify.py` | **DONE** | `e24ce0e` `feat(pipeline): add M4 LLM/VLM providers, silence-budgeted describe, and grounding verifier` |
| **M5** | Offline Piper/WAV TTS with measured file durations, conflict-free silence `placement.py`, schema-validated `export_pack.py` & `orchestrator.py`, live Vitest Python-to-TypeScript compatibility test | **DONE** | `a4f345d` `feat(pipeline,test): add M5 TTS, placement, export_pack, and Vitest compatibility cross-check` |
| **M6** | 1-to-1 `±2.0 s` matching metrics, closed-form Wilson 95% intervals, slide-change control baseline, exact-index `temperature=0` QA proxy, `eval/runner.py` (`--publish` gated), `python -m pipeline` CLI | **DONE** | `083e83a` `feat(eval,cli): add M6 matching metrics, Wilson CIs, slide baseline, QA proxy, and CLI` |
| **M7** | Thin Google Colab T4 notebook (`notebooks/build_pack_colab.ipynb`), `strip_notebook.py` hygiene checker, `docs/pipeline.md`, updated README/docs/licenses/CI, final verification & this report | **DONE** | *(This commit; see `git log -1 --oneline`)* |

---

## 2. Exact Commands Run & Real Results

> **Host note:** Commands executed on Windows (`Python 3.12.10`, `Node v26.14.0`). Because Windows Device Guard on this host blocks unsigned `.bin\*.exe` wrapper shims under `cmd.exe`, web tools were invoked via their direct Node CLI entry points inside `web/` (matching Phases 2 & 3).

| Check | Exact Command | Result | Exit |
| --- | --- | --- | ---: |
| **Python pipeline & eval suite** | `.\.venv\Scripts\python.exe -m pytest -v` | `24 passed, 1 skipped in 1.78s` *(1 skipped: live `ffmpeg` binary test because `ffmpeg` is not installed on host `PATH`)* | `0` |
| **Notebook JSON & stripped-output check** | `.\.venv\Scripts\python.exe -m pipeline.strip_notebook --check notebooks/build_pack_colab.ipynb` | Clean nbformat v4 JSON; `0` outputs, `0` execution counts, `0` secrets or Drive IDs | `0` |
| **CLI empty-gold refusal check** | `python -m pipeline eval --gold-dir eval/gold` (tested in `test_m6_eval_and_cli.py`) | Refused with `EmptyGoldSetError` (`exit 2`); wrote `0` result or `evidence.json` files | `2` (expected) |
| **Web unit, a11y & Python-compat suite** | `cd web; node ./node_modules/vitest/vitest.mjs run` | `Test Files 14 passed (14)`, `Tests 84 passed (84)` *(including live Python → `parseManifest` / `parseVtt` / `validAsset` / `parseEvidence` cross-check in `pipeline-compat.test.ts`)* | `0` |
| **Web TypeScript typecheck** | `cd web; node ./node_modules/typescript/bin/tsc --noEmit` | `0` diagnostics | `0` |
| **Web production build** | `cd web; node ./node_modules/vite/bin/vite.js build` | Client (`1989` modules, `sw.js` `5.93 kB`, CSS `30.45 kB`), SSR (`90` modules), Nitro (`2022` modules) built cleanly | `0` |
| **Markdown relative link & anchor check** | `node scratch/check-links.mjs` | All Markdown files across root, `docs/`, `eval/`, and `pipeline/` checked; `0` broken relative links or anchors | `0` |
| **Working-tree secrets scan** | Regex scan across all non-ignored repo files | `0` API keys, tokens, `.env` values, personal emails, or private Colab/Drive IDs | `0` |

---

## 3. Exact Emitted Schemas & Key Engineering Decisions

### Confirmed Web Schema Parity
1. **Pack Manifest (`<pack-dir>/manifest.json`):** Validated by `PACK_MANIFEST_JSON_SCHEMA` + `validate_pack_manifest` in [pipeline/schemas.py](../../pipeline/schemas.py) and cross-checked by `parseManifest` + `validAsset` in [web/src/test/pipeline-compat.test.ts](../../web/src/test/pipeline-compat.test.ts):
   - `lecture`: `{ id, title, lang, duration_s, license, mock }` (`id` matches `^[A-Za-z0-9_-]+$`; `mock: false` for real pipeline builds).
   - `files`: `{ video, captions, audio? }` (all confined by `is_safe_asset_path` mirroring `safeAssetPath` in `web/src/lib/packs.ts`, distinct from `files.video`).
   - `sizes` *(optional)*: `{ video_bytes?, audio_bytes?, captions_bytes?, descriptions_audio_bytes? }` — **important code-vs-docs nuance resolved:** `parseOptionalSizes` in `web/src/lib/packs.ts` requires `val > 0` (logging a warning on `0`), so `export_pack.py` omits any `0`-byte key and omits `sizes` when empty.
   - `descriptions[]`: `{ id, t, text, audio, duration_s, placement: "gap"|"pause", priority: 1|2, source: "ocr"|"vlm"|"human_edit", grounded_score: 0..1, confidence_label: "high"|"uncertain" }`.
   - `slides[]`: sorted ascending by `t`, `{ t, thumb, ocr_text }`, with JPEG thumbnails (`\xff\xd8\xff`) and 16-bit PCM RIFF/WAVE `.wav` audio (`RIFF....WAVE`) passing `web/src/lib/offline.ts` magic-byte checks.
2. **Evaluation Summary (`evidence.json`):** Emits exact `schema_version: 1` fields validated by `parseEvidence` in `web/src/lib/evidence.ts` (`n_clips`, `n_gold_items`, `detection.{pipeline, baseline}`, `grounding_rate`, `gap_fit_rate`, `qa_proxy.{with_descriptions, without_descriptions, n_questions, judge}`, `generated_at`, `notes`), while recording full `TP`/`FP`/`FN` counts, 95% Wilson intervals, and `"describe-every-slide-change"` WPM & QA comparisons in `eval/results/<run-id>/summary.json` and `summary.csv`.

### Key Design Decisions & Models Selected (Free Colab T4 Budget: 15 GB VRAM)

| Role | Default Choice | Approx. T4 VRAM | License Note | Why Chosen |
| --- | --- | --- | --- | --- |
| **ASR** | `faster-whisper` (`small`, VAD on, word timestamps) | ~`1.0 GB` (fp16) | `MIT` | Fast CTranslate2 inference with reliable word-level silence boundaries |
| **Slide Detection** | Pillow + NumPy `10×10` block SSIM + RGB histogram (+ optional `scenedetect`) | CPU (`0 GB` VRAM) | `MIT-CMU` / `BSD-3-Clause` | Deterministic, lightweight, settles post-transition frames without GPU overhead |
| **OCR** | `Tesseract` (`pytesseract`) or `PaddleOCR` (`auto` fallback) | CPU (or ~`0.5 GB`) | `Apache-2.0` | Open-source, zero-cost, falls back cleanly when binaries are absent |
| **Text LLM** | `Qwen/Qwen2.5-3B-Instruct` (`bitsandbytes` 4-bit NF4, `temperature=0.0`) | ~`2.5 GB` (4-bit) / ~`6.5 GB` (fp16) | **License: to be verified** on HF model card (Qwen Research License; swap to `Qwen/Qwen2.5-7B-Instruct` in 4-bit ~`5.5 GB` if strict Apache-2.0 weights are required) | Comfortably fits free Colab T4 alongside Whisper; strong structured JSON adherence |
| **Optional VLM** | `Qwen/Qwen2-VL-2B-Instruct` (`vlm.enabled: false` by default) | ~`4.5 GB` (fp16) | `Apache-2.0` (verify exact HF revision card) | Gated strictly to `chart`/`diagram` referents and off by default so core OCR pipeline stays fast and stable |
| **Offline TTS** | `Piper TTS` (`en_US-lessac-medium.onnx`) | CPU (`0 GB` VRAM) | `MIT` (`piper-tts`); voice checkpoint & `espeak-ng` phonemizer: **License: to be verified** for redistribution | Fast offline neural speech producing clean PCM `.wav` files |

- **Plain disclosure on `heuristic` mode:** `llm.provider: "heuristic"` (`HeuristicOfflineLLM`) is a deterministic string/OCR rule stub for zero-GPU dry runs—**it is NOT a language model** and must never be reported as LLM verification or QA benchmark accuracy.

---

## 4. Files Created & Modified on `pipeline`

### Created
- **Package & Dependencies:** [pyproject.toml](../../pyproject.toml), [pipeline/requirements.txt](../../pipeline/requirements.txt), [pipeline/requirements-dev.txt](../../pipeline/requirements-dev.txt)
- **Pipeline Modules (`pipeline/`):** `__init__.py`, `__main__.py`, `schemas.py`, `cache.py`, `config.py`, `ingest.py`, `asr.py`, `vtt.py`, `slides.py`, `ocr.py`, `gap_detector.py`, `llm.py`, `describe.py`, `verify.py`, `tts.py`, `placement.py`, `export_pack.py`, `orchestrator.py`, `cli.py`, `strip_notebook.py`, `configs/default.yaml`, `configs/deixis_patterns.yaml`, `prompts/describe_style.md`
- **Evaluation Package (`eval/`):** `__init__.py`, `gold_validator.py`, `annotate_helper.py`, `metrics.py`, `baselines.py`, `qa_proxy.py`, `runner.py`, `annotate_guide.md`, `gold/EXAMPLE_TEMPLATE.json`
- **Colab Notebook:** [notebooks/build_pack_colab.ipynb](../../notebooks/build_pack_colab.ipynb)
- **Tests:** `tests/__init__.py`, `tests/test_m1_ingest_asr_vtt.py`, `tests/test_m2_slides_ocr.py`, `tests/test_m3_gap_detector_and_gold.py`, `tests/test_m4_llm_describe_verify.py`, `tests/test_m5_tts_placement_export.py`, `tests/test_m6_eval_and_cli.py`, `tests/test_m7_notebook_hygiene.py`, and [web/src/test/pipeline-compat.test.ts](../../web/src/test/pipeline-compat.test.ts)
- **Documentation:** [docs/pipeline.md](../pipeline.md), [docs/reports/PIPELINE_REPORT.md](PIPELINE_REPORT.md)

### Modified
- [README.md](../../README.md), [docs/architecture.md](../architecture.md), [docs/schema.md](../schema.md), [docs/reports/limitations.md](limitations.md), [docs/reports/test-log.md](test-log.md)
- [docs/THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md), [docs/reports/DEPENDENCY_LICENSE_INVENTORY.md](DEPENDENCY_LICENSE_INVENTORY.md), [AI_USAGE.md](../../README.md#accessibility-and-privacy)
- [.gitignore](../../.gitignore), [.env.example](../../.env.example), [.github/workflows/ci.yml](../../.github/workflows/ci.yml)

*(Note: Zero runtime web application code in `web/src/` outside `web/src/test/pipeline-compat.test.ts` was modified, and `web/public/packs/demo-mock/` remains untouched.)*

---

## 5. What Was Tested Only With Fakes vs. NOT Verified

### Verified With Deterministic Fakes / Synthetic Test Fixtures Only
- `ingest.py` command construction and output parsing (mocked subprocess runner, because `ffmpeg` is not installed on this local Windows machine).
- `asr.py` (`faster-whisper`), `ocr.py` (`PaddleOCR`/`Tesseract`), `llm.py` (`HuggingFaceTransformersLLM`, `HuggingFaceTransformersVLM`, `OpenAICompatibleHTTPProvider` via `httpx.MockTransport`), and `tts.py` (`SilentWavTTS` generating real RIFF/WAVE PCM files in `tmp_path` instead of real `PiperVoice` ONNX inference).
- End-to-end pack building and evaluation (`run_evaluation`) on hand-calculated synthetic `TEST FIXTURE` clips in temporary directories.

### Explicitly NOT Verified Locally
- **Real ML model inference quality** (`faster-whisper`, `Tesseract`/`PaddleOCR`, `Qwen2.5-3B-Instruct`, `Qwen2-VL-2B-Instruct`, `Piper TTS` voice naturalness and math pronunciation).
- **Google Colab free-tier T4 GPU runtime execution**, package download time, and peak CUDA VRAM under real multi-minute lecture videos.
- **Vietnamese (`vi`) ASR transcription and Vietnamese Piper TTS synthesis quality.**
- **End-to-end evaluation on real human-annotated lecture clips** (`eval/gold/` contains only `EXAMPLE_TEMPLATE.json`; zero real gold datasets or `evidence.json` benchmarks exist yet).

---

## 6. Step-by-Step Checklist for Running on Google Colab With Real Clips

1. **Prepare licensed source clips:** Record or select 1–3 short (2–5 minute) self-authored or openly licensed (`CC BY`) lecture clips where slides/equations/charts are referenced visually.
2. **Open Colab with a T4 GPU:** Upload [notebooks/build_pack_colab.ipynb](../../notebooks/build_pack_colab.ipynb) to Google Colab, set **Runtime → Change runtime type → T4 GPU**, and run Cells 1–3 (`nvidia-smi`, repo checkout, `apt-get install ffmpeg tesseract-ocr`, `pip install -r pipeline/requirements.txt`, and Piper ONNX voice download).
3. **(Optional) Configure Colab Secrets:** Leave `llm.provider: "hf_local"` in `pipeline/configs/default.yaml` for zero-API-key local GPU execution, or add `GEMINI_API_KEY` / `OPENAI_API_KEY` in Colab's **Secrets** tab and run Cell 4. *(Check model license choice: if you need Apache-2.0 LLM weights instead of Qwen2.5-3B's research license, set `llm.model_name: "Qwen/Qwen2.5-7B-Instruct"` with `load_in_4bit: true`.)*
4. **Build real packs:** Upload each clip to `data/raw/<clip_id>.mp4`, update `VIDEO_PATH`, `PACK_ID`, `PACK_TITLE`, and `PACK_LICENSE` in Cell 5, run the build, inspect the manifest summary, and download `<pack_id>_pack.zip` via Cell 6.
5. **Test playback in the web app:** Extract `<pack_id>/` into `web/public/packs/<pack_id>/`, copy `<clip_id>.mp4` as `web/public/packs/<pack_id>/video.mp4`, add `{ "id": "<pack_id>" }` to `web/public/packs/index.json`, and test all four description modes and low-bandwidth audio-only mode locally.
6. **Annotate human gold files:** Run `python -m eval.annotate_helper web/public/packs/<pack_id>/captions.vtt --clip-id <pack_id> --annotator "<Your Name>" --out eval/gold/<pack_id>.json`, annotate real `visual_moments` and `qa_items` following [eval/annotate_guide.md](../../eval/annotate_guide.md), and run `python -m pipeline validate-gold eval/gold/<pack_id>.json`.
7. **Run evaluation & review before publishing:** Run Cell 7 (`python -m pipeline eval ...` without `--publish`), inspect `eval/results/<run-id>/summary.json`, `summary.csv`, `run_metadata.json`, and `evidence.json` to confirm real model attribution and accurate counts, then re-run with `--publish` (or copy `evidence.json` to `web/public/packs/evidence.json`) and verify `/evidence` in the browser.
8. **Strip notebook outputs before committing:** If bringing notebook edits back to Git, always run `python -m pipeline.strip_notebook notebooks/build_pack_colab.ipynb` and `python -m pipeline.strip_notebook --check notebooks/build_pack_colab.ipynb`.
