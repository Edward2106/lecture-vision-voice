"""Google Colab & local runtime helpers for LectureSight (`pipeline/colab_runtime.py`).

Provides deterministic, testable utilities for:
1. Repository source bootstrap (Mode A: GitHub branch/commit with zero silent fallback to `main`;
   Mode B: uploaded `.zip` source archive with Zip-Slip / symlink / secret rejection;
   Mode C: Google Drive directory or `.zip` archive without hardcoded private IDs),
   canonical root detection, working directory + `sys.path` activation, and import smoke testing.
2. User-provided lecture video validation (existence, non-zero size, extension, `ffprobe` format
   and video/audio stream metadata, positive duration).
3. Pre-inference preflight validation (config schema, mock-pack overwrite protection, output write
   permissions, disk space, FFmpeg, Piper TTS binary + `.onnx`/`.onnx.json` voice files, and LLM/VLM
   provider prerequisites without printing secret values).
4. Post-build static pack verification (`manifest.json`, `captions.vtt`, slide thumbnails,
   description audio clips, optional `lecture-audio.wav`, `transcript_segments`, file byte sizes,
   timestamp bounds, and preservation of `web/public/packs/demo-mock`).
5. GPU/CPU memory release between heavy pipeline stages on 15–16 GB Colab T4 GPUs.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import gc
import importlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import traceback
import urllib.request
from typing import Any, Callable, Sequence
import zipfile


REQUIRED_REPO_REL_PATHS: tuple[str, ...] = (
    "pipeline/cli.py",
    "pipeline/requirements.txt",
    "pipeline/configs/default.yaml",
)

SUPPORTED_VIDEO_EXTENSIONS: frozenset[str] = frozenset(
    {".mp4", ".mkv", ".webm", ".mov", ".m4v", ".avi"}
)

FORBIDDEN_ARCHIVE_SECRET_NAMES: frozenset[str] = frozenset(
    {".env", ".env.local", ".env.production", ".env.development"}
)

SKIPPED_ARCHIVE_PREFIXES: tuple[str, ...] = (
    ".git/",
    "node_modules/",
    "web/node_modules/",
    ".venv/",
    "venv/",
    "__pycache__/",
    ".cache/",
    "data/raw/",
)

PIPER_LINUX_X86_64_URL = (
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz"
)

POWERSHELL_SOURCE_ARCHIVE_CMD = (
    "git archive --format=zip -o lecturesight-src.zip HEAD"
)


class RepositoryBootstrapError(RuntimeError):
    """Raised when the LectureSight repository root cannot be acquired or validated."""


class UnsafeArchivePathError(RepositoryBootstrapError):
    """Raised when a source archive contains traversal, absolute, symlink, or secret entries."""


class VideoValidationError(ValueError):
    """Raised when a user-selected input video is missing, empty, unsupported, or unreadable."""


class PreflightCheckError(RuntimeError):
    """Raised when pre-build configuration, provider, permission, or disk checks fail."""


class PackVerificationError(RuntimeError):
    """Raised when a generated lecture pack fails post-build asset or schema verification."""


CommandRunner = Callable[[list[str]], subprocess.CompletedProcess[str]]


def _default_runner(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, check=False)


@dataclass(frozen=True)
class BootstrapResult:
    mode: str
    repo_root: Path
    working_directory: Path
    git_branch: str | None = None
    git_commit: str | None = None
    skipped_archive_entries: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class VideoProbeInfo:
    path: Path
    size_bytes: int
    duration_s: float
    format_name: str
    video_codec: str
    width: int
    height: int
    audio_codec: str | None
    sample_rate_hz: int | None
    channels: int | None


@dataclass(frozen=True)
class PreflightReport:
    pack_id: str
    out_dir: Path
    free_disk_bytes: int
    required_disk_bytes: int
    ffmpeg_path: str
    ffprobe_path: str
    tts_backend: str
    llm_provider: str
    warnings: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class PackValidationReport:
    pack_dir: Path
    pack_id: str
    duration_s: float
    n_cues: int
    n_slides: int
    n_descriptions: int
    n_transcript_segments: int
    total_pack_bytes: int


def verify_repo_root(
    candidate: str | Path,
    required_rel_paths: Sequence[str] = REQUIRED_REPO_REL_PATHS,
) -> list[str]:
    """Returns a list of missing relative paths under `candidate` (empty list == valid root)."""
    root = Path(candidate)
    if not root.is_dir():
        return list(required_rel_paths)
    missing: list[str] = []
    for rel in required_rel_paths:
        if not (root / rel).is_file():
            missing.append(rel)
    return missing


def detect_repo_root_in_directory(
    search_root: str | Path,
    required_rel_paths: Sequence[str] = REQUIRED_REPO_REL_PATHS,
) -> Path:
    """Locates the single canonical LectureSight root in `search_root` or one wrapper subfolder."""
    base = Path(search_root)
    if not base.is_dir():
        raise RepositoryBootstrapError(f"Source directory does not exist: {base}")

    direct_missing = verify_repo_root(base, required_rel_paths)
    if not direct_missing:
        return base.resolve()

    candidates: list[Path] = []
    for child in sorted(base.iterdir()):
        if child.is_dir() and not child.name.startswith("."):
            if not verify_repo_root(child, required_rel_paths):
                candidates.append(child.resolve())

    if len(candidates) == 1:
        return candidates[0]
    if len(candidates) > 1:
        names = ", ".join(str(c) for c in candidates)
        raise RepositoryBootstrapError(
            f"Multiple candidate LectureSight roots found under {base}: {names}. "
            "Point directly to a single repository checkout."
        )

    raise RepositoryBootstrapError(
        f"Could not find a valid LectureSight repository under {base}. "
        f"Missing required files at root: {', '.join(direct_missing)}. "
        "Note: local Windows workspace files are NOT automatically available on a remote Google Colab "
        "runtime—acquire the repository via Mode A (github), Mode B (upload_zip), or Mode C (google_drive)."
    )


def _validate_archive_member_name(raw_name: str, external_attr: int) -> str | None:
    """Validates a ZIP member path. Returns normalized POSIX path, or `None` if safely skipped."""
    if "\x00" in raw_name:
        raise UnsafeArchivePathError("Archive contains a NUL byte in a member filename.")

    normalized = raw_name.replace("\\", "/")
    if normalized.startswith("/") or (len(normalized) >= 2 and normalized[1] == ":"):
        raise UnsafeArchivePathError(
            f"Rejected unsafe absolute or drive-qualified archive path: {raw_name!r}"
        )

    posix = PurePosixPath(normalized)
    parts = posix.parts
    if any(part == ".." for part in parts):
        raise UnsafeArchivePathError(
            f"Rejected unsafe parent-traversal ('..') archive path: {raw_name!r}"
        )

    # Reject POSIX symlinks stored in ZIP external attributes (S_IFLNK == 0o120000)
    unix_mode = (external_attr >> 16) & 0o170000
    if unix_mode == 0o120000:
        raise UnsafeArchivePathError(f"Rejected symbolic link entry in source archive: {raw_name!r}")

    basename_lower = posix.name.lower()
    if basename_lower in FORBIDDEN_ARCHIVE_SECRET_NAMES:
        raise UnsafeArchivePathError(
            f"Rejected secret environment file {raw_name!r} inside source archive. "
            f"Build the archive from tracked files only using `{POWERSHELL_SOURCE_ARCHIVE_CMD}`."
        )

    rel_str = posix.as_posix()
    if not rel_str or rel_str == ".":
        return None

    # Strip optional single top-level wrapper prefix only when checking skipped directories
    check_variants = [rel_str]
    if len(parts) > 1:
        check_variants.append(PurePosixPath(*parts[1:]).as_posix())
    for variant in check_variants:
        for prefix in SKIPPED_ARCHIVE_PREFIXES:
            if variant == prefix.rstrip("/") or variant.startswith(prefix):
                return None

    return rel_str


def extract_source_archive_safely(
    archive_path: str | Path,
    dest_dir: str | Path,
    *,
    required_rel_paths: Sequence[str] = REQUIRED_REPO_REL_PATHS,
) -> tuple[Path, list[str]]:
    """Validates and extracts a LectureSight source `.zip` archive into `dest_dir`."""
    src_zip = Path(archive_path)
    if not src_zip.is_file():
        raise RepositoryBootstrapError(f"Source archive not found: {src_zip}")
    if src_zip.stat().st_size == 0:
        raise RepositoryBootstrapError(f"Source archive is empty (0 bytes): {src_zip}")
    if not zipfile.is_zipfile(src_zip):
        raise RepositoryBootstrapError(f"File is not a valid ZIP archive: {src_zip}")

    target_root = Path(dest_dir)
    target_resolved = target_root.resolve()
    if target_root.exists():
        cwd_res = Path.cwd().resolve()
        if cwd_res == target_resolved or target_resolved in cwd_res.parents:
            target_resolved.parent.mkdir(parents=True, exist_ok=True)
            os.chdir(target_resolved.parent)
        shutil.rmtree(target_root)
    target_root.mkdir(parents=True, exist_ok=True)

    skipped: list[str] = []
    extracted_files = 0
    with zipfile.ZipFile(src_zip, "r") as zf:
        infos = zf.infolist()
        if not infos:
            raise RepositoryBootstrapError(f"ZIP archive contains zero entries: {src_zip}")

        # Pass 1: validate every entry before writing any file to disk
        plan: list[tuple[zipfile.ZipInfo, Path, bool]] = []
        for info in infos:
            is_dir = info.is_dir() or info.filename.endswith(("/", "\\"))
            clean_rel = _validate_archive_member_name(info.filename, info.external_attr)
            if clean_rel is None:
                if info.filename.strip("/\\"):
                    skipped.append(info.filename)
                continue
            out_path = (target_resolved / clean_rel).resolve()
            try:
                out_path.relative_to(target_resolved)
            except ValueError as exc:
                raise UnsafeArchivePathError(
                    f"Archive entry {info.filename!r} escapes destination directory."
                ) from exc
            plan.append((info, out_path, is_dir))

        # Pass 2: extract validated entries
        for info, out_path, is_dir in plan:
            if is_dir:
                out_path.mkdir(parents=True, exist_ok=True)
            else:
                out_path.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info, "r") as src_f, out_path.open("wb") as dst_f:
                    shutil.copyfileobj(src_f, dst_f)
                extracted_files += 1

    if extracted_files == 0:
        raise RepositoryBootstrapError(f"No valid source files remained after inspecting {src_zip}.")

    repo_root = detect_repo_root_in_directory(target_resolved, required_rel_paths)
    return repo_root, skipped


def activate_repo_root(
    repo_root: str | Path,
    *,
    mode: str = "existing",
    git_branch: str | None = None,
    git_commit: str | None = None,
    skipped_archive_entries: list[str] | None = None,
    required_rel_paths: Sequence[str] = REQUIRED_REPO_REL_PATHS,
    run_import_smoke_test: bool = True,
) -> BootstrapResult:
    """Verifies required LectureSight files, updates `cwd` + `sys.path`, and runs import smoke test."""
    root = Path(repo_root).resolve()
    missing = verify_repo_root(root, required_rel_paths)
    if missing:
        raise RepositoryBootstrapError(
            "Resolved repository root is incomplete.\n"
            f"  Working directory : {Path.cwd()}\n"
            f"  Candidate root    : {root}\n"
            f"  Missing required  : {', '.join(missing)}\n"
            "Ensure you cloned the development branch containing `pipeline/` (not an outdated `main` branch) "
            f"or packaged a complete archive with `{POWERSHELL_SOURCE_ARCHIVE_CMD}`."
        )

    os.chdir(root)
    root_str = str(root)
    sys.path[:] = [root_str] + [p for p in sys.path if p != root_str]

    # Evict stale `pipeline` or `eval` modules if previously imported from a different path
    for pkg_name in ("pipeline", "eval"):
        loaded = sys.modules.get(pkg_name)
        mod_file = getattr(loaded, "__file__", None) if loaded is not None else None
        if mod_file is not None:
            try:
                Path(mod_file).resolve().relative_to(root)
            except ValueError:
                for mod_key in [k for k in sys.modules if k == pkg_name or k.startswith(f"{pkg_name}.")]:
                    sys.modules.pop(mod_key, None)

    if run_import_smoke_test:
        try:
            importlib.invalidate_caches()
            cli_mod = importlib.import_module("pipeline.cli")
            pipeline_cli = getattr(cli_mod, "main", None)
            if not callable(pipeline_cli):
                raise ImportError("`pipeline.cli.main` is missing or not callable.")
        except Exception as exc:
            tb = traceback.format_exc()
            raise RepositoryBootstrapError(
                "Import smoke test (`from pipeline.cli import main as pipeline_cli`) FAILED.\n"
                f"  Working directory : {Path.cwd()}\n"
                f"  Resolved root     : {root}\n"
                f"  Missing paths     : {verify_repo_root(root, required_rel_paths)}\n"
                f"  sys.path[:5]      : {sys.path[:5]}\n"
                f"  Traceback         :\n{tb}"
            ) from exc

    return BootstrapResult(
        mode=mode,
        repo_root=root,
        working_directory=Path.cwd().resolve(),
        git_branch=git_branch,
        git_commit=git_commit,
        skipped_archive_entries=list(skipped_archive_entries or []),
    )


def bootstrap_repository(
    mode: str,
    *,
    repo_url: str = "https://github.com/Edward2106/lecture-vision-voice.git",
    repo_branch: str = "captions",
    repo_commit: str | None = None,
    archive_path: str | Path | None = None,
    drive_source_path: str | Path | None = None,
    work_dir: str | Path = "/content/lecturesight_workspace",
    required_rel_paths: Sequence[str] = REQUIRED_REPO_REL_PATHS,
    runner: CommandRunner = _default_runner,
    run_import_smoke_test: bool = True,
) -> BootstrapResult:
    """Acquires and activates the LectureSight source tree idempotently across Modes A, B, and C.

    Modes:
      - `"github"`: Verifies `repo_branch` exists on `repo_url` via `git ls-remote` (never falls
        back silently to `main`), clones or updates idempotently, optionally pins `repo_commit`,
        and records actual Git branch + commit SHA.
      - `"upload_zip"`: Validates and extracts `archive_path` safely into `work_dir / "extracted_src"`.
      - `"google_drive"`: Resolves either a folder or `.zip` archive at `drive_source_path`.
      - `"existing"`: Validates an existing local checkout at `work_dir`.
    """
    clean_mode = mode.strip().lower()
    work_base = Path(work_dir)

    if clean_mode == "existing":
        root = detect_repo_root_in_directory(work_base, required_rel_paths)
        return activate_repo_root(
            root,
            mode="existing",
            required_rel_paths=required_rel_paths,
            run_import_smoke_test=run_import_smoke_test,
        )

    if clean_mode == "github":
        if not repo_url.strip() or not repo_branch.strip():
            raise RepositoryBootstrapError("Mode 'github' requires non-empty `repo_url` and `repo_branch`.")
        if shutil.which("git") is None:
            raise RepositoryBootstrapError("`git` executable not found on PATH.")

        ls_proc = runner(["git", "ls-remote", "--heads", repo_url, repo_branch])
        if ls_proc.returncode != 0:
            raise RepositoryBootstrapError(
                f"Could not query GitHub remote {repo_url!r} (exit {ls_proc.returncode}): "
                f"{ls_proc.stderr.strip()}\n"
                "If the repository is private or unreachable from Colab, switch `SOURCE_MODE` to "
                f"`'upload_zip'` and create a clean archive locally with:\n  {POWERSHELL_SOURCE_ARCHIVE_CMD}"
            )
        if not ls_proc.stdout.strip():
            raise RepositoryBootstrapError(
                f"Branch {repo_branch!r} was NOT found on remote {repo_url!r} "
                "(refusing to fall back silently to `main`, which does not match this branch).\n"
                "Actionable options:\n"
                f"  1. Push `{repo_branch}` to GitHub (`git push -u origin {repo_branch}`), OR\n"
                "  2. Set `SOURCE_MODE = 'upload_zip'` in this cell, create a safe source ZIP on "
                f"Windows PowerShell with:\n       {POWERSHELL_SOURCE_ARCHIVE_CMD}\n"
                "     and upload `lecturesight-src.zip`, OR\n"
                "  3. Set `SOURCE_MODE = 'google_drive'` pointing to your uploaded ZIP or folder in Drive."
            )

        checkout_dir = work_base / "repo_github"
        checkout_dir.parent.mkdir(parents=True, exist_ok=True)
        if (checkout_dir / ".git").is_dir():
            runner(["git", "-C", str(checkout_dir), "remote", "set-url", "origin", repo_url])
            fetch_cmd = ["git", "-C", str(checkout_dir), "fetch", "origin", repo_branch]
            if not repo_commit:
                fetch_cmd.insert(4, "--depth=1")
            f_proc = runner(fetch_cmd)
            if f_proc.returncode != 0:
                raise RepositoryBootstrapError(
                    f"`git fetch` failed in {checkout_dir}: {f_proc.stderr.strip()}"
                )
            co_proc = runner(
                ["git", "-C", str(checkout_dir), "checkout", "-B", repo_branch, "FETCH_HEAD"]
            )
            if co_proc.returncode != 0:
                raise RepositoryBootstrapError(
                    f"`git checkout` failed in {checkout_dir}: {co_proc.stderr.strip()}"
                )
        else:
            if checkout_dir.exists():
                co_res = checkout_dir.resolve()
                cwd_res = Path.cwd().resolve()
                if cwd_res == co_res or co_res in cwd_res.parents:
                    os.chdir(co_res.parent)
                shutil.rmtree(checkout_dir)
            clone_cmd = ["git", "clone", "--branch", repo_branch, "--single-branch"]
            if not repo_commit:
                clone_cmd.append("--depth=1")
            clone_cmd.extend([repo_url, str(checkout_dir)])
            c_proc = runner(clone_cmd)
            if c_proc.returncode != 0:
                raise RepositoryBootstrapError(
                    f"`git clone` failed for branch {repo_branch!r}: {c_proc.stderr.strip()}"
                )

        if repo_commit:
            co_commit = runner(["git", "-C", str(checkout_dir), "checkout", repo_commit])
            if co_commit.returncode != 0:
                raise RepositoryBootstrapError(
                    f"Requested commit {repo_commit!r} could not be checked out: {co_commit.stderr.strip()}"
                )

        br_proc = runner(["git", "-C", str(checkout_dir), "rev-parse", "--abbrev-ref", "HEAD"])
        sha_proc = runner(["git", "-C", str(checkout_dir), "rev-parse", "HEAD"])
        actual_branch = br_proc.stdout.strip() if br_proc.returncode == 0 else repo_branch
        actual_sha = sha_proc.stdout.strip() if sha_proc.returncode == 0 else None

        return activate_repo_root(
            checkout_dir,
            mode="github",
            git_branch=actual_branch,
            git_commit=actual_sha,
            required_rel_paths=required_rel_paths,
            run_import_smoke_test=run_import_smoke_test,
        )

    if clean_mode == "upload_zip":
        if archive_path is None or not str(archive_path).strip():
            raise RepositoryBootstrapError(
                "Mode 'upload_zip' requires `archive_path` pointing to an uploaded `.zip` source archive.\n"
                f"Create one cleanly on Windows PowerShell with:\n  {POWERSHELL_SOURCE_ARCHIVE_CMD}"
            )
        extract_dir = work_base / "repo_uploaded"
        root, skipped = extract_source_archive_safely(
            archive_path, extract_dir, required_rel_paths=required_rel_paths
        )
        return activate_repo_root(
            root,
            mode="upload_zip",
            skipped_archive_entries=skipped,
            required_rel_paths=required_rel_paths,
            run_import_smoke_test=run_import_smoke_test,
        )

    if clean_mode == "google_drive":
        if drive_source_path is None or not str(drive_source_path).strip():
            raise RepositoryBootstrapError(
                "Mode 'google_drive' requires `drive_source_path` pointing to a folder or `.zip` in Google Drive."
            )
        src = Path(drive_source_path)
        if not src.exists():
            raise RepositoryBootstrapError(
                f"Google Drive source path not found: {src}. "
                "Verify Drive is mounted and `DRIVE_SOURCE_PATH` points to your LectureSight folder or `.zip`."
            )
        if src.is_file() and src.suffix.lower() == ".zip":
            extract_dir = work_base / "repo_drive_extracted"
            root, skipped = extract_source_archive_safely(
                src, extract_dir, required_rel_paths=required_rel_paths
            )
            return activate_repo_root(
                root,
                mode="google_drive",
                skipped_archive_entries=skipped,
                required_rel_paths=required_rel_paths,
                run_import_smoke_test=run_import_smoke_test,
            )
        root = detect_repo_root_in_directory(src, required_rel_paths)
        return activate_repo_root(
            root,
            mode="google_drive",
            required_rel_paths=required_rel_paths,
            run_import_smoke_test=run_import_smoke_test,
        )

    raise RepositoryBootstrapError(
        f"Unsupported SOURCE_MODE {mode!r}. Expected 'github', 'upload_zip', 'google_drive', or 'existing'."
    )


def ensure_piper_cli_on_linux(
    cache_bin_dir: str | Path = ".cache/piper_bin",
    *,
    archive_url: str = PIPER_LINUX_X86_64_URL,
) -> str | None:
    """Ensures offline Piper TTS is executable on Linux x86_64 (including Colab Python 3.12 where
    `piper-phonemize` PyPI wheels are unavailable). Returns path to `piper` binary or `'python:piper'`.
    """
    try:
        import piper.voice  # noqa: F401  # type: ignore[import-not-found]

        return "python:piper"
    except ImportError:
        pass

    existing = shutil.which("piper")
    if existing:
        return existing

    bin_root = Path(cache_bin_dir).resolve()
    piper_exe = bin_root / "piper" / "piper"
    if not piper_exe.is_file():
        if sys.platform != "linux" or platform.machine().lower() not in ("x86_64", "amd64"):
            return None
        bin_root.mkdir(parents=True, exist_ok=True)
        tar_path = bin_root / "piper_linux_x86_64.tar.gz"
        urllib.request.urlretrieve(archive_url, tar_path)
        with tarfile.open(tar_path, "r:gz") as tf:
            for member in tf.getmembers():
                member_posix = PurePosixPath(member.name)
                if ".." in member_posix.parts or member.name.startswith("/"):
                    raise UnsafeArchivePathError(f"Unsafe path in Piper release tarball: {member.name}")
            tf.extractall(path=bin_root)
        tar_path.unlink(missing_ok=True)

    if piper_exe.is_file():
        piper_exe.chmod(piper_exe.stat().st_mode | 0o111)
        piper_dir = str(piper_exe.parent)
        path_parts = os.environ.get("PATH", "").split(os.pathsep)
        if piper_dir not in path_parts:
            os.environ["PATH"] = piper_dir + os.pathsep + os.environ.get("PATH", "")
        return str(piper_exe)
    return None


def validate_input_video(
    video_path: str | Path | None,
    *,
    require_audio: bool = True,
    which_fn: Callable[[str], str | None] = shutil.which,
    runner: CommandRunner = _default_runner,
) -> VideoProbeInfo:
    """Validates a user-provided lecture video (existence, non-zero size, extension, FFprobe streams)."""
    if video_path is None or not str(video_path).strip():
        raise VideoValidationError(
            "No lecture video selected. Choose a licensed lecture video via `VIDEO_INPUT_MODE` "
            "('upload', 'google_drive', or 'existing_path') and set `VIDEO_PATH`."
        )

    path = Path(video_path)
    if not path.exists():
        raise VideoValidationError(
            f"Input lecture video does not exist: {path}\n"
            "Do not assume `data/raw/sample_lecture.mp4` is pre-populated. Upload a licensed `.mp4` / "
            "`.mkv` / `.webm` lecture video or point `VIDEO_PATH` to an existing file on Colab / Drive."
        )
    if not path.is_file():
        raise VideoValidationError(f"Input video path is a directory, expected a media file: {path}")

    size_bytes = path.stat().st_size
    if size_bytes <= 0:
        raise VideoValidationError(f"Input video file is empty (0 bytes): {path}")

    ext = path.suffix.lower()
    if ext not in SUPPORTED_VIDEO_EXTENSIONS:
        allowed = ", ".join(sorted(SUPPORTED_VIDEO_EXTENSIONS))
        raise VideoValidationError(
            f"Unsupported video file extension {ext!r} for {path.name}. Supported formats: {allowed}."
        )

    from pipeline.ingest import ensure_ffmpeg_available

    _, ffprobe_bin = ensure_ffmpeg_available(which_fn)
    cmd = [
        ffprobe_bin,
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(path),
    ]
    proc = runner(cmd)
    if proc.returncode != 0:
        raise VideoValidationError(
            f"ffprobe could not read media metadata from {path} (exit {proc.returncode}): "
            f"{proc.stderr.strip()}"
        )

    try:
        payload = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise VideoValidationError(f"ffprobe returned malformed JSON for {path}.") from exc

    streams = payload.get("streams")
    fmt = payload.get("format") or {}
    if not isinstance(streams, list) or not streams:
        raise VideoValidationError(f"No media streams found in {path}.")

    video_streams = [s for s in streams if isinstance(s, dict) and s.get("codec_type") == "video"]
    audio_streams = [s for s in streams if isinstance(s, dict) and s.get("codec_type") == "audio"]
    if not video_streams:
        raise VideoValidationError(f"Media file {path} contains no video stream.")
    if require_audio and not audio_streams:
        raise VideoValidationError(
            f"Media file {path} contains no audio stream. LectureSight requires a spoken audio track "
            "for ASR captions and visual-gap deixis detection."
        )

    raw_dur = fmt.get("duration") or video_streams[0].get("duration")
    try:
        duration_s = float(raw_dur)
    except (TypeError, ValueError) as exc:
        raise VideoValidationError(f"Could not determine positive duration for {path}.") from exc
    if duration_s <= 0:
        raise VideoValidationError(f"Media file {path} reported non-positive duration ({duration_s}).")

    vs = video_streams[0]
    aus = audio_streams[0] if audio_streams else None
    sample_rate: int | None = None
    if aus is not None and aus.get("sample_rate") is not None:
        try:
            sample_rate = int(aus["sample_rate"])
        except (TypeError, ValueError):
            sample_rate = None

    return VideoProbeInfo(
        path=path.resolve(),
        size_bytes=size_bytes,
        duration_s=round(duration_s, 3),
        format_name=str(fmt.get("format_name", "unknown")),
        video_codec=str(vs.get("codec_name", "unknown")),
        width=int(vs.get("width") or 0),
        height=int(vs.get("height") or 0),
        audio_codec=str(aus.get("codec_name", "unknown")) if aus else None,
        sample_rate_hz=sample_rate,
        channels=int(aus.get("channels")) if (aus and aus.get("channels") is not None) else None,
    )


def run_build_preflight(
    config: Any,
    *,
    video_info: VideoProbeInfo,
    out_dir: str | Path,
    pack_id: str,
    repo_root: str | Path | None = None,
    min_free_bytes: int | None = None,
    which_fn: Callable[[str], str | None] = shutil.which,
    check_ml_imports: bool = True,
) -> PreflightReport:
    """Runs pre-inference configuration, mock-pack protection, provider, and disk space checks."""
    from pipeline.ingest import ensure_ffmpeg_available
    from pipeline.schemas import PACK_ID_RE

    if not PACK_ID_RE.match(pack_id):
        raise PreflightCheckError(
            f"Invalid pack_id {pack_id!r}: must match ^[A-Za-z0-9_-]+$ for web parser compatibility."
        )
    if pack_id == "demo-mock":
        raise PreflightCheckError(
            "pack_id 'demo-mock' is reserved for the checked-in mock fixture pack and must not be overwritten."
        )

    out_path = Path(out_dir).resolve()
    if repo_root is not None:
        root_res = Path(repo_root).resolve()
        req_file = root_res / "pipeline" / "requirements.txt"
        if not req_file.is_file():
            raise PreflightCheckError(f"Missing required dependency manifest: {req_file}")
        mock_dir = (root_res / "web" / "public" / "packs" / "demo-mock").resolve()
        if out_path == mock_dir or mock_dir in out_path.parents:
            raise PreflightCheckError(
                f"Refusing to write into protected mock pack directory: {mock_dir}"
            )

    ffmpeg_bin, ffprobe_bin = ensure_ffmpeg_available(which_fn)

    # Output directory write permission test
    parent_dir = out_path.parent
    try:
        parent_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=parent_dir, prefix=".lecturesight_write_test_", delete=True) as tf:
            tf.write(b"ok")
            tf.flush()
    except OSError as exc:
        raise PreflightCheckError(f"Output directory is not writable ({parent_dir}): {exc}") from exc

    required_bytes = (
        min_free_bytes
        if min_free_bytes is not None
        else max(512 * 1024 * 1024, video_info.size_bytes * 3)
    )
    usage = shutil.disk_usage(parent_dir)
    if usage.free < required_bytes:
        raise PreflightCheckError(
            f"Insufficient free disk space in {parent_dir}: {usage.free / (1024**2):.1f} MB free, "
            f"need at least {required_bytes / (1024**2):.1f} MB."
        )

    warnings: list[str] = []

    # LLM / VLM provider checks (never print secret values!)
    if config.gap_detector.mode == "rules_plus_llm":
        if config.llm.provider == "openai_compatible":
            env_name = config.llm.api_key_env
            if not os.environ.get(env_name, "").strip():
                raise PreflightCheckError(
                    f"llm.provider='openai_compatible' requires environment variable {env_name!r} to be set "
                    "(load via Colab Secrets in Step 5 or switch llm.provider to 'hf_local')."
                )
        elif config.llm.provider == "hf_local" and check_ml_imports:
            for mod_name in ("torch", "transformers"):
                if importlib.util.find_spec(mod_name) is None:
                    raise PreflightCheckError(
                        f"llm.provider='hf_local' requires `{mod_name}` (run Step 3 dependency installation)."
                    )
            import torch  # type: ignore[import-not-found]

            if not torch.cuda.is_available():
                warnings.append(
                    f"CUDA GPU not detected; running {config.llm.model_name} on CPU will be very slow. "
                    "In Colab, select Runtime -> Change runtime type -> T4 GPU."
                )
        elif config.llm.provider == "heuristic":
            warnings.append(
                "llm.provider='heuristic' uses deterministic string/OCR rules (NOT a language model)."
            )

    if config.vlm.enabled:
        if config.vlm.provider == "openai_compatible":
            env_name = config.vlm.api_key_env
            if not os.environ.get(env_name, "").strip():
                raise PreflightCheckError(
                    f"vlm.enabled=True with 'openai_compatible' requires environment variable {env_name!r}."
                )
        elif config.vlm.provider == "hf_local" and check_ml_imports:
            for mod_name in ("torch", "transformers"):
                if importlib.util.find_spec(mod_name) is None:
                    raise PreflightCheckError(
                        f"vlm.provider='hf_local' requires `{mod_name}`."
                    )

    if check_ml_imports and importlib.util.find_spec("faster_whisper") is None:
        raise PreflightCheckError(
            "`faster-whisper` is not installed. Run Step 3 (`pip install -r pipeline/requirements.txt`)."
        )

    # TTS provider & Piper ONNX + sidecar JSON verification
    tts_backend = config.tts.engine
    if config.tts.engine == "piper":
        if config.tts.piper_model_path:
            onnx_path = Path(config.tts.piper_model_path)
        elif Path(f"{config.tts.piper_voice}.onnx").is_file():
            onnx_path = Path(f"{config.tts.piper_voice}.onnx")
        else:
            onnx_path = Path(".cache/piper") / f"{config.tts.piper_voice}.onnx"
        json_sidecar = Path(f"{onnx_path}.json")
        if not onnx_path.is_file() or onnx_path.stat().st_size == 0:
            raise PreflightCheckError(
                f"Piper voice ONNX model missing or empty: {onnx_path}. Run Step 4 to download the voice."
            )
        if not json_sidecar.is_file() or json_sidecar.stat().st_size == 0:
            raise PreflightCheckError(
                f"Piper voice config sidecar missing or empty: {json_sidecar}. Run Step 4 to download it."
            )
        has_py_piper = importlib.util.find_spec("piper") is not None
        piper_cli = which_fn("piper")
        if not has_py_piper and not piper_cli:
            raise PreflightCheckError(
                "tts.engine='piper' requires either the Python `piper` package or the `piper` CLI binary "
                "on PATH (Step 4 installs the standalone Linux x86_64 `piper` binary on Python 3.12)."
            )
        tts_backend = "piper-python" if has_py_piper else f"piper-cli:{piper_cli}"

    return PreflightReport(
        pack_id=pack_id,
        out_dir=out_path,
        free_disk_bytes=usage.free,
        required_disk_bytes=required_bytes,
        ffmpeg_path=ffmpeg_bin,
        ffprobe_path=ffprobe_bin,
        tts_backend=tts_backend,
        llm_provider=f"{config.llm.provider}:{config.llm.model_name}",
        warnings=warnings,
    )


def validate_built_pack(
    pack_dir: str | Path,
    *,
    repo_root: str | Path | None = None,
    allow_mock: bool = False,
    max_lines_per_cue: int = 2,
) -> PackValidationReport:
    """Thoroughly verifies all generated pack files, sizes, timestamps, and web parser invariants."""
    from eval.annotate_helper import parse_vtt_cues_simple
    from pipeline.schemas import SchemaValidationError, is_safe_asset_path, validate_pack_manifest

    pdir = Path(pack_dir).resolve()
    manifest_file = pdir / "manifest.json"
    if not manifest_file.is_file():
        raise PackVerificationError(f"Generated pack is missing manifest.json: {manifest_file}")

    try:
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
        validate_pack_manifest(manifest)
    except (json.JSONDecodeError, SchemaValidationError) as exc:
        raise PackVerificationError(f"manifest.json failed schema validation: {exc}") from exc

    lecture = manifest["lecture"]
    if lecture.get("mock") is True and not allow_mock:
        raise PackVerificationError("Real pipeline build unexpectedly set `lecture.mock = true`.")
    duration_s = float(lecture["duration_s"])
    if duration_s <= 0:
        raise PackVerificationError(f"Pack duration_s must be positive, got {duration_s}.")

    files = manifest["files"]
    vtt_rel = files["captions"]
    vtt_path = pdir / vtt_rel
    if not vtt_path.is_file() or vtt_path.stat().st_size == 0:
        raise PackVerificationError(f"Captions file missing or empty: {vtt_path}")
    raw_vtt = vtt_path.read_text(encoding="utf-8")
    if not raw_vtt.lstrip("\ufeff").startswith("WEBVTT"):
        raise PackVerificationError(f"Captions file does not start with WEBVTT header: {vtt_path}")

    cues = parse_vtt_cues_simple(vtt_path)
    prev_end = 0.0
    for idx, (c_start, c_end, _c_body) in enumerate(cues):
        if c_start < 0 or c_end < c_start:
            raise PackVerificationError(f"Invalid WebVTT cue timestamps at index {idx}: {c_start} -> {c_end}")
        if c_start + 1e-3 < prev_end:
            raise PackVerificationError(
                f"Overlapping WebVTT cue at index {idx}: start {c_start} < previous end {prev_end}"
            )
        prev_end = c_end

    # Check raw VTT cue line count bound
    for block in raw_vtt.replace("\r\n", "\n").split("\n\n"):
        lines = [ln for ln in block.strip().split("\n") if ln.strip()]
        arrow_idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
        if arrow_idx is not None:
            body_lines = lines[arrow_idx + 1 :]
            if len(body_lines) > max_lines_per_cue:
                raise PackVerificationError(
                    f"WebVTT cue exceeded {max_lines_per_cue} lines ({len(body_lines)} lines): {body_lines}"
                )

    # Optional lecture audio-only file
    audio_rel = files.get("audio")
    if audio_rel is not None:
        aud_path = pdir / audio_rel
        if not aud_path.is_file() or aud_path.stat().st_size <= 0:
            raise PackVerificationError(f"Referenced files.audio missing or empty: {aud_path}")

    # Slides & thumbnails
    slides = manifest.get("slides", [])
    last_slide_t = -1.0
    for idx, s in enumerate(slides):
        st = float(s["t"])
        if st < 0 or st > duration_s + 2.0:
            raise PackVerificationError(
                f"Slide {idx} timestamp {st}s out of bounds for duration {duration_s}s."
            )
        if st < last_slide_t:
            raise PackVerificationError("manifest.slides must be sorted in non-decreasing `t` order.")
        last_slide_t = st
        thumb = s.get("thumb", "")
        if thumb:
            if not is_safe_asset_path(thumb):
                raise PackVerificationError(f"Unsafe slide thumbnail path: {thumb!r}")
            thumb_file = pdir / thumb
            if not thumb_file.is_file() or thumb_file.stat().st_size <= 0:
                raise PackVerificationError(f"Slide thumbnail missing or empty on disk: {thumb_file}")

    # Descriptions & synthesized audio
    descriptions = manifest.get("descriptions", [])
    for idx, d in enumerate(descriptions):
        dt = float(d["t"])
        if dt < 0 or dt > duration_s + 2.0:
            raise PackVerificationError(
                f"Description {d.get('id', idx)} timestamp {dt}s out of bounds for duration {duration_s}s."
            )
        if float(d["duration_s"]) <= 0:
            raise PackVerificationError(f"Description {d.get('id', idx)} has non-positive duration_s.")
        d_aud = d.get("audio")
        if d_aud is not None:
            if not is_safe_asset_path(d_aud):
                raise PackVerificationError(f"Unsafe description audio path: {d_aud!r}")
            d_file = pdir / d_aud
            if not d_file.is_file() or d_file.stat().st_size <= 0:
                raise PackVerificationError(f"Description audio file missing or empty: {d_file}")

    # Sizes consistency
    sizes = manifest.get("sizes") or {}
    for k, v in sizes.items():
        if not isinstance(v, int) or v <= 0:
            raise PackVerificationError(f"manifest.sizes.{k} must be a positive integer (> 0), got {v!r}.")
    if "captions_bytes" in sizes and sizes["captions_bytes"] != vtt_path.stat().st_size:
        raise PackVerificationError(
            f"sizes.captions_bytes ({sizes['captions_bytes']}) != actual captions.vtt bytes ({vtt_path.stat().st_size})."
        )

    # Slide-linked transcript segments
    t_segs = manifest.get("transcript_segments")
    n_t_segs = 0
    if t_segs is not None:
        n_t_segs = len(t_segs)
        for idx, seg in enumerate(t_segs):
            if float(seg["start"]) < 0 or float(seg["end"]) < float(seg["start"]):
                raise PackVerificationError(f"Invalid transcript_segments[{idx}] bounds: {seg}")
            s_idx = seg["slide_index"]
            if s_idx is not None and (not isinstance(s_idx, int) or s_idx < 0 or s_idx >= len(slides)):
                raise PackVerificationError(
                    f"Out-of-range transcript_segments[{idx}].slide_index={s_idx} (n_slides={len(slides)})."
                )

    # Confirm demo-mock was not modified or stripped of its MOCK DATA flag
    if repo_root is not None:
        mock_manifest_path = Path(repo_root) / "web" / "public" / "packs" / "demo-mock" / "manifest.json"
        if mock_manifest_path.is_file():
            mock_data = json.loads(mock_manifest_path.read_text(encoding="utf-8"))
            if mock_data.get("lecture", {}).get("mock") is not True:
                raise PackVerificationError(
                    "Integrity check failed: web/public/packs/demo-mock/manifest.json lost `mock: true`!"
                )

    total_bytes = sum(f.stat().st_size for f in pdir.rglob("*") if f.is_file())
    return PackValidationReport(
        pack_dir=pdir,
        pack_id=str(lecture["id"]),
        duration_s=duration_s,
        n_cues=len(cues),
        n_slides=len(slides),
        n_descriptions=len(descriptions),
        n_transcript_segments=n_t_segs,
        total_pack_bytes=total_bytes,
    )


def release_device_memory(*providers: Any) -> None:
    """Unloads model references on provided stage wrappers and clears CUDA cache if available."""
    for provider in providers:
        if provider is None:
            continue
        unload_fn = getattr(provider, "unload", None)
        if callable(unload_fn):
            unload_fn()
    gc.collect()
    torch_mod = sys.modules.get("torch")
    if torch_mod is not None:
        cuda_mod = getattr(torch_mod, "cuda", None)
        if cuda_mod is not None and callable(getattr(cuda_mod, "is_available", None)) and cuda_mod.is_available():
            cuda_mod.empty_cache()
            if hasattr(cuda_mod, "ipc_collect"):
                cuda_mod.ipc_collect()
