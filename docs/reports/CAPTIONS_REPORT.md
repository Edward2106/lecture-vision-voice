# Deaf & Hard-of-Hearing Captioning and Slide-Linked Transcript Report

**Branch:** `captions` (branched from `pipeline` at `f912ce9`)  
**Scope:** Slide-derived ASR term biasing (offline pipeline, default off), 2-line / 42-char / 17-CPS caption formatting, deterministic WER and reference-term recall evaluation (`eval/caption_eval.py`), and backward-compatible slide-linked transcript UI in `web/`.

> **Honesty & Zero-Fabrication Statement:** No unmeasured caption accuracy improvement is claimed in this report or anywhere in the repository. Because `eval/gold/` currently ships only with [eval/gold/EXAMPLE_TEMPLATE.json](../../eval/gold/EXAMPLE_TEMPLATE.json) (`"template": true`) and no live lecture audio or human reference scripts are checked into the repository, real `faster-whisper` WER and term-recall deltas have **not yet been measured**. When run on real clips on Google Colab, if slide-OCR biasing does not improve WER or term recall (or degrades WER via over-biasing), `eval/caption_eval.py` reports `"no_improvement"` or `"mixed"` plainly.

---

## 1. Commits on `captions`

| Commit | Summary | Key Files |
| --- | --- | --- |
| `bba38d7` | `feat(captions): add slide-OCR term biasing and 2-line CPS caption formatting` | [pipeline/terms.py](../../pipeline/terms.py), [pipeline/asr.py](../../pipeline/asr.py), [pipeline/vtt.py](../../pipeline/vtt.py), [pipeline/config.py](../../pipeline/config.py), [pipeline/configs/default.yaml](../../pipeline/configs/default.yaml), [pipeline/schemas.py](../../pipeline/schemas.py), [pipeline/export_pack.py](../../pipeline/export_pack.py), [pipeline/orchestrator.py](../../pipeline/orchestrator.py), [tests/test_captions_pipeline.py](../../tests/test_captions_pipeline.py) |
| `1fe17e5` | `feat(eval): add deterministic caption WER and reference-term recall evaluator` | [eval/caption_eval.py](../../eval/caption_eval.py), [eval/gold_validator.py](../../eval/gold_validator.py), [eval/annotate_guide.md](../../eval/annotate_guide.md), [eval/gold/EXAMPLE_TEMPLATE.json](../../eval/gold/EXAMPLE_TEMPLATE.json), [pipeline/cli.py](../../pipeline/cli.py), [tests/test_caption_eval.py](../../tests/test_caption_eval.py) |
| `50b08df` | `feat(web): add backward-compatible slide-linked transcript view with highlighted terms` | [web/src/types/pack.ts](../../web/src/types/pack.ts), [web/src/lib/packs.ts](../../web/src/lib/packs.ts), [web/src/lib/transcript-links.ts](../../web/src/lib/transcript-links.ts), [web/src/components/Player.tsx](../../web/src/components/Player.tsx), [web/src/styles.css](../../web/src/styles.css), [web/src/i18n/en.json](../../web/src/i18n/en.json), [web/src/i18n/vi.json](../../web/src/i18n/vi.json), [web/src/test/packs.test.ts](../../web/src/test/packs.test.ts), [web/src/test/player.test.tsx](../../web/src/test/player.test.tsx), [web/src/test/accessibility.test.tsx](../../web/src/test/accessibility.test.tsx), [web/src/test/pipeline-compat.test.ts](../../web/src/test/pipeline-compat.test.ts) |
| *(HEAD)* | `docs(captions): update pipeline/schema docs, Colab wrapper, and add CAPTIONS_REPORT` | [README.md](../../README.md), [docs/pipeline.md](../pipeline.md), [docs/schema.md](../schema.md), [notebooks/build_pack_colab.ipynb](../../notebooks/build_pack_colab.ipynb), `docs/reports/CAPTIONS_REPORT.md` |

---

## 2. Implemented Design & Documented Parameters

