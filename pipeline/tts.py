"""Offline Text-to-Speech (`PiperTTS` by default, plus `SilentWavTTS` and `NullTTS` behind a
pluggable `TTSProvider` protocol) with deterministic filenames and real file duration measurement.
"""

from __future__ import annotations

from pathlib import Path
import shutil
import subprocess
from typing import Protocol
import wave

from pipeline.config import TTSConfig
from pipeline.ingest import probe_duration_s
from pipeline.schemas import SynthesizedAudio


class TTSProvider(Protocol):
    def synthesize(
        self,
        index: int,
        description_id: str,
        text: str,
        out_pack_dir: str | Path,
    ) -> SynthesizedAudio:
        ...


def measure_audio_duration_s(audio_path: str | Path) -> float:
    """Measures real audio duration in seconds directly from disk (stdlib `wave` for WAV, `ffprobe` otherwise)."""
    path = Path(audio_path)
    if not path.is_file():
        raise FileNotFoundError(f"Synthesized audio file not found: {path}")
    if path.suffix.lower() == ".wav":
        with wave.open(str(path), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            if rate <= 0:
                raise ValueError(f"Invalid WAV sample rate {rate} in {path}")
            dur = frames / float(rate)
            return round(max(0.05, dur), 3)
    return round(max(0.05, probe_duration_s(path)), 3)


def write_silent_pcm_wav(
    out_path: str | Path,
    *,
    duration_s: float,
    sample_rate_hz: int = 22050,
) -> Path:
    """Writes a valid 16-bit mono RIFF/WAVE PCM file of exact `duration_s`."""
    dst = Path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    nframes = max(1, int(round(max(0.05, duration_s) * sample_rate_hz)))
    with wave.open(str(dst), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate_hz)
        wf.writeframes(b"\x00\x00" * nframes)
    return dst


class SilentWavTTS:
    """Deterministic silent PCM WAV synthesizer used in unit tests and offline dry runs."""

    def __init__(
        self,
        *,
        words_per_second: float = 2.5,
        sample_rate_hz: int = 22050,
        audio_subdir: str = "audio",
        fixed_durations: dict[str, float] | None = None,
    ) -> None:
        self.words_per_second = max(0.5, words_per_second)
        self.sample_rate_hz = sample_rate_hz
        self.audio_subdir = audio_subdir.strip("/") or "audio"
        self.fixed_durations = fixed_durations or {}

    def synthesize(
        self,
        index: int,
        description_id: str,
        text: str,
        out_pack_dir: str | Path,
    ) -> SynthesizedAudio:
        if description_id in self.fixed_durations:
            target_dur = self.fixed_durations[description_id]
        else:
            word_count = max(1, len(text.split()))
            target_dur = max(0.4, word_count / self.words_per_second)

        rel_path = f"{self.audio_subdir}/desc_{index:04d}.wav"
        abs_path = write_silent_pcm_wav(
            Path(out_pack_dir) / rel_path,
            duration_s=target_dur,
            sample_rate_hz=self.sample_rate_hz,
        )
        measured = measure_audio_duration_s(abs_path)
        return SynthesizedAudio(
            description_id=description_id,
            rel_path=rel_path,
            abs_path=str(abs_path),
            duration_s=measured,
            byte_size=abs_path.stat().st_size,
        )


class NullTTS:
    """Emits `audio=None` so the web player uses on-device `speechSynthesis` (`localService=true`)."""

    def __init__(self, words_per_second: float = 2.5) -> None:
        self.words_per_second = max(0.5, words_per_second)

    def synthesize(
        self,
        index: int,
        description_id: str,
        text: str,
        out_pack_dir: str | Path,
    ) -> SynthesizedAudio:
        est_dur = round(max(0.5, len(text.split()) / self.words_per_second), 3)
        return SynthesizedAudio(
            description_id=description_id,
            rel_path=None,
            abs_path=None,
            duration_s=est_dur,
            byte_size=0,
        )


class PiperTTS:
    """Offline Piper neural TTS wrapper (`piper-tts` Python API or `piper` CLI)."""

    def __init__(self, config: TTSConfig | None = None) -> None:
        self.config = config or TTSConfig()
        self._voice = None

    def _resolve_model_path(self) -> Path:
        if self.config.piper_model_path:
            p = Path(self.config.piper_model_path)
            if not p.is_file():
                raise FileNotFoundError(f"Configured piper_model_path does not exist: {p}")
            model_path = p
        elif Path(f"{self.config.piper_voice}.onnx").is_file():
            model_path = Path(f"{self.config.piper_voice}.onnx")
        elif (Path(".cache/piper") / f"{self.config.piper_voice}.onnx").is_file():
            model_path = Path(".cache/piper") / f"{self.config.piper_voice}.onnx"
        else:
            raise FileNotFoundError(
                f"Piper voice model '{self.config.piper_voice}.onnx' not found. "
                "Download the ONNX + .onnx.json voice model (see docs/pipeline.md) and set tts.piper_model_path."
            )
        sidecar = Path(f"{model_path}.json")
        if not sidecar.is_file():
            raise FileNotFoundError(
                f"Piper voice config sidecar '{sidecar}' not found alongside '{model_path}'."
            )
        return model_path

    def unload(self) -> None:
        self._voice = None

    def _synthesize_wav(self, text: str, wav_path: Path) -> None:
        wav_path.parent.mkdir(parents=True, exist_ok=True)
        model_path = self._resolve_model_path()

        # Prefer Python `piper` library if installed, else `piper` CLI binary
        try:
            from piper.voice import PiperVoice  # type: ignore[import-not-found]

            if self._voice is None:
                self._voice = PiperVoice.load(str(model_path))
            with wave.open(str(wav_path), "wb") as wf:
                self._voice.synthesize(text, wf)
            return
        except ImportError:
            pass

        piper_bin = shutil.which("piper")
        if piper_bin is None:
            raise RuntimeError(
                "Neither Python `piper-tts` nor the `piper` CLI binary is installed."
            )
        proc = subprocess.run(
            [piper_bin, "--model", str(model_path), "--output_file", str(wav_path)],
            input=text,
            text=True,
            capture_output=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"piper CLI failed (exit {proc.returncode}): {proc.stderr.strip()}")

    def synthesize(
        self,
        index: int,
        description_id: str,
        text: str,
        out_pack_dir: str | Path,
    ) -> SynthesizedAudio:
        subdir = self.config.audio_subdir.strip("/") or "audio"
        pack_dir = Path(out_pack_dir)
        wav_rel = f"{subdir}/desc_{index:04d}.wav"
        wav_abs = pack_dir / wav_rel
        self._synthesize_wav(text, wav_abs)

        if self.config.output_format == "mp3":
            ffmpeg_bin = shutil.which("ffmpeg")
            if ffmpeg_bin is None:
                raise RuntimeError("tts.output_format='mp3' requires ffmpeg on PATH.")
            mp3_rel = f"{subdir}/desc_{index:04d}.mp3"
            mp3_abs = pack_dir / mp3_rel
            proc = subprocess.run(
                [
                    ffmpeg_bin,
                    "-y",
                    "-v",
                    "error",
                    "-i",
                    str(wav_abs),
                    "-codec:a",
                    "libmp3lame",
                    "-qscale:a",
                    "4",
                    str(mp3_abs),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                raise RuntimeError(f"ffmpeg MP3 conversion failed: {proc.stderr.strip()}")
            duration_s = measure_audio_duration_s(wav_abs)
            wav_abs.unlink(missing_ok=True)
            return SynthesizedAudio(
                description_id=description_id,
                rel_path=mp3_rel,
                abs_path=str(mp3_abs),
                duration_s=duration_s,
                byte_size=mp3_abs.stat().st_size,
            )

        duration_s = measure_audio_duration_s(wav_abs)
        return SynthesizedAudio(
            description_id=description_id,
            rel_path=wav_rel,
            abs_path=str(wav_abs),
            duration_s=duration_s,
            byte_size=wav_abs.stat().st_size,
        )


def create_tts_provider(config: TTSConfig | None = None) -> TTSProvider:
    cfg = config or TTSConfig()
    if cfg.engine == "none":
        return NullTTS()
    if cfg.engine == "silent_wav":
        return SilentWavTTS(
            sample_rate_hz=cfg.sample_rate_hz,
            audio_subdir=cfg.audio_subdir,
        )
    return PiperTTS(cfg)
