# Phase C1 annotation preparation

**PASS for preparation. Human verification pending.** The private review interface opens directly from `runs/colab-live/cs50-binary-search/c1/review.html`. It references the original local excerpt, displays publisher captions and source frames, and has Vietnamese instructions and English annotation fields. No generated descriptions are presented. Nothing was placed in an active gold directory.

| Candidate material | Coverage |
| --- | --- |
| Reference transcript | 70 publisher cues, original IDs 44–113, covering 0.000–187.341 s of the 187.354 s clip. The last 13 ms and ten flagged cues need particular attention. |
| Technical terms | 12 candidate spellings with a caption quotation, excerpt-relative timestamp and pending spoken-word verification. |
| Visual moments | 8 candidate intervals with representative frames, surrounding narration, educational rationale, verbal overlap and proposed descriptions. Analysis used a full-clip decode and 188 one-second frames. Playback permits subsecond review. |
| Comprehension items | 6 multiple-choice questions with reference answers, timestamps, intended evidence types and supporting evidence. |
| Human decisions | 0. The reviewer may add, edit, approve or reject items. |

The unmodified Harvard SRT and previously aligned excerpt SRT were preserved. The timing and joined text of all 70 cues agreed with the original after subtracting 123.220 s. Publisher provenance does not establish verbatim human accuracy. The candidate transcript uses publisher text, with layout and speaker chevrons removed. It does not use the system transcript. A separate private provenance note records source, hashes, normalizations, coverage and questions for the reviewer.

## Evaluator contract

The repository contract is `pipeline/schemas.py::GOLD_CLIP_JSON_SCHEMA` plus `eval/gold_validator.py`. Top level requires `clip_id` (ASCII letters, digits, underscores, hyphens), a nonempty annotator string, and arrays `visual_moments` and `qa_items`. Optional keys are `template` (boolean), `video_path` and `pack_dir` (strings), `duration_s` (positive number), `lang` (nonempty string), `notes` and `reference_transcript` (strings), and `reference_terms` (list of nonempty strings). Undeclared properties are rejected at top level and on moment and QA objects. Review decisions and frame paths therefore live in a separate file.

- A visual moment requires numeric `t_start`, `t_end` in seconds, both nonnegative and ordered, one `referent_type` from text, equation, chart, diagram, code or other, and a nonempty `note`. The optional `reference_description` is a string. Step 11 skips templates and requires at least one visual moment across loaded clips.
- Each QA item requires a nonempty `question`, 2–6 nonempty option strings, an integer zero-based `answer_index` within the list, `requires` equal to slide_only, speech_only or both, and nonnegative numeric `t`. The guide requests distinct choices. The review UI enforces distinct choices and clip-duration bounds.
- Detection uses one-to-one greedy matching. Distance is zero inside the gold interval and otherwise the distance to the nearest endpoint. Eligible pairs within the configured tolerance (default 2 s) sort by distance, gold index and prediction index. Unmatched predictions and moments are false positives and false negatives. The reference-description wording is not the detection matching key.
- The QA proxy takes time-ordered material under three conditions and asks the configured local LLM for a zero-based option. The parser prefers JSON, then can accept an integer token or leading option letter. Accuracy compares the resulting index to the key; invalid predictions count as incorrect. This measures information availability under the proxy and provides no human learning outcome.
- Step 12 requires a non-template file with a nonempty reference transcript. It lowercases and tokenizes ASCII/Latin-range letters and digits, preserving internal hyphen and underscore groups. Punctuation and apostrophes split tokens. It does not expand digits into spoken numbers or stem terms. WER uses word-level Levenshtein substitutions, deletions and insertions divided by reference word count. Alignment ties prefer substitution, then deletion, then insertion.
- Explicit terms are stripped and deduplicated case-insensitively. An empty or omitted list falls back to extraction from the reference text. Counting uses literal case-insensitive phrases with ASCII alphanumeric/underscore boundary guards. Unique recall counts terms found at least once; occurrence-weighted recall caps each hypothesis count at the reference count. Explicit terms absent from the reference still receive a minimum denominator of one, so reviewers should confirm actual occurrence. OCR terms are reserved for the biased ASR input.

## Handoff

All review content is under the ignored `runs/colab-live/cs50-binary-search/c1/` directory. The schema-compatible candidate is `candidate-gold.UNVERIFIED.json`. The detailed sidecar is `review-data.UNVERIFIED.json`; the full text is `publisher-transcript.UNVERIFIED.txt`. The real file validator accepted the candidate with `template=True`, 8 moments and 6 questions. Both real-gold loaders exclude template records. A disposable Chromium session verified local video and frames, timestamp navigation, edits, draft export/import and the locked final export. Generated test decisions remained isolated from the reviewer's session.

Use `PROVENANCE.md` for reviewer instructions and `C2_EXECUTION.md` for the exact future Step 11 and Step 12 commands. The handoff reuses the frozen A2 captions as the unbiased baseline and prepares a separate biased-ASR comparator. The original pack, matching configuration and model outputs were left intact. No evaluation, gold activation or GPU inference occurred in C1.
