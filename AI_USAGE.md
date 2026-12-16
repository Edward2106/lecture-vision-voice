# AI Usage Disclosure

LectureSight was built for **Ryze Hacks 2026** (*Accessible Education* track), which encourages transparent disclosure of how AI tools are used both during software development and within the product architecture.

---

## 1. Zero Runtime AI in the Web Application

The LectureSight web player (`web/`) **contains no runtime AI**:

- It makes **no requests** to OpenAI, Google Gemini, Anthropic, Lovable AI Gateway, or any other remote inference API.
- It ships **no API keys, secrets, prompts, or model weights** to the browser or SSR server.
- Its fallback text-to-speech path uses the browser's built-in Web Speech API (`window.speechSynthesis`) filtered strictly to **on-device voices** (`voice.localService === true` in [web/src/lib/scheduler.ts](web/src/lib/scheduler.ts)), degrading to polite `aria-live` text announcements when no local OS voice is available.
- Runtime network traffic verified in Chromium Playwright tests is limited strictly to same-origin static/SSR requests and Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`).

---

## 2. Offline Pipeline AI Usage (Pre-Computed Lecture Packs)

AI models are used **only offline, ahead of time**, inside the Python pack-generation pipeline ([pipeline/](pipeline/), wrapped for Google Colab T4 in [notebooks/build_pack_colab.ipynb](notebooks/build_pack_colab.ipynb)) that turns a lecture recording into static files (`manifest.json`, `captions.vtt`, slide thumbnails, and description audio clips):

- **Configured offline pipeline models ([pipeline/configs/default.yaml](pipeline/configs/default.yaml)):**
  - **ASR:** `faster-whisper` (`small` checkpoint by default, VAD on, word timestamps, `temperature=0.0`).
  - **Slide OCR:** `Tesseract` (`pytesseract`) or `PaddleOCR` behind `pipeline/ocr.py`.
  - **Text LLM (Stage B gap verifier, OCR-grounded description drafter, and offline QA proxy):** `Qwen/Qwen2.5-3B-Instruct` via local Hugging Face `transformers` (4-bit NF4 on Colab T4, `temperature=0.0`), or an optional user-configured OpenAI-compatible API reading its key strictly from an environment variable name (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `LECTURESIGHT_LLM_API_KEY`). *(Note: the `"heuristic"` fallback mode `HeuristicOfflineLLM` is a deterministic string/OCR rule stub—not a language model.)*
  - **Optional Vision-Language Model (VLM, off by default):** `Qwen/Qwen2-VL-2B-Instruct` (`vlm.enabled: false` by default; runs only on `"chart"` and `"diagram"` gaps when enabled).
  - **Offline TTS:** `Piper TTS` (`en_US-lessac-medium` ONNX voice) synthesizing local `.wav` clips.
- Each description entry in `manifest.json` explicitly records its provenance in `source`:
  - `"ocr"` — derived from optical character recognition of slide text/equations
  - `"vlm"` — drafted with a vision-language / multimodal model describing visual charts or diagrams
  - `"human_edit"` — authored or corrected by a human reviewer (or edited locally on the student's device)
- Each description also carries `confidence_label` (`"high"` or `"uncertain"`), verified by [pipeline/verify.py](pipeline/verify.py) against slide OCR, transcript context, and VLM facts. Uncertain items are visibly badged **Uncertain** in the player and spoken with the prefix **"Possibly:"** so blind and low-vision students are warned when an offline description has lower grounding confidence.
- **Demo fixture note:** The checked-in pack at `web/public/packs/demo-mock/` is a handcrafted mock fixture (`"mock": true`) that displays a persistent **`MOCK DATA: not real pipeline output`** banner; its `grounded_score` numbers are illustrative schema fixtures, not measured model performance.

---

## 3. AI Coding Assistants Used During Development

Verified from the repository's Git commit log and verification reports ([docs/phase2-verification-report.md](docs/phase2-verification-report.md), [docs/phase3-verification-report.md](docs/phase3-verification-report.md)):

1. **Lovable (`lovable.dev` / `gpt-engineer-app[bot]`):**
   - Generated the initial TanStack Start + Vite + Tailwind + shadcn/ui scaffold, initial Library/About routes, `demo-mock` manifest and SVG slides, WebVTT parser, description scheduler, description engine, and initial Watch player (`160ce3c`–`1dec978`).
2. **Google Antigravity:**
   - Performed Phase 2 scheduler/engine edge-case repairs, WCAG 2.2 AA accessibility fixes (320 px reflow, target sizes, dialog focus restoration, label-in-name), Vitest + Playwright + `axe-core` verification suites (`608f75c`–`e8e1241`), Phase 3 versioned settings store, English/Vietnamese localization, accessible Settings dialog (`2f01d36`–`f97740a`), repository reorganization/cleanup (`repo-cleanup`), and the modular Python offline pipeline, evaluation suite, Colab notebook, and `pytest`/Vitest cross-checks (`pipeline`).
3. **OpenAI Codex:**
   - Completed Phase 3 low-bandwidth audio-only playback lifecycle, `/evidence` schema validation and accessible comparison tables, production PWA service worker and Cache Storage pack offline support, and the Phase 3 production accessibility/offline test matrix (`89a12d2`–`ac66493`).
4. **Other AI tools (e.g., ChatGPT, Claude, or ideation assistants outside Git metadata):**
   - *To be confirmed by the project owner (`[YOUR FULL NAME]`).*

---

## 4. Human Oversight & Verification

- Every feature phase underwent automated unit testing (`84` Vitest tests + `24` Python `pytest` tests), strict TypeScript checking, production Nitro builds, and real-browser Chromium Playwright + `@axe-core/playwright` verification (`12` E2E tests across dev and offline production configurations).
- Final review of all code, translations, licensing choices, and real lecture packs remains the responsibility of the project owner (`[YOUR FULL NAME]`). Automated checks do not substitute for manual testing with screen readers (NVDA, JAWS, VoiceOver, TalkBack) or evaluation with blind and low-vision learners.

## Release preparation, 16 December 2026

Final review uses AI-assisted, explicitly unverified reference candidates. Independent comparison remains pending. Public claims must retain the provenance and limitations in docs/DEVPOST_SUBMISSION.md.


Final release audit — the public Evidence page now includes only aggregate experimental results with visible exploratory and AI-assisted reference labels. Complete real lecture packs remain private pending the asset and voice decisions in docs/FINAL_LICENSE_AUDIT.md. The public demo keeps its visible mock label.
