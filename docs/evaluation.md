# Evaluation methodology and results

## Evidence status

All reported research scores below are exploratory. Visual-reference anchors and question/answer references are AI-assisted and UNVERIFIED; the normal human-gold evaluation safeguards remain in place. The partial human transcript review recorded in the CS50 report is not attestation of the entire dataset. Publisher captions are a separate reference source, not human verification by the project owner.

Original numerical artifacts and configurations remain in ignored private `runs/` directories. Public reports contain permitted aggregates and methodology, not lecture packs or transcripts. This documentation cleanup has not rerun models, changed references or rescored results.

## Temporal description matching

The existing one-to-one greedy matcher uses the frozen 2-second tolerance around a reference interval. It reports TP, FP and FN; precision is TP/(TP+FP), recall is TP/(TP+FN), and F1 is their harmonic mean. Matching describes temporal agreement, not factual grounding or usefulness. CS50 has 7 predictions and 7 retained provisional visual moments; the independent Jaccard and graph references have 6 and 8 anchors respectively.

| Excerpt / pipeline | TP | FP | FN | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CS50 frozen development pack | 3 | 4 | 4 | 0.4286 | 0.4286 | 0.4286 |
| Jaccard original | 1 | 6 | 5 | 0.1429 | 0.1667 | 0.1539 |
| Jaccard revised | 1 | 11 | 5 | 0.0833 | 0.1667 | 0.1111 |
| Graph original | 5 | 13 | 3 | 0.2778 | 0.6250 | 0.3846 |
| Graph revised | 6 | 14 | 2 | 0.3000 | 0.7500 | 0.4286 |

The values retain the original report's rounding. CS50 rules-only and slide-change F1 were 0.4615 and 0.4444. Jaccard rules-from-formatted-captions and slide-change F1 were 0.1818 and 0.2083; graph comparators were 0.3334 and 0.3404. The reconstructed rules comparator can differ from word-timed production candidates. Do not pool the related lectures into a general performance claim.

Sources: [CS50 temporal/caption scoring](reports/PHASE_C2_EXPLORATORY_REPORT.md), [D4 comparisons](reports/PHASE_D4_EVALUATION_REPORT.md), [error analysis](reports/PHASE_D4_ERROR_ANALYSIS.md), [D3 configurations and operational counts](reports/PHASE_D3_EXPERIMENT_REPORT.md).

## Caption evaluation

CS50 used all 70 official publisher cues aligned to the 187.354-second excerpt. The original baseline had 669 reference words, 4 substitutions, 6 deletions and 7 insertions: 17/669 = 2.54% WER. Lowercasing and Latin-letter/digit tokenization retain internal hyphens and underscores without converting number spellings. OCR-biased ASR increased WER to 4.33% under the paired configuration. Distinct domain-term recall remained 12/12 and occurrence-weighted recall 44/44. These results do not establish a general benefit from terminology biasing.

The initial [Phase C report](reports/PHASE_C2_EXPLORATORY_REPORT.md) predates the completed OCR/QA experiments; its NOT_EVALUATED entries describe that checkpoint. Later completed results are summarized in the [C3 error analysis](reports/PHASE_C3_ERROR_ANALYSIS.md) and [submission evidence draft](reports/DEVPOST_SUBMISSION.md). Independent-excerpt WER and human-reference term recall remain NOT_EVALUATED. No missing metric is inferred from another run.

## Exploratory model-based QA proxy

Each excerpt has six existing AI-assisted questions. Qwen answers under transcript-only, transcript plus pipeline descriptions, and transcript plus slide-change-control descriptions, with the same model/inference settings across conditions. Correctness uses exact option-index matching; invalid options count as incorrect. Model prior knowledge can influence answers.

| Excerpt / version | Transcript only | + Pipeline descriptions | + Slide-change control |
| --- | ---: | ---: | ---: |
| CS50 frozen | 3/6 | 2/6 | 2/6 |
| Jaccard original | 4/6 | 5/6 | 5/6 |
| Jaccard revised | 4/6 | 5/6 | 5/6 |
| Graph original | 3/6 | 4/6 | 5/6 |
| Graph revised | 3/6 | 4/6 | 5/6 |

These are model responses, not actual student comprehension. Both independent pipeline versions gave identical proxy scores. The D4 report records 72 saved Qwen responses across the four runs and three conditions. No human learning outcome has been measured.

## Reproduction and limitations

Use [the annotation guide](../eval/annotate_guide.md), [pipeline evaluation commands](pipeline.md) and [schemas](schema.md) for future verified references. Do not mark AI-generated candidates as human gold or bypass validation to publish results. Keep exploratory and human-verified outputs separate, retain frozen packs/configurations and report negative findings.

The CS50 excerpt was used to diagnose development errors. Its improvements are development-set work, not held-out validation. Two additional excerpts share a speaker and course. Sample sizes are small; semantic accuracy, assistive-technology usability and student learning remain unmeasured. See the [report archive](reports/README.md) for original checkpoints and their limitations.
