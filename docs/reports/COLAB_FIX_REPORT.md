# Google Colab Notebook Repair & End-to-End Readiness Report

**Repository:** `https://github.com/Edward2106/lecture-vision-voice`  
**Base Development Branch:** `captions` (`0ec04a4`)  
**Fix Branch:** `colab-fix` (branched directly from `captions` at `0ec04a4`; **not pushed**, Git history untouched)

> **Confirmation — Zero Fabricated Metrics:** No experimental WER, term-recall, detection precision/recall/F1, grounding rate, gap-fit rate, or QA proxy numbers were fabricated or written into `eval/gold/`, `eval/results/`, or `web/public/packs/`. All local tests use deterministic fixtures clearly labelled `TEST FIXTURE` in isolated temporary directories.

---

## 1. Confirmed Root Cause of `ModuleNotFoundError: No module named 'pipeline'`

Auditing the local repository, `git ls-remote --heads origin`, `origin/main` vs. `origin/pipeline`, and every cell of the prior [notebooks/build_pack_colab.ipynb](../../notebooks/build_pack_colab.ipynb) confirmed **four compounding causes**:

1. **Cloned default `origin/main` (`1dec978`), which contains no `pipeline/` module:**
   - Cell 2 previously executed `!git clone {REPO_URL} lecture-vision-voice` with **no `--branch` argument**.
   - On GitHub (`origin`), the default branch `main` points to `1dec978` (the initial pre-cleanup Lovable React commit containing only root `src/`, `public/`, and `package.json`—**zero** `pipeline/`, `eval/`, `notebooks/`, or `web/` directories).
2. **Latest `captions` branch (`0ec04a4`) has not been pushed to `origin` yet:**
   - `git ls-remote --heads origin` confirmed `origin` currently has `main` (`1dec978`), `phase2-verification` (`e8e1241`), `phase3` (`ac66493`), `repo-cleanup` (`f418769`), and `pipeline` (`f912ce9`), while `captions` (`0ec04a4`) exists only locally.
3. **Remote Colab VM isolation & non-idempotent directory state:**
   - When opening or uploading `notebooks/build_pack_colab.ipynb` in Google Colab, the remote Linux VM starts in `/content` and has **no access** to the local Windows workspace (`C:\Users\Ken\Downloads\lecture-vision-voice`).
   - Re-running the old Cell 2 after an incomplete clone failed with `destination path 'lecture-vision-voice' already exists` and `%cd` entered a directory lacking `pipeline/__init__.py`, without updating `sys.path` or running an import smoke test.
4. **Silent shell `!pip` failure & Python 3.12 `piper-tts` incompatibility:**
   - Cell 3 used IPython `!pip install -q -r pipeline/requirements.txt`, which does **not** raise a Python exception when `pipeline/requirements.txt` is missing, allowing the user to reach Cell 5 before seeing `ModuleNotFoundError: No module named 'pipeline'`.
   - Furthermore, Google Colab's default Python `3.12` runtime cannot install `piper-tts==1.2.0` from PyPI because its transitive dependency `piper-phonemize` only publishes prebuilt wheels for `python_version < "3.12"`.

---

## 2. Files Modified & Added

