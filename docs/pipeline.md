# LectureSight Offline Pipeline & Evaluation Guide

The LectureSight offline pipeline (`pipeline/`) converts a lecture video into a validated static lecture pack (`manifest.json`, `captions.vtt`, `slides/*.jpg`, `audio/desc_*.wav`, and optional `lecture-audio.wav`) played by the zero-AI web application (`web/`). The companion `eval/` package supports evaluation against verified human gold. Existing exploratory findings and their separate reference provenance are summarized in [evaluation.md](evaluation.md).

## Current source and player workflow

The current public branch is `main`. The notebook retains older bootstrap defaults; before its bootstrap cell, set `LECTURESIGHT_SOURCE_MODE=github` and `LECTURESIGHT_REPO_BRANCH=main` through environment variables or the notebook's supported configuration. Do not silently use a missing historical branch. The source archive alternative remains available for offline recovery.

For a browser-importable complete ZIP, set `COPY_VIDEO_INTO_PACK = True` in the notebook. For the CLI use the existing `--copy-video` build option. Download the generated pack and choose Import Lecture Pack in the Library. Do not copy private research packs into public assets. See [import requirements](reports/LOCAL_LECTURE_IMPORT.md), [architecture](architecture.md) and [evaluation status](evaluation.md).

---

## 1. End-to-End Data Flow

```mermaid
flowchart TD
  V["Input Lecture Video (.mp4)"] --> ING["1. ingest.py (FFmpeg / FFprobe)<br/>16 kHz mono WAV + sampled frames + duration_s"]
  ING --> SLI["2. slides.py (Block SSIM + RGB Histogram / PySceneDetect)<br/>Settled representative frames + resized JPEG thumbnails"]
  SLI --> OCR["3. ocr.py (PaddleOCR / Tesseract / NoOp fallback)<br/>Slide text, bounding boxes, confidences"]
  OCR --> TERMS["terms.py<br/>Candidate slide-OCR domain terms (acronyms, compounds, technical tokens, stoplist)"]
  ING --> ASR["4. asr.py (faster-whisper + VAD)<br/>Optional hotwords / initial_prompt biasing (default off) + word timestamps"]
  TERMS -. "when asr.biasing.enabled = true" .-> ASR
  ASR --> VTT["vtt.py<br/>captions.vtt (<=2 lines, <=42 chars/line, <=17 CPS, preserves math < >)"]
  ASR --> GAPA["5a. gap_detector.py Stage A (Baseline)<br/>Configurable lexical deixis rules (deixis_patterns.yaml)"]
  OCR --> GAPA
  GAPA --> GAPB["5b. gap_detector.py Stage B (LLM Verifier)<br/>+-15s transcript + slide OCR -> strict JSON + 1 retry + uncertain fallback"]
  GAPB --> DESC["6. describe.py + describe_style.md<br/>Silence-derived word budget + optional VLM for chart/diagram only"]
  DESC --> VER["7. verify.py<br/>Numeric & named-entity grounding check -> grounded_score + confidence_label"]
  VER --> TTS["8. tts.py (Piper TTS offline)<br/>Deterministic audio/desc_XXXX.wav + real file duration_s"]
  TTS --> PLA["9. placement.py<br/>Conflict-free silence allocation -> 'gap' vs 'pause'"]
  ASR --> PLA
  PLA --> EXP["10. export_pack.py<br/>transcript_segments + positive sizes.* + JSON Schema & safeAssetPath validation"]
  VTT --> EXP
  SLI --> EXP
  TERMS --> EXP
  EXP --> PACK["Static Pack (<out_dir>/manifest.json)"]
```

---

## 2. Stage-by-Stage Reference

