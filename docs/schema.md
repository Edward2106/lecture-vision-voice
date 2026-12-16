# Pack & Evaluation Data Schemas

Built-in packs live under `web/public/packs/`; imported packs live in browser IndexedDB. Public exploratory aggregates are separately bundled in `web/src/lib/exploratory-results.json`. Pack and optional human-evaluation files are parsed client-side by [web/src/lib/packs.ts](../web/src/lib/packs.ts) and [web/src/lib/evidence.ts](../web/src/lib/evidence.ts).

---

## 1. Directory Layout (`web/public/packs/`)

```text
web/public/packs/
├── index.json                  # Built-in IDs; incomplete fixture is filtered from Library
├── evidence.json               # Optional offline evaluation summary (schema_version: 1)
└── <pack-id>/                  # ASCII letters, digits, underscores, or hyphens ([A-Za-z0-9_-]+)
    ├── manifest.json           # Lecture metadata, file map, descriptions, slides
    ├── captions.vtt            # WebVTT lecture captions
    ├── video.mp4               # Main lecture video
    ├── lecture-audio.wav       # Optional audio-only lecture track for low-bandwidth & offline use
    ├── slides/                 # Slide thumbnails referenced by slides[].thumb
    └── audio/                  # Pre-rendered description clips referenced by descriptions[].audio
```

---

## 2. Pack Registry (`index.json`)

```json
{
  "packs": [
    { "id": "demo-mock" }
  ]
}
```

Each `id` must match `/^[A-Za-z0-9_-]+$/` and match `lecture.id` inside `<id>/manifest.json`.

---

## 3. Lecture Pack Manifest (`<id>/manifest.json`)

TypeScript definition (from [web/src/types/pack.ts](../web/src/types/pack.ts)):

```ts
export interface PackManifest {
  lecture: {
    id: string;                 // Must match pack folder name
    title: string;
    lang: string;               // BCP 47 tag, e.g. "en" or "vi"
    duration_s: number;         // Non-negative finite duration in seconds
    license: string;            // Displayed on Library card and Watch page
    mock: boolean;              // When true, renders persistent "MOCK DATA: not real pipeline output" banner
  };
  files: {
    video: string;              // Pack-relative path, e.g. "video.mp4"
    captions: string;           // Pack-relative path, e.g. "captions.vtt"
    audio?: string | null;      // Optional pack-relative audio-only lecture file
  };
  sizes?: {
    video_bytes?: number;               // Strictly positive finite number (> 0); omit if 0
    audio_bytes?: number;               // Strictly positive finite number (> 0); omit if 0
    captions_bytes?: number;            // Strictly positive finite number (> 0); omit if 0
    descriptions_audio_bytes?: number;  // Strictly positive finite number (> 0); omit if 0
  };
  descriptions: Array<{
    id: string;
    t: number;                          // Trigger timestamp in seconds (>= 0)
    text: string;                       // Spoken/displayed description text
    audio: string | null;               // Pack-relative audio clip path, or null for local TTS / text fallback
    duration_s: number;                 // Positive finite duration in seconds
    placement: "gap" | "pause";         // "gap" ducks lecture audio; "pause" pauses in Pause-and-describe mode
    priority: 1 | 2;                    // 1 = Essential, 2 = Extra detail
    source: "ocr" | "vlm" | "human_edit";
    grounded_score: number;             // Finite number in [0, 1]; never shown as measured accuracy
    confidence_label: "high" | "uncertain"; // "uncertain" adds visible badge + spoken "Possibly:" prefix
  }>;
  slides: Array<{
    t: number;                          // Slide appearance timestamp in seconds (>= 0)
    thumb: string;                      // Pack-relative image path (or "" if unavailable)
    ocr_text: string;                   // Slide text extracted via OCR
  }>;
  transcript_segments?: Array<{         // Optional per-cue slide link & highlighted slide-OCR terms
    start: number;                      // Cue start timestamp in seconds (>= 0)
    end: number;                        // Cue end timestamp in seconds (>= start)
    slide_index: number | null;         // 0-based index into slides[], or null before slide 1 appears
    highlighted_terms: string[];        // Slide-OCR domain terms appearing in this cue
  }>;
}
```

### Validation Rules
- All asset paths (`files.video`, `files.captions`, `files.audio`, `descriptions[].audio`, `slides[].thumb`) must be strictly relative to `/packs/<id>/`. Absolute URLs, `//` URLs, `..` segments, backslashes, `?` query strings, `#` fragments, and percent-encoded paths are rejected (`safeAssetPath` in `web/src/lib/packs.ts`, mirrored verbatim by `is_safe_asset_path` in [pipeline/schemas.py](../pipeline/schemas.py)).
- **`sizes.*` values must be strictly greater than `0` (`val > 0`):** `parseOptionalSizes` in `web/src/lib/packs.ts` logs a warning and ignores any `sizes.*` property that is `<= 0` (for example, `descriptions_audio_bytes: 0` when a pack has zero recorded description clips). [pipeline/export_pack.py](../pipeline/export_pack.py) and `PACK_MANIFEST_JSON_SCHEMA` (`exclusiveMinimum: 0`) therefore omit `0`-byte keys automatically and omit `sizes` completely when empty.
- **`transcript_segments` is backward-compatible and optional:** Manifests without `transcript_segments` (such as `demo-mock/manifest.json`) remain valid unchanged; the player falls back to `activeSlideIndex(slides, cue.start)` for slide thumbnails and renders plain unhighlighted transcript cues. If `slides` were unsorted in a hand-authored manifest, `parseManifest` remaps `slide_index` to the chronologically sorted `slides` index and resets out-of-range `slide_index` values to `null` with a warning rather than failing the pack.
- Invalid optional fields (`files.audio`, individual `sizes.*` properties, non-array `transcript_segments`) are ignored individually with a console warning rather than failing the pack.
- Malformed entries in `descriptions`, `slides`, or `transcript_segments` are skipped individually and reported via an accessible notice showing the skipped count.

---

## 4. Offline Evaluation Report (`evidence.json`)

Optional static file read by `/evidence` ([web/src/lib/evidence.ts](../web/src/lib/evidence.ts)):

```ts
export interface EvidenceReportV1 {
  schema_version: 1;
  generated_at?: string;
  n_clips: number;              // Safe integer >= 0
  n_gold_items: number;         // Safe integer >= 0
  detection: {
    pipeline: { precision: number; recall: number; f1: number };
    baseline: { name?: string; precision: number; recall: number; f1: number };
  };
  grounding_rate: number;       // Finite number in [0, 1]
  gap_fit_rate: number;         // Finite number in [0, 1]
  qa_proxy: {
    with_descriptions: number;    // Finite number in [0, 1]
    without_descriptions: number; // Finite number in [0, 1]
    n_questions?: number;         // Safe integer >= 0
    judge?: string;
  };
  notes?: string;
}
```

- When `/packs/evidence.json` returns `404` or an SPA HTML fallback, `/evidence` displays *"No evaluation data yet"* without fabricating numbers.
- Rates outside `[0, 1]` or non-integer counts are rejected per field so valid sibling metrics remain readable while invalid sections show an accessible unavailable state.

## Release preparation, 16 December 2026

Candidate references under ignored runs/phase-d retain template=true. No human verification is implied by passing structural validation. Existing production-pack schema remains in effect.
