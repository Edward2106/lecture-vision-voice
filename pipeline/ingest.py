"""Media ingestion via FFmpeg / FFprobe: duration probing, 16 kHz mono WAV extraction,
sampled frame extraction, and optional low-bandwidth lecture audio export.
"""

from __future__ import annotations

from pathlib import Path
import re
import shutil
import subprocess
from typing import Callable

from pipeline.config import IngestConfig
from pipeline.schemas import IngestResult


class FFmpegNotFoundError(RuntimeError):
    """Raised when `ffmpeg` or `ffprobe` is not installed or unavailable on PATH."""


class IngestError(RuntimeError):
    """Raised when FFmpeg or FFprobe fails on an input media file."""


CommandRunner = Callable[[list[str]], subprocess.CompletedProcess[str]]


def _default_runner(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, check=False)


def ensure_ffmpeg_available(which_fn: Callable[[str], str | None] = shutil.which) -> tuple[str, str]:
    """Locates `ffmpeg` and `ffprobe` on PATH or fails with a clear error message."""
    ffmpeg_bin = which_fn("ffmpeg")
    ffprobe_bin = which_fn("ffprobe")
    missing = [name for name, path in (("ffmpeg", ffmpeg_bin), ("ffprobe", ffprobe_bin)) if not path]
    if missing:
        raise FFmpegNotFoundError(
            f"Required media binary not found on PATH: {', '.join(missing)}. "
            "Install FFmpeg (e.g. `apt-get install -y ffmpeg` on Colab/Ubuntu, "
            "`brew install ffmpeg` on macOS, or `winget install Gyan.FFmpeg` on Windows)."
        )
    assert ffmpeg_bin is not None and ffprobe_bin is not None
    return ffmpeg_bin, ffprobe_bin


def probe_duration_s(
    media_path: str | Path,
    *,
    which_fn: Callable[[str], str | None] = shutil.which,
    runner: CommandRunner = _default_runner,
) -> float:
    """Probes total duration in seconds using `ffprobe`."""
    path = Path(media_path)
    if not path.is_file():
        raise FileNotFoundError(f"Input media file not found: {path}")
    _, ffprobe_bin = ensure_ffmpeg_available(which_fn)
    cmd = [
        ffprobe_bin,
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(path),
    ]
    proc = runner(cmd)
    if proc.returncode != 0:
        raise IngestError(f"ffprobe failed (exit {proc.returncode}) on {path}: {proc.stderr.strip()}")
    raw = proc.stdout.strip()
    try:
        duration = float(raw)
    except ValueError as exc:
        raise IngestError(f"Could not parse duration from ffprobe output {raw!r} for {path}.") from exc
    if duration <= 0:
        raise IngestError(f"Invalid non-positive media duration ({duration}) for {path}.")
    return duration


def extract_mono_wav(
    video_path: str | Path,
    out_wav_path: str | Path,
    *,
    sample_rate_hz: int = 16000,
    which_fn: Callable[[str], str | None] = shutil.which,
    runner: CommandRunner = _default_runner,
) -> Path:
    """Extracts a 16-bit PCM mono WAV at `sample_rate_hz` (default 16 kHz) for ASR / low-bandwidth audio."""
    src = Path(video_path)
    dst = Path(out_wav_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg_bin, _ = ensure_ffmpeg_available(which_fn)
    cmd = [
        ffmpeg_bin,
        "-y",
        "-v",
        "error",
        "-i",
        str(src),
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate_hz),
        "-c:a",
        "pcm_s16le",
        str(dst),
    ]
    proc = runner(cmd)
    if proc.returncode != 0:
        raise IngestError(f"ffmpeg audio extraction failed (exit {proc.returncode}): {proc.stderr.strip()}")
    return dst


_FRAME_INDEX_RE = re.compile(r"frame_(\d+)\.(?:jpg|jpeg|png)$", re.IGNORECASE)


def sample_video_frames(
    video_path: str | Path,
    frames_dir: str | Path,
    *,
    fps: float = 1.0,
    which_fn: Callable[[str], str | None] = shutil.which,
    runner: CommandRunner = _default_runner,
) -> list[tuple[float, str]]:
    """Samples frames at `fps` frames/second and returns sorted `(timestamp_s, frame_path)` pairs."""
    if fps <= 0:
        raise ValueError(f"frame_sample_fps must be positive, got {fps}.")
    src = Path(video_path)
    out_dir = Path(frames_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg_bin, _ = ensure_ffmpeg_available(which_fn)
    pattern = str(out_dir / "frame_%06d.jpg")
    cmd = [
        ffmpeg_bin,
        "-y",
        "-v",
        "error",
        "-i",
        str(src),
        "-vf",
        f"fps={fps}",
        "-q:v",
        "2",
        pattern,
    ]
    proc = runner(cmd)
    if proc.returncode != 0:
        raise IngestError(f"ffmpeg frame sampling failed (exit {proc.returncode}): {proc.stderr.strip()}")

    results: list[tuple[float, str]] = []
    for frame_file in sorted(out_dir.glob("frame_*.jpg")):
        m = _FRAME_INDEX_RE.search(frame_file.name)
        idx = int(m.group(1)) if m else len(results) + 1
        t = round((idx - 1) / fps, 3)
        results.append((t, str(frame_file)))
    return results


def ingest_video(
    video_path: str | Path,
    work_dir: str | Path,
    config: IngestConfig | None = None,
    *,
    which_fn: Callable[[str], str | None] = shutil.which,
    runner: CommandRunner = _default_runner,
) -> IngestResult:
    """Full Step 1 ingestion: duration probe, 16 kHz mono WAV, sampled frames, optional lecture audio."""
    cfg = config or IngestConfig()
    src = Path(video_path)
    if not src.is_file():
        raise FileNotFoundError(f"Input video not found: {src}")
    ensure_ffmpeg_available(which_fn)

    wdir = Path(work_dir)
    wdir.mkdir(parents=True, exist_ok=True)
    duration_s = probe_duration_s(src, which_fn=which_fn, runner=runner)
    asr_wav = extract_mono_wav(
        src,
        wdir / "asr_16k_mono.wav",
        sample_rate_hz=cfg.sample_rate_hz,
        which_fn=which_fn,
        runner=runner,
    )
    frames_dir = wdir / "frames"
    frames = sample_video_frames(
        src,
        frames_dir,
        fps=cfg.frame_sample_fps,
        which_fn=which_fn,
        runner=runner,
    )
    lecture_audio = str(asr_wav) if cfg.export_lecture_audio else None
    return IngestResult(
        video_path=str(src),
        audio_wav_path=str(asr_wav),
        frames_dir=str(frames_dir),
        frame_paths=frames,
        duration_s=duration_s,
        lecture_audio_path=lecture_audio,
    )
