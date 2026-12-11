# Gold Annotation Guide (`eval/gold/<clip-id>.json`)

Evaluation in LectureSight compares offline pipeline output against human-annotated **gold files** authored by the project owner. No fabricated or synthetic numbers may ever be placed in `eval/gold/` or published to `web/public/packs/evidence.json`.

---

## 1. Workflow for Annotating a Clip

1. Run the pipeline on a real licensed lecture clip (for example `clip_01.mp4`) so `captions.vtt` and `slides/` are available:
   ```bash
   python -m pipeline build path/to/clip_01.mp4 --out packs_out/clip_01 --config pipeline/configs/default.yaml
   ```
2. Print the timestamped transcript cues and initialize an empty gold JSON file:
   ```bash
   python -m eval.annotate_helper packs_out/clip_01/captions.vtt \
     --clip-id clip_01 \
     --annotator "[YOUR FULL NAME]" \
     --out eval/gold/clip_01.json
   ```
3. Watch the video while reading the printed cue list. Record every visual-dependent moment and 3–6 multiple-choice comprehension questions in `eval/gold/clip_01.json`.
4. Validate your gold file before running `eval`:
   ```bash
   python -m pipeline validate-gold eval/gold/clip_01.json
   ```

---

## 2. Gold File JSON Schema

```json
{
  "template": false,
  "clip_id": "clip_01",
  "pack_dir": "packs_out/clip_01",
  "duration_s": 180.0,
  "lang": "en",
  "annotator": "[YOUR FULL NAME]",
  "notes": "Optional provenance and clip context.",
  "reference_transcript": "Optional verbatim human reference script or transcript for Deaf/HoH caption WER and term-recall evaluation.",
  "reference_terms": ["OLS", "Gauss-Markov", "heteroscedasticity"],
  "visual_moments": [
    {
      "t_start": 41.5,
      "t_end": 44.0,
      "referent_type": "equation",
      "note": "Speaker says 'plugging this into our loss' while pointing at MSE formula.",
      "reference_description": "Optional concise reference description of the visual."
    }
  ],
  "qa_items": [
    {
      "question": "In the loss formula shown at 0:42, what exponent is applied to the residual (y_i - y_hat_i)?",
      "options": ["1 (absolute error)", "2 (squared error)", "3 (cubic error)", "1/2 (square root)"],
      "answer_index": 1,
      "requires": "slide_only",
      "t": 42.0
    }
  ]
}
```

### Field Rules
- `template`: Must be `false` (or omitted) on real gold files. Files with `"template": true` (such as [EXAMPLE_TEMPLATE.json](gold/EXAMPLE_TEMPLATE.json)) are automatically ignored by the evaluation runner.
- `clip_id`: ASCII letters, digits, underscores, or hyphens (`^[A-Za-z0-9_-]+$`), matching the built pack ID.
- `visual_moments`:
  - Mark moments where a blind listener **loses meaning** without seeing the slide (`t_start <= t_end`, in seconds).
  - Do **not** mark moments where the lecturer already reads the entire formula or bullet aloud verbatim.
  - `referent_type`: one of `"text"`, `"equation"`, `"chart"`, `"diagram"`, `"code"`, `"other"`.
- `qa_items`:
  - `options`: 2 to 6 distinct answer choices.
  - `answer_index`: 0-based integer index into `options`.
  - `requires`: `"slide_only"` (answer appears only visually), `"speech_only"` (control check answerable from speech), or `"both"` (requires linking speech + visual).
- `reference_transcript` *(optional for visual-gap `eval`, required for `caption-eval`)*:
  - Human verbatim reference script or manually verified transcript for the clip (never copied unedited from ASR output).
  - `python -m pipeline caption-eval` refuses to run unless at least one non-template gold file has a non-empty `reference_transcript`.
- `reference_terms` *(optional)*:
  - Explicit list of human-chosen domain terms that appear in `reference_transcript`. When omitted, `eval/caption_eval.py` extracts reference domain terms deterministically from `reference_transcript` itself — **never** from slide OCR.

---

## 3. Running Caption Accuracy Evaluation (`caption-eval`)

To measure Word Error Rate (`WER = (S + D + I) / N_ref`) and reference-only domain term recall with and without slide-OCR biasing:

```bash
# 1. Build unbiased pack (default: asr.biasing.enabled = false)
python -m pipeline build path/to/clip_01.mp4 --out packs_unbiased/clip_01 --config pipeline/configs/default.yaml

# 2. Build biased pack (set asr.biasing.enabled: true in a config override)
python -m pipeline build path/to/clip_01.mp4 --out packs_biased/clip_01 --config pipeline/configs/biased.yaml

# 3. Compare both against eval/gold/*.json human reference_transcript entries
python -m pipeline caption-eval \
  --gold-dir eval/gold \
  --unbiased-packs-dir packs_unbiased \
  --biased-packs-dir packs_biased \
  --results-dir eval/results
```

---

## 4. Timestamp Matching Rule Used in Detection Metrics

During evaluation (`eval/metrics.py`), a predicted description at timestamp $t_{\text{pred}}$ matches a gold moment $[t_{\text{start}}, t_{\text{end}}]$ if and only if:

$$t_{\text{start}} - \tau \le t_{\text{pred}} \le t_{\text{end}} + \tau$$

where $\tau$ is `eval.match_tolerance_s` (default **$\pm 2.0\text{ s}$**). Matching is strictly **one-to-one** (each gold moment can be matched by at most one prediction, and each prediction can match at most one gold moment, greedily ordered by minimum distance to the gold interval). Unmatched predictions count as False Positives (`FP`); unmatched gold moments count as False Negatives (`FN`).