| File | Action | Purpose |
| --- | --- | --- |
| [pipeline/colab_runtime.py](../../pipeline/colab_runtime.py) | **Added** | Canonical repository bootstrap (Modes A/B/C), Zip-Slip/symlink/`.env`-safe archive extractor, `sys.path` + `cwd` activator & import smoke test, standalone Linux x86_64 Piper CLI installer for Python 3.12+, `ffprobe` stream/duration video validator, pre-build preflight checks, post-build pack validator, and T4 GPU memory release helper. |
| [notebooks/build_pack_colab.ipynb](../../notebooks/build_pack_colab.ipynb) | **Modified** | Rebuilt into a clean 12-step guarded workflow (25 cells: overview + 12 paired Markdown/code steps), AST-verified and stripped of all outputs and execution counts. |
| [pipeline/requirements.txt](../../pipeline/requirements.txt) | **Modified** | Added PEP 508 environment marker `piper-tts==1.2.0; python_version < "3.12"` so `pip install -r pipeline/requirements.txt` succeeds cleanly on Colab Python 3.12 while Step 4 installs the standalone `rhasspy/piper` Linux x86_64 binary invoked natively by `PiperTTS`. |
| [pipeline/tts.py](../../pipeline/tts.py) | **Modified** | Verified presence of the required `<voice>.onnx.json` sidecar alongside `<voice>.onnx` and added `.unload()`. |
| [pipeline/asr.py](../../pipeline/asr.py), [pipeline/llm.py](../../pipeline/llm.py), [pipeline/ocr.py](../../pipeline/ocr.py) | **Modified** | Added `.unload()` methods on `FasterWhisperASR`, `CachedASRWrapper`, `HuggingFaceTransformersLLM`, `HuggingFaceTransformersVLM`, `CachedLoggedLLM`, `CachedLoggedVLM`, and OCR engines. |
| [pipeline/orchestrator.py](../../pipeline/orchestrator.py), [eval/runner.py](../../eval/runner.py) | **Modified** | Added stage-boundary `release_device_memory(...)` calls so OCR, Whisper ASR, Qwen2.5-3B LLM, optional Qwen2-VL-2B VLM, and Piper TTS never accumulate simultaneously in Colab T4 VRAM. |
| [tests/test_colab_notebook_workflow.py](../../tests/test_colab_notebook_workflow.py) | **Added** | Regression suite covering missing repo/branch refusal, wrong root/CWD, secret-safe failed import diagnostics, Zip-Slip/symlink/`.env` archive rejection, idempotent Step 2 re-execution, `ffprobe` video validation, mock-pack protection, post-build pack verification, 12-step cell order & prerequisite guards, eval refusals, and `.unload()` calls. |
| [docs/pipeline.md](../pipeline.md) | **Modified** | Updated Section 5 (*Running on Google Colab*) to match the 12-step workflow and Mode A/B/C bootstrap. |
| `docs/reports/COLAB_FIX_REPORT.md` | **Added** | This root-cause, verification, and execution readiness report. |

Unchanged and verified via `git diff captions -- web/public/packs eval/gold eval/results`:
- `web/public/packs/demo-mock/` (including `"mock": true` and its `MOCK DATA` banner), `web/public/packs/index.json`, `eval/gold/EXAMPLE_TEMPLATE.json`, `eval/results/.gitkeep`, and the entire `web/` application source and lockfile.

---

## 3. Before-and-After Notebook Execution Flow

| Before (8 unguarded cells) | After (12 guarded steps, 25 paired Markdown + Code cells) |
| --- | --- |
| 1. GPU check (`!nvidia-smi`) | **Step 1:** Runtime, Python, CPU/RAM/Disk, `nvidia-smi`, and PyTorch CUDA/VRAM diagnostics (`_STEP_1_RUNTIME_OK`) |
| 2. Unchecked `!git clone {REPO_URL}` (cloned `main`, broke on re-run, no `sys.path`, forced Drive toggle) | **Step 2:** Idempotent repository bootstrap (**Mode A** GitHub with `git ls-remote` branch check & zero fallback to `main`; **Mode B** safe `.zip` upload; **Mode C** Google Drive) + required path check + `os.chdir` + `sys.path` + `from pipeline.cli import main as pipeline_cli` smoke test (`_STEP_2_REPO_OK`) |
| 3. Silent `!apt-get` + `!pip install -r pipeline/requirements.txt` + `!wget` Piper voice | **Step 3:** Fail-fast `subprocess.run(..., check=True)` install of `ffmpeg`, `tesseract-ocr`, `tesseract-ocr-vie`, `espeak-ng`, and `pipeline/requirements.txt` (`_STEP_3_DEPS_OK`) |
| *(bundled into Cell 3 without binary verification)* | **Step 4:** Verify `ffmpeg`/`ffprobe`, Tesseract OCR languages (`eng`, `vie`), standalone Linux x86_64 `piper` binary on Python 3.12, Piper `.onnx` + `.onnx.json` files, and installed ML package versions (`_STEP_4_PROVIDERS_OK`) |
| 4. Colab Secrets loader | **Step 5:** Optional Colab Secrets loader by **name only** (boolean presence; zero values printed; notes default `hf_local` needs zero keys) (`_STEP_5_SECRETS_OK`) |
| 5. Assumed `VIDEO_PATH = "data/raw/sample_lecture.mp4"` and immediately called `build` | **Step 6:** User-selectable lecture video (`"upload"`, `"google_drive"`, or `"existing_path"`) validated via `ffprobe` for non-zero size, supported extension, container format, positive duration, video stream, and audio stream (`_STEP_6_VIDEO_OK`) |
| *(no preflight checks)* | **Step 7:** Configuration validation & preflight checks (`PACK_ID != "demo-mock"`, mock-pack path protection, provider/key availability, Piper model check, write permissions, free disk space `>= max(512 MB, 3 * video_bytes)`) (`_STEP_7_PREFLIGHT_OK`) |
| *(build combined with Cell 5)* | **Step 8:** Execute `python -m pipeline build` via real CLI, release T4 GPU memory, and print manifest summary (`_STEP_8_BUILD_OK`) |
| *(no post-build verification)* | **Step 9:** Validate generated pack (`manifest.json` Draft 2020-12 schema, WebVTT header + monotonic timestamps + `<= 2` lines, slide thumbnails, description audio clips, optional `lecture-audio.wav`, `transcript_segments`, positive `sizes.*`, intact `demo-mock`) (`_STEP_9_VALIDATED_OK`) |
| 6. Unverified `shutil.make_archive` | **Step 10:** Package validated pack into `<PACK_ID>_pack.zip`, verify CRC integrity with `ZipFile.testzip()`, and download (`_STEP_10_EXPORT_OK`) |
| 7. `eval` summary | **Step 11:** Audio-description evaluation (`python -m pipeline eval`, `--publish` **disabled** by default behind explicit review gate) |
| 8. `caption-eval` assuming pre-built `packs_biased/` | **Step 12:** Deaf/HoH deterministic paired caption experiment (builds paired unbiased `asr.biasing.enabled=False` and biased `asr.biasing.enabled=True` packs from identical video audio with separate cache keys when human `reference_transcript` exists, then runs `python -m pipeline caption-eval`) |

