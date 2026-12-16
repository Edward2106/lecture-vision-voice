# Phase C3.3 error analysis

## Scope and evidence

This is a development-set exploratory analysis of one 187.354-second excerpt. The seven reference intervals survived the C1 AI-assisted review. None has human attestation. Times below are seconds from the start of the excerpt. No lecture frames, captions, generated prose or reference text are reproduced here.

I compared the private frozen manifest, the Phase B seven-trigger frame and WAV review, C1 decisions, the saved C2 match indices and the actual A2 classifier and generation logs. The production log contains 19 candidate decisions followed by seven description drafts. The C2 rules-only comparator rebuilt candidates from formatted caption cues. Its timestamps differ from the production word-timed ASR triggers, so the production logs are used for causal attribution below.

The evaluator greedily pairs one prediction to one interval within the frozen 2.0-second tolerance. The three matches fall outside the beginning of their reference intervals by 0.34, 0.41 and 0.63 seconds respectively. Frozen counts are 3 TP, 4 FP and 4 FN, with precision, recall and F1 all 0.4286. The labels below mean temporal matches and misses.

## All seven generated descriptions

| ID and trigger | Temporal result | What happened at the trigger and in the pipeline |
|---|---|---|
| D1 · 0.66 | TP, R1 | The classifier accepted an introductory demonstrative. Phase B found the introductory frame lacked the array that the draft appeared to read. The raw Qwen draft copied fragmented index-like OCR. Lexical grounding accepted the tokens and the budget cut the draft. The description misses the initial layout. |
| D2 · 36.00 | FP | A lexical looking cue passed Stage B at 0.90 confidence, although its rationale acknowledged the absence of a specific visual referent. The description repeats the spoken comparison and implies a table update while the table is empty. No reference interval covers this time. This was the only exported uncertain description. |
| D3 · 62.59 | TP, R3 | The production cue belongs to the transition before the visible reordering. The model treated OCR indices as stored values. Its draft contained a completed but unsupported calculation. Hard word truncation turned that calculation into a fragment. Temporal credit conceals both errors. |
| D4 · 80.19 | FP | Stage B accepted a broad demonstrative during a spoken explanation of the bounds. The description repeats the bounds. Comparing raw Qwen output with the manifest locates the unfinished final clause at the budget limiter. There is no retained reference at this point. |
| D5 · 83.33 | FP | Stage B separately accepted the next utterance. Its rationale says a bound was omitted from speech, although that bound appears in the target utterance. The 3.14-second separation clears the configured lexical cooldown. The two descriptions repeat the same bound, and the next table value was still blank. The draft itself already contained the premature claim. |
| D6 · 114.72 | FP | Stage B accepted a narrated update while acknowledging that the new state was absent from the supplied slide text. The description follows the narration ahead of the visual change. It triggers 3.28 seconds before R4, outside tolerance. The old bound was still on screen in Phase B. |
| D7 · 180.37 | TP, R7 | Phase B confirms the success highlight. Much of the spoken description is arithmetic already in the narration. It does not bind the highlighted cell to its index clearly. The budget also cut the final sentence of the draft. |

## All seven reference visual moments

| Ref. interval | Production evidence | Outcome |
|---|---|---|
| R1 · 1–5 | D1 at 0.66 | Matched. The educational detail is the distinction between data cells and the tracking table. The noisy title/index reading conveys little of that distinction. |
| R2 · 22–25 | Stage A proposed 23.58. Stage B returned false with confidence 0.95. | FN. The classifier interpreted the spoken explanation as self-contained. It missed the displayed mapping between index and value. |
| R3 · 63–67 | D3 at 62.59 | Matched. The transition changes the ordering while positions stay indexed. The description instead anticipates the next calculation. |
| R4 · 118–123 | D6 at 114.72. The next production candidate was at 137.26. | FN. There was no candidate inside the expanded 116–125 window. The displayed range changes after the speech-based cue. This one early trigger accounts for both D6's FP and R4's FN. |
| R5 · 143–147 | Stage B rejected 144.14 and 147.70 at confidence 0.95 each. Both are within the expanded interval. | FN. The classifier treated the speech as a generic algorithm explanation. The highlighted comparison value is visual information that slide-level OCR and speech cannot reliably associate. |
| R6 · 158–163 | Stage B rejected 158.98 at confidence 1.00. | FN. The narrated range reduction was classified as self-contained. The exact group of surviving cells is a separate visual fact. |
| R7 · 181–185 | D7 at 180.37 | Matched. The success state agrees with the frame review, but the spoken output gives weak access to the spatial relationship. |

## What the evidence establishes

All seven accepted decisions were classified as referent type “other”. The frozen run had VLM disabled. The classifier received a transcript window including future speech and flattened OCR from just two representative slide frames. The slide pipeline stamps a slide with its start time and can select its representative image later in the interval. Neither transcript context nor the occurrence of a number somewhere in OCR establishes what a changing table displayed at a speech cue. The lexical verifier pooled OCR, narration and any VLM facts. Six outputs received a high-confidence label, including descriptions the frame review found premature or incomplete. The logs establish which decisions rejected each candidate. They cannot establish how Qwen would have voted with a different image.

All seven placements were pauses at the accepted candidate timestamps. The longest detected silence was 1.24 seconds, leaving 0.94 seconds after padding. The shortest rendered WAV was 4.684 seconds. Phase B's independent waveform check also found no adequate quiet interval. Moving the placement or widening the matching tolerance to rescue D6 would misattribute a detection error to scheduling.

C3.1 found worse WER with OCR hotwords and unchanged term recall. C3.2 found 3/6 with transcript alone and 2/6 in each augmented condition. These are separate exploratory observations. Neither identifies the cause of an individual detection error or measures listener comprehension.

## Reproduction boundary

Private evidence resides under runs/colab-live/cs50-binary-search/ in cs50-private-results.zip (llm_logs), cs50-binary-search-excerpt_pack.zip, phase-b-description-review.md, c1/gold.AI-ASSISTED.json, c1/ai-assisted-review-decisions.json, c1/exploratory-final/results.json, c31/results.json and c32/results.json. The frozen pack SHA-256 is c0f38d0d89c39d1b040df7848bf281287c2ea7e0b1a0ed22a87167b8dba5ce87.