| Stage | Module | Behavior & Key Guarantees |
| --- | --- | --- |
| **1. Ingest** | [pipeline/ingest.py](../pipeline/ingest.py) | Verifies `ffmpeg` and `ffprobe` on `PATH` (raising `FFmpegNotFoundError` with install instructions if missing), probes `duration_s`, extracts `16 kHz` mono PCM WAV (`pcm_s16le`), and samples frames at `ingest.frame_sample_fps` (default `1.0` fps). |
| **2. Slide Detection & OCR** | [pipeline/slides.py](../pipeline/slides.py), [pipeline/ocr.py](../pipeline/ocr.py), [pipeline/terms.py](../pipeline/terms.py) | Runs before ASR so slide text is available for optional ASR term biasing. Combines `10×10` block luminance SSIM and RGB histogram intersection, extracts OCR via `PaddleOCR` / `Tesseract` (`NoOpOCREngine` fallback), and extracts ranked candidate domain terms (acronyms `>=2` uppercase chars, hyphen/underscore/digit compounds, non-sentence-initial capitalized terms, technical words `>=8` chars, and repeated domain words `>=5` chars, filtered by `DEFAULT_TERM_STOPLIST` + `extra_stoplist` and capped at `max_terms: 40`). |
| **3. ASR & D/HoH Captions** | [pipeline/asr.py](../pipeline/asr.py), [pipeline/vtt.py](../pipeline/vtt.py) | Runs `faster-whisper` (default `small`, VAD enabled, `word_timestamps=True`, `temperature=0.0`). When `asr.biasing.enabled: true` (**default `false`**), forwards slide-OCR domain terms via `WhisperModel.transcribe(hotwords=...)` (verified against `faster-whisper` via `inspect.signature`, with automatic fallback to `initial_prompt` on older builds) and keys the disk cache separately for biased vs. unbiased runs. `vtt.py` enforces Deaf/HoH readability constraints: at most **`2` lines per cue**, **`42` characters per line**, and **`17.0` characters per second (CPS)** (extending short cues into trailing speech silence up to `next_start` without overlap, bounded by `min_cue_duration_s: 1.0` and `max_cue_duration_s: 7.0`), while preserving math `<` and `>`. |
| **5. Gap Detection** | [pipeline/gap_detector.py](../pipeline/gap_detector.py) | **Stage A (`rules_only` baseline):** Matches regex cues from [pipeline/configs/deixis_patterns.yaml](../pipeline/configs/deixis_patterns.yaml), pinpoints word timestamps, enforces `min_gap_spacing_s`, and attaches `±15 s` transcript context + active slide OCR (`slide.t <= t`). **Stage B (`rules_plus_llm`):** Queries the configured LLM for strict JSON `{needs_visual, referent_type, confidence, reason}`, validates against `LLM_VERIFIER_JSON_SCHEMA`, retries once on malformed output, and falls back to `status="uncertain"` (`needs_visual=True`) rather than silently passing or dropping. |
| **6. Description Generation** | [pipeline/describe.py](../pipeline/describe.py) | Enforces [pipeline/prompts/describe_style.md](../pipeline/prompts/describe_style.md) (objective, present tense, spoken math, zero invented numbers) under a hard word budget `clamp(floor(silence_s * words_per_second), min_words, max_words)`. Invokes the optional VLM **only** when `vlm.enabled: true` **and** `referent_type` is `"chart"` or `"diagram"`. Assigns `priority=1` (Essential) to equations, charts, diagrams, code, and explicit formula/chart deixis; `priority=2` otherwise. |
| **7. Grounding Verification** | [pipeline/verify.py](../pipeline/verify.py) | Extracts all numeric claims (including spoken math words `"zero"`–`"twenty"`) and named entities / acronyms / Greek symbols (`alpha`–`omega` ↔ `α`–`ω`) and checks each against `(slide_ocr_text ∪ transcript_window ∪ vlm_facts)`. Computes `grounded_score = |supported| / |checked|` (or non-stopword content overlap when `|checked| == 0`). Applies `verify.on_unsupported` (`"strip_and_mark_uncertain"`, `"mark_uncertain"`, or `"drop"`). |
| **8. Offline TTS** | [pipeline/tts.py](../pipeline/tts.py) | Synthesizes deterministic `audio/desc_0001.wav` clips via offline **Piper TTS** (or optional `.mp3` via FFmpeg) and measures `duration_s` directly from the written audio file on disk. |
| **9. Placement** | [pipeline/placement.py](../pipeline/placement.py) | Allocates descriptions into padded ASR/VAD free silence windows overlapping `[t - lookback_s, t + max_delay_s]`. Consumes allocated silence (`+ silence_padding_s`) so back-to-back gaps never overlap; descriptions longer than remaining silence receive `placement="pause"`. |
| **10. Pack Export** | [pipeline/export_pack.py](../pipeline/export_pack.py) | Writes `captions.vtt`, backward-compatible `transcript_segments` (linking each formatted cue to its active `slide_index` and matched slide-OCR `highlighted_terms` for the web player's slide-linked transcript view), optional `lecture-audio.wav`, optional `video.mp4` (`--copy-video`), strictly positive `sizes.*` byte counts (`> 0`), and validates `manifest.json` against `PACK_MANIFEST_JSON_SCHEMA` and `is_safe_asset_path`. |

---

## 3. LLM & VLM Providers (Important Attribution Note)

Every pipeline build and evaluation run records its exact provider and model identifier in `<run_dir>/run_metadata.json` (and, for evaluation runs, in `evidence.json` under `qa_proxy.judge`). Always state plainly which provider produced a given output:

1. **`llm.provider: "hf_local"` (Default for Google Colab T4):**
   - Runs open-source Hugging Face `transformers` weights locally (`Qwen/Qwen2.5-3B-Instruct` in 4-bit NF4, ~2.5 GB VRAM; optional `Qwen/Qwen2-VL-2B-Instruct` in fp16, ~4.5 GB VRAM) at `temperature: 0.0` (`do_sample=False`).
2. **`llm.provider: "openai_compatible"` (Optional Hosted or Local Server API):**
   - Calls an OpenAI-compatible `/chat/completions` endpoint at `temperature: 0.0`, reading its API key strictly by environment variable **name** (`llm.api_key_env`, e.g. `GEMINI_API_KEY` or `OPENAI_API_KEY`). Keys are never stored in YAML configs or prompt logs.
3. **`llm.provider: "heuristic"` (`HeuristicOfflineLLM` — NOT A LANGUAGE MODEL):**
   - **Plain disclosure:** `HeuristicOfflineLLM` is a deterministic string/OCR rule stub used strictly for zero-GPU, zero-network smoke tests and pure `rules + OCR` fallback runs. **It is NOT a language model** and must never be reported as LLM verification or LLM QA evaluation.

All LLM and VLM calls are cached under `cache_dir` by the SHA-256 hash of `(provider, model, temperature, system_prompt, user_prompt, image_sha256)` and logged with prompts and raw outputs under `<run_dir>/llm_logs/`.

---

## 4. YAML Configuration Reference (`pipeline/configs/default.yaml`)

| Section | Key Settings & Defaults |
| --- | --- |
| Top-level | `seed: 42`, `cache_dir: ".cache/lecturesight"`, `cache_enabled: true`, `runs_dir: "runs"` |
| `ingest` | `sample_rate_hz: 16000`, `frame_sample_fps: 1.0`, `export_lecture_audio: true`, `lecture_audio_filename: "lecture-audio.wav"` |
| `asr` | `model_size: "small"`, `language: "en"`, `device: "auto"`, `compute_type: "auto"`, `vad_filter: true`, `min_silence_duration_ms: 400`, `word_timestamps: true`, `min_gap_silence_s: 0.6`, `biasing: { enabled: false, mechanism: "hotwords", max_terms: 40, min_char_length: 3, max_char_length: 40, min_technical_length: 8, min_frequency: 1, min_repeat_frequency: 2, extra_stoplist: [] }` |
| `vtt` | `max_lines_per_cue: 2`, `max_chars_per_line: 42`, `max_chars_per_second: 17.0`, `min_cue_duration_s: 1.0`, `max_cue_duration_s: 7.0`, `max_cue_chars: 84` |
| `slides` | `backend: "auto"`, `ssim_change_threshold: 0.88`, `hist_change_threshold: 0.85`, `min_slide_duration_s: 2.0`, `settle_offset_s: 0.5`, `thumb_width: 960`, `thumb_jpeg_quality: 82`, `slides_subdir: "slides"` |
| `ocr` | `engine: "auto"` (`paddleocr` → `tesseract` → `noop`), `lang: "en"`, `min_box_confidence: 0.35` |
| `gap_detector` | `mode: "rules_plus_llm"` (or `"rules_only"`), `patterns_file: null` (uses `deixis_patterns.yaml`), `context_window_s: 15.0`, `min_gap_spacing_s: 3.0`, `min_verifier_confidence: 0.55` |
| `llm` | `provider: "hf_local"`, `model_name: "Qwen/Qwen2.5-3B-Instruct"`, `load_in_4bit: true`, `max_new_tokens: 256`, `temperature: 0.0`, `api_base_url`, `api_key_env: "GEMINI_API_KEY"` |
| `vlm` | `enabled: false` (off by default), `provider: "hf_local"`, `model_name: "Qwen/Qwen2-VL-2B-Instruct"`, `max_new_tokens: 192`, `temperature: 0.0` |
| `describe` | `words_per_second: 2.5`, `min_words: 6`, `max_words: 28`, `default_pause_budget_words: 22` |
| `verify` | `on_unsupported: "strip_and_mark_uncertain"` (`"mark_uncertain"` \| `"drop"`), `high_confidence_min_grounded: 0.8` |
| `tts` | `engine: "piper"` (`"silent_wav"` \| `"none"`), `piper_voice: "en_US-lessac-medium"`, `piper_model_path: null`, `output_format: "wav"` (`"mp3"`), `audio_subdir: "audio"` |
| `placement` | `lookback_s: 0.5`, `max_delay_s: 2.5`, `silence_padding_s: 0.15` |
| `export` | `video_filename: "video.mp4"`, `captions_filename: "captions.vtt"`, `copy_video: false`, `default_license` |
| `eval` | `match_tolerance_s: 2.0`, `confidence_level: 0.95`, `results_dir: "eval/results"`, `gold_dir: "eval/gold"` |

---

## 5. Running on Google Colab

Open [notebooks/build_pack_colab.ipynb](../notebooks/build_pack_colab.ipynb) in Google Colab and run **Steps 1 → 12** in order:

1. **Step 1 — Runtime & GPU diagnostics:** Select **Runtime → Change runtime type → T4 GPU** and verify GPU/VRAM, CPU, RAM, and disk space.
2. **Step 2 — Repository acquisition & source validation (`pipeline/colab_runtime.py`):**
   - **Mode A (`SOURCE_MODE = "github"`):** Verifies `REPO_BRANCH` (default `"captions"`) exists on GitHub via `git ls-remote` (never silently falling back to `main`), clones/updates idempotently, and prints the exact branch + commit SHA.
   - **Mode B (`SOURCE_MODE = "upload_zip"`):** Use when your latest local branch has not been pushed to GitHub yet. Create a clean, secret-free source ZIP from tracked Git files on Windows PowerShell:
     ```powershell
     git archive --format=zip -o lecturesight-src.zip HEAD
     ```
     Upload `lecturesight-src.zip` when prompted; Step 2 validates archive paths (rejecting traversal, symlinks, and `.env` files), resolves `REPO_ROOT`, updates `os.chdir` + `sys.path`, and runs `from pipeline.cli import main as pipeline_cli`.
   - **Mode C (`SOURCE_MODE = "google_drive"`):** Mounts Google Drive only when chosen and loads a folder or `.zip` archive from `DRIVE_SOURCE_PATH`.
3. **Steps 3 & 4 — Dependencies & providers:** Installs `ffmpeg`, `tesseract-ocr`, `tesseract-ocr-vie`, `espeak-ng`, and `pipeline/requirements.txt`; ensures offline **Piper TTS** is executable (installing the official standalone Linux x86_64 `piper` binary on Python 3.12 where `piper-phonemize` wheels are absent) and downloads `en_US-lessac-medium.onnx` + `.onnx.json`.
4. **Step 5 — Optional secrets:** Reads optional keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `LECTURESIGHT_LLM_API_KEY`, `HF_TOKEN`) from Colab Secrets strictly by variable **name** without printing values (default `hf_local` requires zero keys).
5. **Steps 6–10 — Video validation, preflight, pack build, pack verification & ZIP download:** Upload or select a licensed lecture video (`ffprobe`-validated for container, positive duration, video stream, and audio stream), run preflight checks, execute `python -m pipeline build` (with stage-boundary GPU memory release), validate all generated pack assets (`manifest.json`, `captions.vtt`, `slides/`, `audio/`, `transcript_segments`, positive `sizes.*`), and download `<PACK_ID>_pack.zip`.
6. **Steps 11 & 12 — Audio-description (`eval`) & Deaf/HoH paired caption (`caption-eval`) evaluation:** Runs offline evaluation against human annotations in `eval/gold/<PACK_ID>.json` (`--publish` disabled by default until manually reviewed).

