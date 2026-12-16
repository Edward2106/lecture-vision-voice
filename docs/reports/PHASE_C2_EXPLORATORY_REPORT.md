# Phase C exploratory evaluation

**Exploratory evaluation completed for temporal detection and baseline captions.** The run uses one private 187.354-second excerpt. Formal human-gold Steps 11 and 12 remain pending. No human-gold loader, production pack, model prompt or evaluation threshold was changed.

## References and evidence

The recovered Brave C1 record contains 10 explicit human decisions, superseding the earlier reported total of eight. Transcript cues 1–3 and 5–10 were approved; cue 4 was rejected. Cue 2 was approved with its original publisher wording. These decisions take precedence over the prior AI recommendations. The remaining 86 decisions are AI-assisted. Across all 96 items, 86 were accepted, one corrected, two rejected and seven retained as uncertain. The Q4 wording and modality were corrected. Visual moment 4 was excluded as redundant with narration. Uncertain publisher cues 12, 15, 21, 30, 46, 54 and 61 retain provisional wording. The six QA items and seven retained visual moments have no human attestation.

The private decisions file records original content, AI proposals, source evidence, effective content, confidence and reviewer type. Its companion gold uses the existing schema with template=true. The mixed transcript incorporates the human rejection of cue 4. Caption scoring independently uses **all 70 publisher cues 44–113**, including cue 4, without AI corrections. Joining caption lines and removing speaker chevrons are the only preparation steps before evaluator normalization.

## Temporal detection

One-to-one greedy matching uses the frozen 2.0-second tolerance on each side of a reference interval. Candidate pairs sort by distance to the interval, then gold index and prediction index. Precision is TP/(TP+FP), recall is TP/(TP+FN), and F1 is their harmonic mean.

| Condition | Predictions | Gold intervals | TP | FP | FN | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Frozen production descriptions | 7 | 7 | 3 | 4 | 4 | 0.4286 | 0.4286 | 0.4286 |
| Stage A rules only | 19 | 7 | 6 | 13 | 1 | 0.3158 | 0.8571 | 0.4615 |
| Describe each slide change | 2 | 7 | 2 | 0 | 5 | 1.0000 | 0.2857 | 0.4444 |

Both baselines yielded higher F1 on this excerpt. Slide-change precision is based on two timestamps. A temporal match does not establish that the corresponding description is factually correct, useful or understandable. The JSON includes the matched indices, predictions and Wilson intervals for precision and recall.

## Caption accuracy

Frozen unbiased Faster-Whisper English small yielded 670 hypothesis words against 669 publisher-reference words. There were 659 hits, 4 substitutions, 6 deletions and 7 insertions. WER was 17/669 = **2.54%**. The evaluator lowercases and tokenizes Latin-range letters and digits, retains internal hyphens and underscores, and does not convert numerical spellings. WER uses word-level Levenshtein edits divided by reference word count.

The 12 source-selected technical terms were AI-reviewed. All 12 occurred in the hypothesis, with **12/12 unique recall** and **44/44 occurrence-weighted recall**. Matching is literal, case-insensitive, boundary-aware, and capped at the reference frequency for each term. The scores depend on the term list and publisher wording.

**NOT_EVALUATED:** OCR-biased WER and both biased term recalls. The frozen bundle contains one ASR cache, from the unbiased condition. There is no paired biased transcript. **NOT_EVALUATED:** the three-condition QA proxy. The frozen bundle has no answers for these questions from the configured local Qwen2.5-3B-Instruct model. The Windows project environment lacks faster-whisper, PyTorch, Transformers and the required cached weights. The prior Colab kernel controller was removed according to the Jupyter extension logs, and no working T4 session was established for this evaluation. An OCR-bias effect or QA proxy score cannot be inferred from these results. Even a completed QA proxy measures model access to information rather than student comprehension.

## Artifacts and scope

All artifacts are under the private Git-ignored directory `runs/colab-live/cs50-binary-search/c1/`. The two reference exports are `ai-assisted-review-decisions.json` and `gold.AI-ASSISTED.json`. The source snapshot is `human-progress-latest.private.json`. The scoring script is `exploratory_final.py`; outputs are `exploratory-final/results.json` and `exploratory-final/results.csv`. Checks included schema validation, unique IDs, field-by-field reconstruction from decisions, frozen pack SHA-256, publisher SRT SHA-256, VTT byte equality to the frozen ZIP, and readback of the result files. The numerical work used local Windows CPU. No new inference, paid transaction or publication occurred.

Phase D can proceed with private documentation and reporting of these explicitly exploratory findings. A fully human-verified evaluation, a paired OCR-bias claim, learner outcomes and public release are outside the evidence established here.