---

## 4. Repository Source Acquisition Modes (Step 2)

All three modes resolve a single canonical `REPO_ROOT`, verify `REPO_ROOT / "pipeline/cli.py"`, `REPO_ROOT / "pipeline/requirements.txt"`, and `REPO_ROOT / "pipeline/configs/default.yaml"`, set `os.chdir(REPO_ROOT)` and `sys.path[0] = str(REPO_ROOT)`, and execute `from pipeline.cli import main as pipeline_cli`:

1. **Mode A — GitHub Repository (`SOURCE_MODE = "github"`):**
   - Queries `git ls-remote --heads <REPO_URL> <REPO_BRANCH>` (`REPO_BRANCH` defaults to `"captions"`).
   - Prints actual branch and full commit SHA after checkout.
   - **Never silently falls back to `main`.** Because `captions` / `colab-fix` has not been pushed to GitHub yet, Mode A currently fails fast with actionable instructions to either push the branch or switch to Mode B (`"upload_zip"`).
2. **Mode B — Uploaded Source Archive (`SOURCE_MODE = "upload_zip"`):**
   - Works immediately today **without pushing to GitHub**.
   - Create a safe, clean archive from committed tracked files on Windows PowerShell:
     ```powershell
     cd C:\Users\Ken\Downloads\lecture-vision-voice
     git archive --format=zip -o lecturesight-src.zip HEAD
     ```
     *(`git archive` exports tracked files at `HEAD` only—automatically excluding `.git/`, `.env`, `.venv/`, `node_modules/`, `.cache/`, `runs/`, `packs_out/`, and `data/raw/`.)*
   - Step 2 validates every ZIP entry before extraction, rejecting parent traversal (`..`), absolute/drive paths, NUL bytes, POSIX symlinks, and any `.env*` secret file.
3. **Mode C — Google Drive (`SOURCE_MODE = "google_drive"`):**
   - Mounts `/content/drive` **only** when Mode C (or Drive video/output) is selected.
   - Accepts either an extracted repository folder or `lecturesight-src.zip` stored at a user-configured `DRIVE_SOURCE_PATH` (zero hardcoded private Drive IDs).

---

## 5. Actual Commands Executed & Verification Results