Before committing any edits to `.ipynb` notebooks, strip outputs and execution counts:

```bash
python -m pipeline.strip_notebook notebooks/build_pack_colab.ipynb
python -m pipeline.strip_notebook --check notebooks/build_pack_colab.ipynb
```

---

## 6. Human Gold Annotation, Evaluation & Publishing `evidence.json`

### Step 1: Annotate Real Clips
Follow [eval/annotate_guide.md](../eval/annotate_guide.md). Use `eval.annotate_helper` to list timestamped WebVTT cues and create an empty skeleton:

```bash
python -m eval.annotate_helper packs_out/clip_01/captions.vtt \
  --clip-id clip_01 \
  --annotator "[YOUR FULL NAME]" \
  --out eval/gold/clip_01.json

python -m pipeline validate-gold eval/gold/clip_01.json
```

### Step 2: Run Evaluation Without Publishing First
Run `eval` and inspect the generated directory before publishing anything to the web app:

```bash
python -m pipeline eval \
  --config pipeline/configs/default.yaml \
  --gold-dir eval/gold \
  --packs-dir packs_out \
  --run-id run_01
```

> **Refusal safeguard:** If `eval/gold/` contains only [EXAMPLE_TEMPLATE.json](../eval/gold/EXAMPLE_TEMPLATE.json) or zero non-empty `visual_moments`, `python -m pipeline eval` exits with status `2` and writes **no** `evidence.json`.