### Step 1 — Slide-OCR Candidate Domain Term Extraction & Switchable ASR Biasing
- **Execution order (`pipeline/orchestrator.py`):** Slide change detection and slide OCR now run **before** ASR so extracted slide vocabulary can optionally condition transcription while also populating slide-linked transcript metadata.
- **Documented extraction rule (`pipeline/terms.py`):**
  - Tokenizes slide OCR text into candidate words (letters with optional internal `-`, `_`, or digits such as `Gauss-Markov`, `beta_1`, `R2`), rejecting tokens outside `[3, 40]` characters (`min_char_length: 3`, `max_char_length: 40`), pure numbers, and entries in `DEFAULT_TERM_STOPLIST` + `asr.biasing.extra_stoplist` (function words, common academic discourse verbs, and generic slide chrome such as `slide`, `lecture`, `introduction`, `summary`, `figure`, `table`).
  - Accepts tokens matching at least one technical tier:
    1. **Tier 4 (Acronyms):** `>= 2` uppercase characters (`OLS`, `MSE`, `ANOVA`, `SVD`).
    2. **Tier 3 (Compounds & Symbols):** Internal `-` / `_`, digits, or mid-word uppercase (`Gauss-Markov`, `PyTorch`, `beta_1`, `L2`).
    3. **Tier 2 (Domain Nouns & Long Technical Lexicon):** Non-sentence-initial capitalized nouns (`>= 4` chars) or technical words with `len >= min_technical_length` (default `8`, e.g. `heteroscedasticity`, `eigenvalues`, `residuals`).
    4. **Tier 1 (Repeated Domain Words):** Words of length `>= 5` occurring at least `min_repeat_frequency: 2` times across slides.
  - Ranks deterministically by `(tier, frequency, -first_seen_order)` and caps at `max_terms: 40`.
- **`faster-whisper` biasing mechanism (`pipeline/asr.py`):**
  - Verified against `faster-whisper` (`>=1.1.0`): `WhisperModel.transcribe` accepts both `hotwords: Optional[str] = None` and `initial_prompt: Optional[Union[str, Iterable[int]]] = None`.
  - `build_bias_kwargs` inspects `transcribe` with `inspect.signature` at runtime: when `mechanism: "hotwords"` (default), it passes `hotwords=", ".join(terms)` and falls back automatically to `initial_prompt="Key terms: ..."` if an older build lacks `hotwords`.
  - **Default OFF:** `asr.biasing.enabled` defaults to `false` in [pipeline/config.py](../../pipeline/config.py) and [pipeline/configs/default.yaml](../../pipeline/configs/default.yaml).
  - **Cache isolation:** Both `FasterWhisperASR._cache_key` and `CachedASRWrapper` hash the active `(mechanism, effective_terms)` list so unbiased and biased runs never collide in `.cache/lecturesight`.

### Step 2 — Caption Readability Constraints (`pipeline/vtt.py`)
- **Documented defaults (configurable under `vtt.*` in `pipeline/configs/default.yaml`):**
  - `max_lines_per_cue`: **`2`** (strict upper bound on lines per WebVTT cue).
  - `max_chars_per_line`: **`42`** characters per line (`max_cue_chars: 84` across two lines).
  - `max_chars_per_second`: **`17.0` CPS** maximum target reading speed (aligned with broadcast D/HoH captioning guidelines of 15–17 CPS).
  - `min_cue_duration_s`: **`1.0` s**; `max_cue_duration_s`: **`7.0` s**.
- **Timing & math safety:** Long ASR segments split on word timestamps (or character-weighted fallback) so no cue exceeds `2` lines or `42` chars/line. Fast utterances extend their cue `end` timestamp into available trailing silence up to `min(max_cue_duration_s, next_cue.start)` without creating overlapping cues. Syntax-aware balanced wrapping prefers punctuation boundaries and avoids splitting relational/math operators (`0 < x`, `x > 1`, `y -> z`).

### Step 3 — Deterministic Caption Evaluation (`eval/caption_eval.py`)
- **CLI entry point:** `python -m pipeline caption-eval --gold-dir eval/gold --unbiased-packs-dir ... --biased-packs-dir ...`
- **No LLM judge:**
  - **Word Error Rate (`compute_wer`):** Exact dynamic-programming word-level Levenshtein alignment (`WER = (S + D + I) / N_ref`), outputting raw integer `substitutions`, `deletions`, `insertions`, `hits`, `n_ref_words`, `n_hyp_words`, and `wer`.
  - **Reference-only domain term recall (`compute_term_recall`):** Target terms are resolved **strictly from the human reference** (`gold.reference_terms` if annotated, otherwise extracted from `gold.reference_transcript` — never from slide OCR, verified explicitly in `tests/test_caption_eval.py` with an OCR-only distractor `"Eigenvalue"`). Outputs raw counts (`k`, `n`), Wilson 95% score confidence intervals, occurrence-weighted recall, `matched_terms`, and `missed_terms`.
  - **Refusal gate:** Raises `MissingReferenceTranscriptError` (CLI exit code `2`, writing zero result files) when `eval/gold/` contains no non-template gold files with a non-empty `reference_transcript`.

