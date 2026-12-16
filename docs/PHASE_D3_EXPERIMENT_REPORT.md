# D3 controlled experiments

| Run | Status | Seconds | Slides | Captions | Descriptions | Uncertain | Gap / pause |
|---|---|---:|---:|---:|---:|---:|---|
| jaccard-baseline | VALIDATED | 350.93399995699997 | 42 | 65 | 7 | 1 | 0 / 7 |
| jaccard-improved | VALIDATED | 338.1986996959997 | 42 | 65 | 12 | 4 | 0 / 12 |
| graph-baseline | VALIDATED | 335.33583955099994 | 39 | 58 | 18 | 2 | 0 / 18 |
| graph-improved | VALIDATED | 391.240000795 | 39 | 58 | 20 | 13 | 0 / 20 |

These are operational counts. Baseline and improved source hashes are in experiments/preflight.json. Each VALIDATED run has a remote/local SHA-256 match, ZIP CRC check, local pack validation and private-backup copy. Configurations, stage JSON and timings are included. The process wrapper measured Torch allocator peak, which excludes CTranslate2 memory. Model snapshot directories identify Qwen and Whisper revisions. Source snapshots remain unchanged.

The baseline Jaccard run used Tesla T4, CUDA 12.8, Python 3.12.13, Faster-Whisper 1.1.1 small, CTranslate2 4.9.3, Transformers 4.49.0, bitsandbytes 0.45.3 and Pillow 11.1.0. Greedy generation warnings mention unused model sampling defaults. Both conditions use the same settings with ASR bias disabled.

Both lecture pairs produced identical ASR data. The improved and baseline comparisons retain the same model versions and 13 Jaccard / 20 graph Stage A candidates. Verifier retries are recorded separately from candidate counts. All 57 descriptions across four packs use pause placement. Total description audio is 56.588, 64.108, 123.846 and 115.558 seconds respectively.