Inspect the outputs in `eval/results/run_01/`:
- `summary.csv` and `summary.json` — raw `TP`/`FP`/`FN` counts, Wilson 95% confidence intervals, `added_wpm` comparing the gap-targeted pipeline against the `"describe-every-slide-change"` control baseline, and 3-condition QA proxy scores (`transcript_only`, `with_pipeline_descriptions`, `with_slide_change_control`).
- `clips/<clip_id>.json` — per-clip matched timestamps and individual QA responses.
- `run_metadata.json` — exact provider/model names, package versions, and seed.
- `evidence.json` — schema-validated v1 summary for `/evidence`.

### Step 3: Publish `evidence.json` Only After Reviewing Results
Once you have inspected `summary.json`, `clips/*.json`, and `run_metadata.json` and confirmed the run used real models on real gold-annotated clips (not synthetic fixtures or `heuristic`), re-run with `--publish` (or copy `eval/results/run_01/evidence.json`) to `web/public/packs/evidence.json`:

```bash
python -m pipeline eval \
  --config pipeline/configs/default.yaml \
  --gold-dir eval/gold \
  --packs-dir packs_out \
  --run-id run_01_published \
  --publish
```

### Step 4: Deaf/HoH Caption Accuracy Evaluation (`caption-eval`)
To evaluate whether slide-derived ASR term biasing improves caption accuracy on real recordings without any LLM judge ([eval/caption_eval.py](../eval/caption_eval.py)):