### Step 4 — Backward-Compatible Manifest & Slide-Linked Transcript UI (`web/`)
- **Schema extension:** Optional `transcript_segments?: Array<{ start, end, slide_index, highlighted_terms }>` on `PackManifest`. Legacy packs without `transcript_segments` (including `web/public/packs/demo-mock/manifest.json`) parse identically (`transcript_segments === undefined`), preserving service-worker `validAsset` round-trip manifest verification in [web/src/lib/offline.ts](../../web/src/lib/offline.ts).
- **Web player (`web/src/components/Player.tsx`):**
  - Adds a `"Slide thumbnails and key terms"` / `"Hình thu nhỏ trang chiếu và thuật ngữ chính"` checkbox in the Transcript panel (enabled by default when slides or `transcript_segments` exist).
  - Displays the linked local slide thumbnail (`alt=""`, `aria-hidden="true"` to prevent redundant screen-reader image noise while supporting click-to-seek) and `"Slide {index}"` / `"Trang chiếu {index}"` label beside each cue button, plus high-contrast `<mark class="transcript-term">` highlights (WCAG AA contrast tokens + bold + underline + `@media (forced-colors: active)` `Mark`/`MarkText`) inside cue text without changing the cue button's accessible name or keyboard/focus behavior.

---

## 3. Verification Commands & Real Results

### Baseline (Before Changes, Commit `f912ce9`)
- `.\.venv\Scripts\python.exe -m pytest` → **`24 passed, 1 skipped in 1.87s`**
- `cd web; node ./node_modules/vitest/vitest.mjs run` → **`14` test files, `84` tests passed (`exit 0`)**
- `cd web; node ./node_modules/typescript/bin/tsc --noEmit` → **`0` errors (`exit 0`)**
- `cd web; node ./node_modules/vite/bin/vite.js build` → **Production client + SSR + Nitro build succeeded (`exit 0`)**

### Final Verification (Branch `captions`)

| Check | Exact Command | Real Result |
| --- | --- | --- |
| **Python unit & integration suite** | `.\.venv\Scripts\python.exe -m pytest -v` | **`30 passed, 1 skipped in 1.93s`** (`1` live-FFmpeg binary test skipped because `ffmpeg` is not on host `PATH`) |
| **Colab notebook hygiene** | `.\.venv\Scripts\python.exe -m pipeline.strip_notebook --check notebooks/build_pack_colab.ipynb` | **`exit 0`** (valid nbformat v4 JSON, `0` outputs, `0` non-null `execution_count`s) |
| **Web unit, a11y, i18n & Python cross-check** | `cd web; node ./node_modules/vitest/vitest.mjs run` | **`14` test files, `86` tests passed (`exit 0`)**, including `axe-core` structural checks, `en`/`vi` key & placeholder parity, and live Python → TypeScript `transcript_segments` + `validAsset` round-trip |
| **Web TypeScript strict check** | `cd web; node ./node_modules/typescript/bin/tsc --noEmit` | **`0` errors (`exit 0`)** |
| **Web production bundle & SW build** | `cd web; node ./node_modules/vite/bin/vite.js build` | **`exit 0`** (`.output/public/sw.js` generated cleanly; client, SSR, and Nitro bundles built) |
| **Runtime AI & external network audit** | Static scan of `web/src/**/*.{ts,tsx}` (excluding `test/`) for `https?://`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, and AI SDK imports | **`0` AI imports; `0` new external URLs.** Every `fetch()` targets same-origin `/packs/...`; only existing Google Fonts `<link>` tags in `web/src/routes/__root.tsx` use `https://` |
| **Markdown link & anchor check** | Check all relative links across root `.md`, `docs/*.md`, `eval/*.md`, and `pipeline/prompts/*.md` | **`0` broken links or anchors** |
| **Working-tree secrets scan** | Regex scan across tracked files for API keys, tokens, private Drive/Colab IDs, and `.env` secrets | **`0` secrets found** |

---

## 4. What Was Tested Only With Fakes vs. What Was NOT Verified

