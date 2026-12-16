# Independent exploratory evaluation

Frozen AI-assisted reference anchors remain UNVERIFIED. The existing one-to-one matching uses 2-second tolerance. Each reference window is a one-second provisional review anchor. Temporal agreement does not establish visual correctness.

| Run | Condition | TP | FP | FN | Precision | Recall | F1 |
|---|---|---:|---:|---:|---:|---:|---:|
| jaccard-baseline | pipeline | 1 | 6 | 5 | 0.1429 | 0.1667 | 0.1539 |
| jaccard-baseline | rules_from_formatted_captions | 2 | 14 | 4 | 0.125 | 0.3333 | 0.1818 |
| jaccard-baseline | slide_change | 5 | 37 | 1 | 0.119 | 0.8333 | 0.2083 |
| jaccard-improved | pipeline | 1 | 11 | 5 | 0.0833 | 0.1667 | 0.1111 |
| jaccard-improved | rules_from_formatted_captions | 2 | 14 | 4 | 0.125 | 0.3333 | 0.1818 |
| jaccard-improved | slide_change | 5 | 37 | 1 | 0.119 | 0.8333 | 0.2083 |
| graph-baseline | pipeline | 5 | 13 | 3 | 0.2778 | 0.625 | 0.3846 |
| graph-baseline | rules_from_formatted_captions | 5 | 17 | 3 | 0.2273 | 0.625 | 0.3334 |
| graph-baseline | slide_change | 8 | 31 | 0 | 0.2051 | 1.0 | 0.3404 |
| graph-improved | pipeline | 6 | 14 | 2 | 0.3 | 0.75 | 0.4286 |
| graph-improved | rules_from_formatted_captions | 5 | 17 | 3 | 0.2273 | 0.625 | 0.3334 |
| graph-improved | slide_change | 8 | 31 | 0 | 0.2051 | 1.0 | 0.3404 |

The rule comparator is reconstructed from formatted caption cues and can differ from word-timed production candidates. Slide-change output is a separate comparator. Metrics are reported per lecture and condition. WER and human-reference term recall are NOT_EVALUATED. All 72 Qwen QA responses were saved locally with SHA-256 verified transfer. The same model, generation limits, prompts and frozen questions were used. Invalid option output counts as incorrect.


| Run | Transcript | Pipeline descriptions | Slide-change control |
|---|---:|---:|---:|
| jaccard-baseline | 4/6 | 5/6 | 5/6 |
| jaccard-improved | 4/6 | 5/6 | 5/6 |
| graph-baseline | 3/6 | 4/6 | 5/6 |
| graph-improved | 3/6 | 4/6 | 5/6 |

The model can answer from prior knowledge despite the instruction to use supplied material. Questions and answer keys are AI-assisted. Exact-index QA scores measure the behavior of this model under these contexts. Human comprehension and human-gold accuracy remain unmeasured. No aggregate across the two related lectures is reported. Raw responses, expected answers, decisions and CSV summaries are under experiments/evaluation/.
