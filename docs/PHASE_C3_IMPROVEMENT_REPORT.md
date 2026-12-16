# Phase C3.3 pipeline improvements

## Changes tied to observed failures

| Finding | Implementation and boundary |
|---|---|
| A representative slide can show a different state from the cue | The pack builder now takes the last sampled frame at or before each lexical candidate. It OCRs each selected path once per candidate batch and passes the text to Stage B, description generation and verification. Optional diagram/chart VLM calls use the same frame. A cue before the first sample has no frame evidence. Slide-level OCR remains available for navigation and ASR terminology. |
| Flattened OCR and surrounding speech encouraged unsupported associations | Tesseract retains block/paragraph/line boundaries among confidence-filtered words. Classifier and description instructions address ambiguous label/value order, already-spoken facts and future narration. Visual grounding now marks a spoken number uncertain when its only token support comes from narration. The original lexical score remains an audit statistic. |
| The word cap cut grammatical sentences | The limiter keeps the last complete sentence that fits when available. If the first sentence alone exceeds the budget, the clipped fallback is flagged and cannot receive a high confidence label. |
| Spoken information and nearby descriptions repeated | Exact sentences already present in the cue utterance are removed before budgeting. An empty draft is omitted. Verification removes exact sentence repeats from consecutive retained descriptions on the same slide when the previous utterance is in the current context and the cues are within the configured context window. Remaining claims are verified again before TTS. Paraphrase similarity is deliberately unscored. |
| Silence estimates could include elapsed time or padding | Word budgeting uses the configured placement lookback, maximum start delay and padding. It counts only the usable remainder of an interval. Final placement still measures the synthesized WAV against available space. There was no scheduling fault in the seven frozen pauses. |

Production changes are in pipeline/ocr.py, pipeline/gap_detector.py, pipeline/orchestrator.py, pipeline/describe.py, pipeline/verify.py, pipeline/schemas.py and pipeline/prompts/describe_style.md. The regression cases are in tests/test_description_evidence.py. No matching tolerance, lexical cooldown, OCR confidence threshold or slide-cut threshold was fitted to the excerpt.

## Verification

The complete Python suite ran on Windows with 41 passing tests and one skip because FFmpeg was unavailable on the test process PATH. The first run used a temporary test repository inside the real repository and failed bootstrap isolation. Running with the normal external temporary directory resolved those failures. All 86 web tests passed across 14 Vitest files. The five new synthetic tests cover sampled-frame selection including an absent or future frame, VLM/OCR frame agreement, OCR line preservation and filtering, decimal-safe sentence budgeting, partial silence windows, transcript-only numeric support, clipped confidence, localized deduplication and literal narration suppression.

The frozen pack hash was verified after the changes. The C2, C3.1 and C3.2 JSON results were read in place. No new pack or post-change inference score was generated. The observed development-set failures motivated these changes, so replay on this excerpt would be a development-set exploratory result.

## Phase D readiness

Phase D can begin independent validation and private integration. A held-out lecture with verified frame-level annotations is needed to assess accuracy and the cost of candidate-frame OCR. The detector still starts from lexical speech cues and can miss silent animation or a delayed visual transition. Sampled frames can miss short-lived states. OCR line grouping cannot recover ambiguous columns, colors or highlights. Exact sentence checks miss paraphrases. Token checks do not prove that a visible value belongs to a particular cell, and a short-budget single sentence can still need editing. There is no measured post-change gain or learner outcome.