### Tested Locally With Deterministic Fakes / Synthetic Fixtures
- Slide-OCR candidate term extraction, stoplist filtering, and ranking (`tests/test_captions_pipeline.py`).
- `faster-whisper` `hotwords` and fallback `initial_prompt` signature forwarding and separate disk-cache keying (`tests/test_captions_pipeline.py` using fake `transcribe` callables and `_BiasAwareFakeASR`).
- 2-line wrapping, 42-char line bound, 17-CPS duration extension into trailing silence, and math inequality preservation (`tests/test_captions_pipeline.py`, `tests/test_m1_ingest_asr_vtt.py`).
- Hand-computed 8-word Levenshtein WER (`S=3, D=1, I=1, H=4, WER=5/8=0.625`) and 4-term reference-only recall (`1/4=0.25` vs `4/4=1.0`), missing-reference refusal, and non-improvement verdict reporting (`tests/test_caption_eval.py`).
- Python-exported `manifest.json` (`transcript_segments`) → TypeScript `parseManifest` + `offline.ts` `validAsset` compatibility (`web/src/test/pipeline-compat.test.ts`) and React slide-linked transcript rendering / seeking / `axe-core` checks (`web/src/test/player.test.tsx`, `web/src/test/accessibility.test.tsx`).

### NOT Verified Locally
- **Real `faster-whisper` WER or term-recall improvement on real lecture audio:** Not measured locally (requires `faster-whisper` + `ctranslate2` weights, `ffmpeg`, and human-transcribed real lecture clips). Biasing can either help domain terms or hurt WER if noisy OCR tokens over-bias beam search; measure on Colab before making any empirical claim.
- **Google Colab T4 GPU runtime execution** of the updated notebook cell 8 (`caption-eval`).
- **Vietnamese (`vi`) ASR term biasing and real screen-reader testing** (NVDA, JAWS, VoiceOver, TalkBack).

---

## 5. Human Checklist: Running Caption Evaluation on Google Colab

1. **Prepare a real clip and verbatim human reference script:**
   - Record a short self-authored lecture clip with slides (e.g. `clip_01.mp4`) from a written speaker script, or transcribe a permissively licensed clip **by hand** (never use unedited Whisper output as ground truth).
   - Create `eval/gold/clip_01.json` from [eval/gold/EXAMPLE_TEMPLATE.json](../../eval/gold/EXAMPLE_TEMPLATE.json) with `"template": false`, `"clip_id": "clip_01"`, `"reference_transcript": "<your verbatim human transcript>"`, and optional `"reference_terms": ["..."]`.
   - Validate the gold file:
     ```bash
     python -m pipeline validate-gold eval/gold/clip_01.json
     ```
2. **Open `notebooks/build_pack_colab.ipynb` on Google Colab (T4 GPU):**
   - Run Cells **1–4** to verify the GPU, clone the repository, and install `ffmpeg`, `tesseract-ocr`, `pipeline/requirements.txt`, and the offline Piper voice.
3. **Build paired unbiased and slide-OCR-biased packs:**
   - **Unbiased build (default `asr.biasing.enabled: false`):**
     ```bash
     python -m pipeline build data/raw/clip_01.mp4 \
       --out packs_out/clip_01 \
       --config pipeline/configs/default.yaml \
       --pack-id clip_01
     ```
   - **Biased build (`asr.biasing.enabled: true`):** Create a two-line override YAML `biased.yaml` (`asr: { biasing: { enabled: true, mechanism: "hotwords" } }`) and build into `packs_biased/clip_01`:
     ```bash
     python -m pipeline build data/raw/clip_01.mp4 \
       --out packs_biased/clip_01 \
       --config biased.yaml \
       --pack-id clip_01
     ```
4. **Run Cell 8 (`python -m pipeline caption-eval`):**
   ```bash
   python -m pipeline caption-eval \
     --gold-dir eval/gold \
     --unbiased-packs-dir packs_out \
     --biased-packs-dir packs_biased \
     --results-dir eval/results \
     --run-id colab_caption_eval_run
   ```
5. **Inspect and report results honestly:**
   - Open `eval/results/colab_caption_eval_run/caption_eval_summary.json` and `caption_clips/clip_01.json`.
   - Report the exact `n_ref_words`, `substitutions`, `deletions`, `insertions`, `wer`, `unique_term_recall` (`k / n` and 95% Wilson interval), and `verdict` (`"improved"`, `"no_improvement"`, or `"mixed"`) verbatim—including if biasing showed zero improvement or worsened WER.
