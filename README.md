# Lecture Vision Voice

Build a web app called "LectureSight": an accessible lecture player for blind and low-vision students. It plays a lecture video and adds short audio descriptions of on-screen visuals (slides, equations, charts) that the speaker refers to but does not say aloud, e.g. "as you can see here". Descriptions are produced offline by a separate pipeline; this app only plays them. Do NOT generate or call any AI in the app.

TECH: React + Vite + TypeScript + Tailwind + shadcn/ui (Radix primitives). No backend, no auth, no Supabase, no analytics, no secrets, no API keys. All data static JSON/VTT/audio files under /public/packs/. No external network requests except Google Fonts; same-origin static assets are allowed. Fonts: Atkinson Hyperlegible body and Lexend optional setting. No remote images, telemetry or external embeds.

ROUTES: "/" Library: cards for each lecture found in /public/packs/index.json; "/watch/:id" Player page (built in next prompt; accessible placeholder now); "/evidence" Evaluation results page (built later; accessible placeholder now); "/about" Limitations, AI-use disclosure, credits.

PACK FORMAT (public/packs/<id>/manifest.json):
{
 "lecture": { "id": string, "title": string, "lang": string, "duration_s": number, "license": string, "mock": boolean },
 "files": { "video": "video.mp4", "captions": "captions.vtt" },
 "descriptions": [
   { "id": string, "t": seconds, "text": string, "audio": "audio/d1.mp3" | null,
     "duration_s": number, "placement": "gap" | "pause",
     "priority": 1 | 2, "source": "ocr" | "vlm" | "human_edit",
     "grounded_score": 0..1, "confidence_label": "high" | "uncertain" }
 ],
 "slides": [ { "t": number, "thumb": string, "ocr_text": string } ]
}
Define these as TypeScript types in src/types/pack.ts.

MOCK DATA: Create /public/packs/index.json and /public/packs/demo-mock/manifest.json with 6 realistic descriptions and 3 slides, "mock": true. When a pack has mock=true, show a persistent visible banner exactly "MOCK DATA: not real pipeline output". If video.mp4 or audio files are missing, show a clear error message instead of crashing. User will add real files manually. Use local mock slide assets, no fake video/audio; null audio explicitly means unavailable. Invent NO metrics anywhere in the UI; required mock grounded_score fields are illustrative fixture values only, not evaluation results, and must not be presented as measured performance. Handle missing/malformed pack data gracefully, including SPA fallback HTML responses for missing assets.

DESIGN: Calm, high-contrast, generous spacing, large click targets min 44px. Light and dark themes following prefers-color-scheme, plus manual toggle; optional Lexend font setting. Support forced-colors and prefers-reduced-motion (no non-essential animation). Visible focus ring on every interactive element; never remove outlines. Skip link "Skip to main content" as first focusable element. Semantic landmarks header, nav, main, footer; one h1 per page, logical heading order. Accessibility target WCAG 2.2 AA; every control accessible name, all functionality keyboard-only, no keyboard traps. Do not claim certified compliance. Build Library and About pages now. About sections: "How it works", "Limitations" (AI descriptions can be wrong; this does not replace professional describers), "AI use disclosure", "Credits". Leave Watch and Evidence as accessible placeholders; Watch may show pack metadata, mock banner, and missing media notices, but don't build the player yet. Evidence must not invent results. Use English UI. Do not publish publicly. Run build/type checks if available, report actual results and any limitations.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://lecture-vision-voice.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/67993a3a-47f8-4adc-aea1-b9463c6c1802).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