| Check | Exact Command Executed | Exit Code & Actual Result |
| --- | --- | --- |
| **Git & remote branch audit** | `git status --short; git branch -vv; git remote -v; git log --oneline -6` and `git ls-remote --heads origin` | **`exit 0`** — Confirmed `captions` at `0ec04a4` locally; confirmed `origin` has `main` (`1dec978`, no `pipeline/`) and `pipeline` (`f912ce9`), and `captions` is not yet on `origin`. |
| **Python pipeline & regression suite** | `.\.venv\Scripts\python.exe -m pytest -v` | **`exit 0`** — **`36 passed, 1 skipped in 5.31s`** (includes 6 new multi-assertion regression tests in `tests/test_colab_notebook_workflow.py`; 1 live-FFmpeg binary test skipped because `ffmpeg` is not on local Windows `PATH`). |
| **Notebook JSON & hygiene check** | `.\.venv\Scripts\python.exe -m pipeline.strip_notebook --check notebooks/build_pack_colab.ipynb` | **`exit 0`** — Valid `nbformat` v4 JSON, `25` cells (`12` AST-verified code cells), `0` stored outputs, `0` execution counts. |
| **Web unit, a11y, i18n & Python-to-TS compatibility** | `cd web; node ./node_modules/vitest/vitest.mjs run` | **`exit 0`** — **`14` test files, `86` tests passed** (including `src/test/pipeline-compat.test.ts` running Python `build_lecture_pack` + `run_evaluation` and parsing output through TypeScript `parseManifest`, `parseVtt`, `validAsset`, and `parseEvidence`). |
| **Web TypeScript check** | `cd web; node ./node_modules/typescript/bin/tsc --noEmit` | **`exit 0`** — `0` errors. |
| **Web production build** | `cd web; node ./node_modules/vite/bin/vite.js build` | **`exit 0`** — Client, SSR, service worker (`.output/public/sw.js`), and Nitro server bundles built cleanly. |
| **Mock pack & gold data integrity** | `git diff captions -- web/public/packs eval/gold eval/results` | **`exit 0`** — `0` bytes changed. |
| **Markdown relative link check** | `node scratch/check-links.mjs` across all 26 repository Markdown files | **`exit 0`** — `0` broken links or heading anchors. |
| **Working-tree & Git-history secrets scan** | Regex scan over `git ls-files` and `git log -G` for API keys (`AIza...`, `sk-...`, `ghp_...`, `hf_...`, `AKIA...`) | **`exit 0`** — `0` secrets found. |

*(Environment note: On this Windows machine, `bun` is not on global `PATH` and Windows Application Control blocks unsigned `node_modules\.bin\*.exe` shims under `cmd.exe`; invoking the official Node entry points `node ./node_modules/vitest/vitest.mjs`, `tsc`, and `vite.js` directly works natively without bypassing or altering any Windows security policy.)*

---

## 6. Real Colab GPU Execution Status & Remaining Limitations

- **Was live Google Colab T4 GPU execution verified in this session?** **No.** No Google Colab IDE extension or authorized remote Colab kernel is attached to this environment (only local Windows workspace tools and `blender`/`context7`/`serena` MCP servers are present). Per engineering honesty rules, live T4 execution is **not** claimed.
- **Remaining practical items for the human operator:**
  1. **Unpushed branch:** Neither `captions` nor `colab-fix` has been pushed to GitHub (per the non-negotiable rule against pushing automatically). Until you push `colab-fix` (or merge into `captions` and push), use **Mode B (`SOURCE_MODE = "upload_zip"`)** on Colab, or push the branch first to use **Mode A (`SOURCE_MODE = "github"`)**.
  2. **T4 VRAM budget with optional VLM:** Default `faster-whisper` (`small`, fp16 ~1.5 GB) + `Qwen/Qwen2.5-3B-Instruct` (4-bit NF4 ~2.5 GB) fits comfortably on a 15–16 GB Colab T4 and now unloads models between stages. If you enable `ENABLE_CHART_VLM = True` (`Qwen/Qwen2-VL-2B-Instruct`, fp16 ~4.5 GB) on very high-resolution slides and hit VRAM pressure, keep `ENABLE_CHART_VLM = False` (OCR-grounded mode) or use `LLM_PROVIDER = "openai_compatible"` with a Colab Secret key.
  3. **Vietnamese TTS voice selection:** `faster-whisper` (`LECTURE_LANG = "vi"`) and `tesseract-ocr-vie` (installed in Step 3) support Vietnamese captions and slide OCR directly; for Vietnamese description audio, either set `PIPER_VOICE = "vi_VN-vais1000-medium"` in Step 4 or set `TTS_ENGINE = "none"` in Step 7 so the web player uses on-device Vietnamese Web Speech (`localService === true`).
  4. **Human gold annotations required for Steps 11 & 12:** Both evaluators intentionally refuse (`exit code 2`) until real human annotations (`visual_moments` / `qa_items` for Step 11; verbatim `reference_transcript` for Step 12) are added to `eval/gold/<PACK_ID>.json`.

---

## 7. Exact User Instructions to Run the Repaired Notebook on Google Colab

1. **Package the local source archive (if you have not pushed `colab-fix` / `captions` to GitHub yet):**
   ```powershell
   cd C:\Users\Ken\Downloads\lecture-vision-voice
   git archive --format=zip -o lecturesight-src.zip HEAD
   ```