1. Record or transcribe a verbatim human `reference_transcript` (and optional `reference_terms`) in `eval/gold/<clip_id>.json`. **Target terms for term recall are taken strictly from the human reference, never from slide OCR.**
2. Build an unbiased pack (`asr.biasing.enabled: false`, default) and a biased pack (`asr.biasing.enabled: true`), then run:
   ```bash
   python -m pipeline caption-eval \
     --gold-dir eval/gold \
     --unbiased-packs-dir packs_unbiased \
     --biased-packs-dir packs_biased \
     --results-dir eval/results \
     --run-id caption_run_01
   ```
3. `caption-eval` refuses with exit code `2` if human `reference_transcript` entries are missing. Otherwise it writes `caption_eval_summary.json`, `caption_eval_summary.csv`, and per-clip raw counts (`substitutions`, `deletions`, `insertions`, `hits`, `n_ref_words`, `WER`, unique & occurrence reference-term recall, Wilson 95% CI, and an honest plain verdict `"improved"`, `"no_improvement"`, or `"mixed"`).

---

## 7. Known Failure Modes

1. **Unspoken visual moments without lexical deixis:** If a lecturer silently writes or advances a slide without uttering any demonstrative or spatial cue covered in `deixis_patterns.yaml`, Stage A will miss the moment (False Negative).
2. **Camera cuts & chalkboard handwriting:** Rapid Picture-in-Picture lecturer cuts or continuous handwriting on a blackboard can either trigger extra slide cuts or yield low OCR recall compared to clean PDF/slide screencasts.
3. **Dense LaTeX & symbolic OCR errors:** Standard Tesseract/PaddleOCR frequently mangles multi-line fractions, matrices, subscripts, and integrals; even when `verify.py` strips unsupported numbers/entities and marks `confidence_label: "uncertain"`, complex math should be human-edited.
4. **Silence starvation in fast lectures:** Rapid speakers leave few pauses `>= 1.5–2.5 s`; `placement.py` safely assigns `placement: "pause"` rather than talking over the lecturer, increasing playback duration in *Pause and describe* mode.
5. **TTS math pronunciation:** Piper TTS speaks expanded ASCII words accurately (`"beta zero"`), but unexpanded raw symbols that slip past `describe.py` may be pronounced awkwardly.
6. **QA proxy ceiling/floor effects:** Multiple-choice QA accuracy by an LLM at `temperature=0` can guess options from prior domain knowledge despite the system prompt forbidding outside knowledge; always inspect `speech_only` vs `slide_only` subsets and treat QA proxy numbers strictly as an offline sanity check, not learner comprehension.

## Release preparation, 16 December 2026

C3.3 modifications are documented in PHASE_C3_IMPROVEMENT_REPORT.md. Frozen D2 source hashes bind the planned independent comparison. Four validated local D3 archives are still outstanding.
