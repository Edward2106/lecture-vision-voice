#!/usr/bin/env node
/**
 * Generates synthetic TEST FIXTURE assets for local end-to-end playback verification.
 *
 * Safety rules enforced by this script:
 * 1. Output is written ONLY to `test-fixtures/synthetic-pack/` (outside `public/packs/`),
 *    so it is NEVER included in production builds (`.output/public/`) and NEVER listed in
 *    `public/packs/index.json`.
 * 2. Every generated text/manifest asset is explicitly labelled:
 *    `TEST FIXTURE — synthetic test data, NOT real pipeline output`.
 * 3. Generates valid PCM WAV sine-tone description audio, WebVTT captions, slide SVG, and
 *    manifest.json using pure Node.js (zero network calls).
 * 4. If `ffmpeg` is available on PATH, generates a tiny synthetic 6-second test-pattern MP4
 *    video (`video.mp4`). If `ffmpeg` is unavailable, logs that clearly and records the exact
 *    `ffmpeg` command while Playwright E2E tests synthesize an in-browser `<canvas>` WebM stream.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const OUT_DIR = path.resolve(process.cwd(), "test-fixtures", "synthetic-pack");
const AUDIO_DIR = path.join(OUT_DIR, "audio");
const SLIDES_DIR = path.join(OUT_DIR, "slides");

/** Creates a mono 16-bit PCM WAV buffer containing a gentle sine tone. */
export function createSineWavBuffer(durationSec = 0.6, freqHz = 440, sampleRate = 16000) {
  const numSamples = Math.max(1, Math.floor(durationSec * sampleRate));
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // ByteRate
  buf.writeUInt16LE(2, 32); // BlockAlign
  buf.writeUInt16LE(16, 34); // BitsPerSample
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  const amplitude = 0.25 * 32767;
  for (let i = 0; i < numSamples; i++) {
    // Apply a short fade-in/out envelope to avoid clicks.
    const env = Math.min(1, i / 400, (numSamples - 1 - i) / 400);
    const sample = Math.round(amplitude * env * Math.sin((2 * Math.PI * freqHz * i) / sampleRate));
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function generateFixtures() {
  mkdirSync(AUDIO_DIR, { recursive: true });
  mkdirSync(SLIDES_DIR, { recursive: true });

  writeFileSync(path.join(OUT_DIR, "lecture-audio.wav"), createSineWavBuffer(5.0, 220));
  writeFileSync(path.join(AUDIO_DIR, "d1.wav"), createSineWavBuffer(0.6, 440));
  writeFileSync(path.join(AUDIO_DIR, "d2.wav"), createSineWavBuffer(0.6, 554.37));

  const vtt = [
    "WEBVTT - TEST FIXTURE (synthetic captions, not real pipeline output)",
    "",
    "00:00.000 --> 00:02.500",
    "[TEST FIXTURE] Welcome to the synthetic verification clip.",
    "",
    "00:02.500 --> 00:06.000",
    "[TEST FIXTURE] Check equation 0 < x and x > 1 on slide 1.",
    "",
  ].join("\n");
  writeFileSync(path.join(OUT_DIR, "captions.vtt"), vtt, "utf8");

  const slideSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" role="img" aria-label="TEST FIXTURE slide">' +
    '<rect width="320" height="180" fill="#f7f5ef"/>' +
    '<rect x="8" y="8" width="304" height="164" fill="none" stroke="#1f2a44" stroke-width="2"/>' +
    '<text x="160" y="75" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#1f2a44">TEST FIXTURE SLIDE</text>' +
    '<text x="160" y="110" font-family="sans-serif" font-size="12" text-anchor="middle" fill="#4a556e">Synthetic verification asset only</text>' +
    "</svg>";
  writeFileSync(path.join(SLIDES_DIR, "s1.svg"), slideSvg, "utf8");

  let videoFile = "video.webm";
  let videoGenerated = false;
  if (hasFfmpeg()) {
    videoFile = "video.mp4";
    const mp4Path = path.join(OUT_DIR, videoFile);
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=duration=6:size=320x180:rate=15",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=220:duration=6",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        mp4Path,
      ],
      { stdio: "ignore" },
    );
    videoGenerated = true;
  }

  const manifest = {
    lecture: {
      id: "synthetic-fixture",
      title: "TEST FIXTURE: Synthetic Verification Clip (not real pipeline output)",
      lang: "en",
      duration_s: 6,
      license: "TEST FIXTURE ONLY — excluded from public/packs/index.json",
      mock: true,
    },
    files: {
      video: videoFile,
      audio: "lecture-audio.wav",
      captions: "captions.vtt",
    },
    sizes: {
      video_bytes: 52_428_800,
      audio_bytes: 4_194_304,
    },
    descriptions: [
      {
        id: "tf-1",
        t: 0.8,
        text: "TEST FIXTURE: Title card shown in a speech gap.",
        audio: "audio/d1.wav",
        duration_s: 0.6,
        placement: "gap",
        priority: 1,
        source: "ocr",
        grounded_score: 0.5,
        confidence_label: "high",
      },
      {
        id: "tf-2",
        t: 2.2,
        text: "TEST FIXTURE: Synthetic diagram requiring pause.",
        audio: "audio/d2.wav",
        duration_s: 0.6,
        placement: "pause",
        priority: 1,
        source: "vlm",
        grounded_score: 0.5,
        confidence_label: "uncertain",
      },
      {
        id: "tf-3",
        t: 3.8,
        text: "TEST FIXTURE: Secondary detail without recorded audio.",
        audio: null,
        duration_s: 1.0,
        placement: "gap",
        priority: 2,
        source: "ocr",
        grounded_score: 0.5,
        confidence_label: "high",
      },
    ],
    slides: [
      {
        t: 1,
        thumb: "slides/s1.svg",
        ocr_text: "TEST FIXTURE SLIDE — Synthetic verification asset only",
      },
    ],
  };

  writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

  return { outDir: OUT_DIR, videoGenerated, videoFile };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  const res = generateFixtures();
  console.log(`[TEST FIXTURE] Wrote synthetic fixtures to ${res.outDir}`);
  if (res.videoGenerated) {
    console.log(`[TEST FIXTURE] Generated synthetic video (${res.videoFile}) with ffmpeg.`);
  } else {
    console.log(
      "[TEST FIXTURE] ffmpeg is not installed on PATH; generated WAV audio, WebVTT captions, SVG slide, and manifest.json.\n" +
        "To generate video.mp4 manually when ffmpeg is installed, run:\n" +
        '  ffmpeg -y -f lavfi -i testsrc=duration=6:size=320x180:rate=15 -f lavfi -i sine=frequency=220:duration=6 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest test-fixtures/synthetic-pack/video.mp4',
    );
  }
}