2. **Open the notebook & connect to a free T4 GPU:**
   - Upload `notebooks/build_pack_colab.ipynb` to [Google Colab](https://colab.research.google.com/).
   - Click **Runtime → Change runtime type → Hardware accelerator: T4 GPU → Save**.
3. **Run Step 1 (Runtime & GPU Diagnostics):** Confirm `GPU 0 : Tesla T4` (~15 GB VRAM) is listed.
4. **Run Step 2 (Repository Acquisition):**
   - If using the ZIP from step 1: set `SOURCE_MODE = "upload_zip"`, run Step 2, and upload `lecturesight-src.zip` when prompted.
   - *(Or, if you pushed `colab-fix` / `captions` to GitHub first: keep `SOURCE_MODE = "github"` and set `REPO_BRANCH = "colab-fix"` or `"captions"`.)*
   - Confirm output ends with `Smoke test : from pipeline.cli import main as pipeline_cli OK`.
5. **Run Steps 3, 4, and 5:** Install `ffmpeg`, `tesseract-ocr`, `pipeline/requirements.txt`, standalone `piper` CLI + `en_US-lessac-medium.onnx` voice, and optional Colab Secrets.
6. **Run Step 6 (Upload Licensed Lecture Video):** Keep `VIDEO_INPUT_MODE = "upload"` (or `"google_drive"` / `"existing_path"`), upload a short self-recorded or CC-BY licensed `.mp4` lecture clip with slides and spoken audio, and confirm `ffprobe` reports both video and audio streams.
7. **Run Steps 7, 8, 9, and 10 (Preflight, Build, Validate & Download Pack):**
   - Set `PACK_ID` (e.g. `"linear-regression-01"`), `PACK_TITLE`, and `PACK_LICENSE` in Step 7.
   - Run Step 8 (`build`), Step 9 (`validate_built_pack`), and Step 10 to download `<PACK_ID>_pack.zip`.
8. **Supply Human Reference Annotations & Run Both Evaluations (Steps 11 & 12):**
   - Generate a cue skeleton from your built captions:
     ```bash
     !python -m eval.annotate_helper packs_out/<PACK_ID>/captions.vtt --clip-id <PACK_ID> --annotator "[YOUR FULL NAME]" --out eval/gold/<PACK_ID>.json
     ```
   - Edit `eval/gold/<PACK_ID>.json`: set `"template": false`, fill `visual_moments` and `qa_items` (for Step 11), and add your verbatim human `"reference_transcript"` (and optional `"reference_terms"`) for Step 12.
   - Validate with `!python -m pipeline validate-gold eval/gold/<PACK_ID>.json`.
   - Run **Step 11** (`eval`) and **Step 12** (`caption-eval`), then download the summaries from the paths below.

---

## 8. Exact Output Paths (Inside `REPO_ROOT` on Colab, or `DRIVE_OUTPUT_ROOT` When Drive Output Is Enabled)

- **Generated static lecture pack directory:** `packs_out/<PACK_ID>/`
  - `packs_out/<PACK_ID>/manifest.json`
  - `packs_out/<PACK_ID>/captions.vtt`
  - `packs_out/<PACK_ID>/lecture-audio.wav` *(when `ingest.export_lecture_audio: true`)*
  - `packs_out/<PACK_ID>/slides/slide_001.jpg` ...
  - `packs_out/<PACK_ID>/audio/desc_0001.wav` ...
- **Downloadable validated pack ZIP archive:** `packs_out/<PACK_ID>_pack.zip`
- **Paired biased pack (created automatically by Step 12 when `reference_transcript` exists):** `packs_biased/<PACK_ID>/`
- **Pipeline build logs & effective configs:** `runs/colab_<PACK_ID>_config.yaml` and `runs/build_<PACK_ID>_<UTC_TIMESTAMP>/` (`config_used.yaml`, `run_metadata.json`, `llm_logs/`)
- **Audio-description evaluation report (Step 11):** `eval/results/colab_eval_<PACK_ID>/`
  - `summary.csv`, `summary.json`, `evidence.json`, `run_metadata.json`, `clips/<PACK_ID>.json`
- **Deaf/HoH paired caption evaluation report (Step 12):** `eval/results/colab_caption_eval_<PACK_ID>/`
  - `caption_eval_summary.csv`, `caption_eval_summary.json`, `run_metadata.json`, `caption_clips/<PACK_ID>.json`
