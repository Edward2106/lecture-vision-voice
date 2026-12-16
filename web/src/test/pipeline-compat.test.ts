import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { parseEvidence } from "@/lib/evidence";
import { validAsset } from "@/lib/offline";
import { parseManifest } from "@/lib/packs";
import { parseVtt } from "@/lib/vtt";

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

function resolvePipelinePython(): string | null {
  const candidates = [
    path.join(REPO_ROOT, ".venv", "Scripts", "python.exe"),
    path.join(REPO_ROOT, ".venv", "bin", "python"),
    "python3",
    "python",
  ];
  for (const bin of candidates) {
    if (bin.includes(path.sep) && !existsSync(bin)) continue;
    try {
      execFileSync(bin, ["-c", "import yaml, PIL, numpy, jsonschema, pipeline"], {
        cwd: REPO_ROOT,
        stdio: "ignore",
      });
      return bin;
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

describe("Python offline pipeline -> Web parser compatibility (TEST FIXTURE)", () => {
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "lecturesight-pipeline-compat-"));

  afterAll(() => {
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("parses Python-exported pack manifest, VTT, JPEG slide, WAV audio, and evidence.json with zero warnings", async () => {
    const py = resolvePipelinePython();
    expect(py, "Expected Python with pipeline dev dependencies available").not.toBeNull();

    const script = `
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw
from eval.runner import run_evaluation
from pipeline.asr import compute_silences
from pipeline.config import PipelineConfig
from pipeline.orchestrator import build_lecture_pack
from pipeline.schemas import (
    IngestResult, OCRBox, SlideFrame, SlideOCR, TranscriptResult,
    TranscriptSegment, WordTimestamp,
)
from pipeline.tts import SilentWavTTS, write_silent_pcm_wav

tmp = Path(sys.argv[1])
work = tmp / "work"
video = tmp / "fixture_video.mp4"
video.write_bytes(b"\\x00" * 64000)
wav = write_silent_pcm_wav(work / "asr.wav", duration_s=18.0, sample_rate_hz=16000)
fdir = work / "frames"
fdir.mkdir(parents=True, exist_ok=True)
f0 = fdir / "f0.png"
im = Image.new("RGB", (1024, 576), (245, 246, 250))
ImageDraw.Draw(im).rectangle((60, 60, 960, 220), fill=(25, 45, 110))
im.save(f0, format="PNG")

ingested = IngestResult(
    video_path=str(video),
    audio_wav_path=str(wav),
    frames_dir=str(fdir),
    frame_paths=[(0.0, str(f0)), (2.0, str(f0))],
    duration_s=18.0,
    lecture_audio_path=str(wav),
)

class FakeASR:
    def transcribe(self, audio_path, duration_s=None, *, bias_terms=None):
        segs = [
            TranscriptSegment(
                id=0, start=1.0, end=3.5,
                text="TEST FIXTURE: as you can see in 0 < x and x > 1 on this OLS equation.",
                words=[
                    WordTimestamp("TEST", 1.0, 1.3),
                    WordTimestamp("FIXTURE:", 1.3, 1.6),
                    WordTimestamp("as", 1.7, 1.9),
                    WordTimestamp("you", 1.9, 2.1),
                    WordTimestamp("can", 2.1, 2.3),
                    WordTimestamp("see", 2.3, 2.5),
                    WordTimestamp("in", 2.5, 2.6),
                    WordTimestamp("0 < x", 2.6, 2.9),
                    WordTimestamp("and", 2.9, 3.0),
                    WordTimestamp("x > 1", 3.0, 3.2),
                    WordTimestamp("on", 3.2, 3.28),
                    WordTimestamp("this", 3.28, 3.35),
                    WordTimestamp("OLS", 3.35, 3.42),
                    WordTimestamp("equation.", 3.42, 3.5),
                ],
            )
        ]
        return TranscriptResult("en", 18.0, segs, compute_silences(segs, 18.0, 0.6), "fake")

class FakeOCR:
    engine_name = "fake"
    def extract_slide_ocr(self, slide: SlideFrame) -> SlideOCR:
        return SlideOCR(slide.index, slide.t, "OLS Domain: 0 < x and y = β0 + β1 x", [OCRBox("y = β0 + β1 x", (0,0,10,10), 0.99)], 0.99, "fake")

class FakeLLM:
    provider_id = "fake"
    model_name = "fake"
    def generate_text(self, sys_p, usr_p):
        if '"needs_visual"' in sys_p:
            return '{"needs_visual": true, "referent_type": "equation", "confidence": 0.93, "reason": "TEST FIXTURE"}'
        return "Equation: y equals beta zero plus beta one times x."

cfg = PipelineConfig(cache_dir=str(tmp / "cache"), runs_dir=str(tmp / "runs"))
packs_root = tmp / "packs"
pack_dir = packs_root / "fixture-pack"
build_lecture_pack(
    video, pack_dir, cfg,
    pack_id="fixture-pack",
    title="TEST FIXTURE Cross-Check Pack",
    license_str="CC BY 4.0 (TEST FIXTURE)",
    copy_video=False,
    mock=True,
    pre_ingested=ingested,
    asr_provider=FakeASR(),
    ocr_provider=FakeOCR(),
    llm_provider=FakeLLM(),
    tts_provider=SilentWavTTS(fixed_durations={"gap_0001": 2.0}),
)

# Run actual eval.runner.run_evaluation on a toy TEST FIXTURE gold set in tmp (never in public/ or eval/results/)
gold_dir = tmp / "gold"
gold_dir.mkdir(parents=True, exist_ok=True)
gold = {
    "template": False,
    "clip_id": "fixture-pack",
    "annotator": "TEST FIXTURE",
    "visual_moments": [
        {"t_start": 1.5, "t_end": 3.8, "referent_type": "equation", "note": "TEST FIXTURE formula"}
    ],
    "qa_items": [
        {
            "question": "Which coefficient multiplies x?",
            "options": ["beta zero", "beta one"],
            "answer_index": 1,
            "requires": "slide_only",
            "t": 2.5,
        }
    ],
}
(gold_dir / "fixture-pack.json").write_text(json.dumps(gold), encoding="utf-8")

class FakeQALLM:
    provider_id = "fake_qa"
    model_name = "fake-qa"
    def generate_text(self, sys_p, usr_p):
        return '{"answer_index": 1}' if "beta one" in usr_p.split("=== MULTIPLE-CHOICE")[0] else '{"answer_index": 0}'

eval_res = run_evaluation(
    cfg,
    gold_dir=gold_dir,
    packs_dir=packs_root,
    results_root=tmp / "eval_results",
    run_id="compat_run",
    publish=False,
    qa_llm_provider=FakeQALLM(),
)
(tmp / "evidence.json").write_text(eval_res.evidence_path.read_text(encoding="utf-8"), encoding="utf-8")
`;

    execFileSync(py!, ["-c", script, tmpRoot], { cwd: REPO_ROOT, stdio: "pipe" });

    const packDir = path.join(tmpRoot, "packs", "fixture-pack");
    const manifestText = readFileSync(path.join(packDir, "manifest.json"), "utf8");
    const parsed = parseManifest(JSON.parse(manifestText));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.data.skipped).toBe(0);
    const manifest = parsed.data.manifest;
    expect(manifest.lecture.id).toBe("fixture-pack");
    expect(manifest.lecture.mock).toBe(true);
    expect(manifest.files.audio).toBe("lecture-audio.wav");
    expect(manifest.sizes?.video_bytes).toBe(64000);
    expect((manifest.sizes?.audio_bytes ?? 0) > 0).toBe(true);
    expect(manifest.descriptions).toHaveLength(1);
    expect(manifest.descriptions[0]?.placement).toBe("gap");
    expect(manifest.slides).toHaveLength(1);
    expect(manifest.transcript_segments).toBeDefined();
    expect(manifest.transcript_segments).toHaveLength(1);
    expect(manifest.transcript_segments?.[0]?.slide_index).toBe(0);
    expect(manifest.transcript_segments?.[0]?.highlighted_terms).toContain("OLS");

    // WebVTT parser check (preserving 0 < x and x > 1)
    const vttText = readFileSync(path.join(packDir, "captions.vtt"), "utf8");
    const vttResult = parseVtt(vttText);
    expect(vttResult.ok).toBe(true);
    if (vttResult.ok) {
      expect(vttResult.cues[0]?.text).toContain("0 < x and x > 1");
    }

    // Offline service-worker binary magic-byte validator check
    const manifestResp = new Response(manifestText, {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    expect(await validAsset(manifestResp, "manifest", manifest)).toBe(true);

    const vttResp = new Response(vttText, {
      status: 200,
      headers: { "content-type": "text/vtt" },
    });
    expect(await validAsset(vttResp, "captions", manifest)).toBe(true);

    const slideBytes = readFileSync(path.join(packDir, manifest.slides[0]!.thumb));
    const slideResp = new Response(slideBytes, {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });
    expect(await validAsset(slideResp, "image", manifest)).toBe(true);

    const descAudioBytes = readFileSync(path.join(packDir, manifest.descriptions[0]!.audio!));
    const audioResp = new Response(descAudioBytes, {
      status: 200,
      headers: { "content-type": "audio/wav" },
    });
    expect(await validAsset(audioResp, "audio", manifest)).toBe(true);

    // Evidence validator check (produced by eval.runner.run_evaluation)
    const evidenceRaw = JSON.parse(readFileSync(path.join(tmpRoot, "evidence.json"), "utf8"));
    const ev = parseEvidence(evidenceRaw);
    expect(ev).not.toBeNull();
    expect(ev?.clips).toBe(1);
    expect(ev?.gold).toBe(1);
    expect(ev?.pipeline).toEqual([1.0, 1.0, 1.0]);
    expect(ev?.withDescriptions).toBe(1.0);
    expect(ev?.withoutDescriptions).toBe(0.0);
  }, 30_000);
});
