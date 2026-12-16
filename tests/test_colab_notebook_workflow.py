"""TEST FIXTURE regression suite for Google Colab bootstrap, input video validation,
preflight checks, post-build pack verification, T4 model unloading, and 12-step notebook
structure & prerequisite guards (`tests/test_colab_notebook_workflow.py`).

Note: All tests run offline using deterministic fixtures and local temporary directories.
Real Google Colab T4 GPU model inference is NOT claimed here.
"""

from __future__ import annotations

import ast
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

import pytest

from eval.caption_eval import run_caption_evaluation
from eval.gold_validator import EmptyGoldSetError, MissingReferenceTranscriptError
from eval.runner import run_evaluation
from pipeline.colab_runtime import (
    PackVerificationError,
    PreflightCheckError,
    RepositoryBootstrapError,
    UnsafeArchivePathError,
    VideoProbeInfo,
    VideoValidationError,
    activate_repo_root,
    bootstrap_repository,
    detect_repo_root_in_directory,
    extract_source_archive_safely,
    release_device_memory,
    run_build_preflight,
    validate_built_pack,
    validate_input_video,
)
from pipeline.config import PipelineConfig
from pipeline.strip_notebook import strip_and_validate_notebook


REPO_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture()
def restore_cwd_and_syspath():
    """Preserves process working directory and `sys.path` across bootstrap tests."""
    orig_cwd = Path.cwd()
    orig_sys_path = list(sys.path)
    try:
        yield
    finally:
        os.chdir(orig_cwd)
        sys.path[:] = orig_sys_path
        # Re-anchor `pipeline` to the real workspace repo
        activate_repo_root(REPO_ROOT, mode="existing")


def _write_minimal_repo_tree(root: Path, *, include_requirements: bool = True) -> Path:
    (root / "pipeline" / "configs").mkdir(parents=True, exist_ok=True)
    (root / "pipeline" / "__init__.py").write_text('"""TEST FIXTURE pipeline."""\n', encoding="utf-8")
    (root / "pipeline" / "cli.py").write_text(
        "def main(argv=None):\n    return 0\n",
        encoding="utf-8",
    )
    if include_requirements:
        (root / "pipeline" / "requirements.txt").write_text("PyYAML==6.0.2\n", encoding="utf-8")
    (root / "pipeline" / "configs" / "default.yaml").write_text("seed: 42\n", encoding="utf-8")
    return root


def _make_zip_from_entries(zip_path: Path, entries: dict[str, bytes]) -> Path:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return zip_path


def test_missing_repo_source_wrong_root_and_missing_requirements(
    tmp_path: Path, restore_cwd_and_syspath: None
) -> None:
    # 1. Empty directory (simulating bare `/content` on remote Colab without repo files)
    empty_dir = tmp_path / "bare_colab_content"
    empty_dir.mkdir()
    with pytest.raises(RepositoryBootstrapError, match="Missing required files"):
        detect_repo_root_in_directory(empty_dir)

    # 2. Ambiguous multiple candidate roots -> rejected
    multi = tmp_path / "ambiguous"
    _write_minimal_repo_tree(multi / "copy_a")
    _write_minimal_repo_tree(multi / "copy_b")
    with pytest.raises(RepositoryBootstrapError, match="Multiple candidate LectureSight roots"):
        detect_repo_root_in_directory(multi)

    # 3. Missing `pipeline/requirements.txt` -> rejected clearly
    no_req = _write_minimal_repo_tree(tmp_path / "no_req", include_requirements=False)
    with pytest.raises(RepositoryBootstrapError, match="pipeline/requirements.txt"):
        activate_repo_root(no_req)

    # 4. Mode A (`github`) when requested branch (`captions`) is NOT on remote -> refuses without falling back to `main`!
    def fake_ls_remote_missing(cmd: list[str]) -> subprocess.CompletedProcess[str]:
        assert cmd[:3] == ["git", "ls-remote", "--heads"]
        return subprocess.CompletedProcess(cmd, returncode=0, stdout="", stderr="")

    with pytest.raises(RepositoryBootstrapError, match="refusing to fall back silently to `main`"):
        bootstrap_repository(
            "github",
            repo_url="https://github.com/Edward2106/lecture-vision-voice.git",
            repo_branch="captions",
            work_dir=tmp_path / "ws_gh",
            runner=fake_ls_remote_missing,
        )


def test_wrong_working_directory_and_secret_safe_import_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, restore_cwd_and_syspath: None
) -> None:
    # Start in an unrelated directory outside any repository
    unrelated_cwd = tmp_path / "unrelated_working_dir"
    unrelated_cwd.mkdir()
    os.chdir(unrelated_cwd)

    valid_tree = _write_minimal_repo_tree(tmp_path / "valid_repo")
    res = activate_repo_root(valid_tree, mode="existing")
    assert res.repo_root == valid_tree.resolve()
    assert Path.cwd().resolve() == valid_tree.resolve()
    assert sys.path[0] == str(valid_tree.resolve())

    # Broken local Python module (`pipeline/cli.py` syntax/import error) reports diagnostics
    # WITHOUT leaking secret environment variables!
    secret_marker = "TOP_SECRET_CANARY_VALUE_999"
    monkeypatch.setenv("GEMINI_API_KEY", secret_marker)
    broken_tree = _write_minimal_repo_tree(tmp_path / "broken_repo")
    (broken_tree / "pipeline" / "cli.py").write_text(
        "import nonexistent_lecturesight_submodule_xyz\n",
        encoding="utf-8",
    )
    with pytest.raises(RepositoryBootstrapError) as exc_info:
        activate_repo_root(broken_tree)
    msg = str(exc_info.value)
    assert "Import smoke test" in msg
    assert "nonexistent_lecturesight_submodule_xyz" in msg
    assert secret_marker not in msg


def test_source_archive_validation_and_zip_slip_rejection(
    tmp_path: Path, restore_cwd_and_syspath: None
) -> None:
    base_entries = {
        "lecture-vision-voice/pipeline/__init__.py": b"",
        "lecture-vision-voice/pipeline/cli.py": b"def main(argv=None):\n    return 0\n",
        "lecture-vision-voice/pipeline/requirements.txt": b"PyYAML==6.0.2\n",
        "lecture-vision-voice/pipeline/configs/default.yaml": b"seed: 42\n",
        "lecture-vision-voice/.env.example": b"GEMINI_API_KEY=\n",
        # Bloated/git entries if manually zipped -> must be safely skipped
        "lecture-vision-voice/.git/config": b"[core]\n",
        "lecture-vision-voice/node_modules/pkg/index.js": b"module.exports = {};\n",
    }
    good_zip = _make_zip_from_entries(tmp_path / "good.zip", base_entries)
    root, skipped = extract_source_archive_safely(good_zip, tmp_path / "extracted_good")
    assert (root / "pipeline" / "cli.py").is_file()
    assert (root / ".env.example").is_file()
    assert not (root / ".git").exists()
    assert not (root / "node_modules").exists()
    assert len(skipped) == 2

    # Zip-Slip (`..`) must be rejected before writing anything
    traversal_zip = _make_zip_from_entries(
        tmp_path / "traversal.zip",
        {**base_entries, "../escaped.py": b"evil"},
    )
    with pytest.raises(UnsafeArchivePathError, match="parent-traversal"):
        extract_source_archive_safely(traversal_zip, tmp_path / "out_trav")

    # Absolute path must be rejected
    abs_zip = _make_zip_from_entries(
        tmp_path / "abs.zip",
        {**base_entries, "/etc/passwd": b"evil"},
    )
    with pytest.raises(UnsafeArchivePathError, match="absolute"):
        extract_source_archive_safely(abs_zip, tmp_path / "out_abs")

    # POSIX symlink inside ZIP must be rejected
    sym_zip = tmp_path / "symlink.zip"
    with zipfile.ZipFile(sym_zip, "w") as zf:
        for k, v in base_entries.items():
            zf.writestr(k, v)
        s_info = zipfile.ZipInfo("lecture-vision-voice/link_out")
        s_info.external_attr = 0o120777 << 16  # S_IFLNK
        zf.writestr(s_info, "/etc/shadow")
    with pytest.raises(UnsafeArchivePathError, match="symbolic link"):
        extract_source_archive_safely(sym_zip, tmp_path / "out_sym")

    # Secret `.env` file inside ZIP must be rejected
    env_zip = _make_zip_from_entries(
        tmp_path / "secret_env.zip",
        {**base_entries, "lecture-vision-voice/.env": b"GEMINI_API_KEY=secret"},
    )
    with pytest.raises(UnsafeArchivePathError, match="secret environment file"):
        extract_source_archive_safely(env_zip, tmp_path / "out_env")


def test_idempotent_github_mode_and_notebook_step2_cell_execution(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, restore_cwd_and_syspath: None
) -> None:
    expected_sha = "0ec04a41234567890abcdef1234567890abcdef1"
    commands_seen: list[list[str]] = []

    def fake_git_runner(cmd: list[str]) -> subprocess.CompletedProcess[str]:
        commands_seen.append(cmd)
        if cmd[:3] == ["git", "ls-remote", "--heads"]:
            branch = cmd[4]
            assert branch == "captions", "Must explicitly query requested branch, never default main!"
            return subprocess.CompletedProcess(
                cmd, returncode=0, stdout=f"{expected_sha}\trefs/heads/captions\n", stderr=""
            )
        if cmd[:2] == ["git", "clone"]:
            assert "--branch" in cmd and "captions" in cmd
            dest = Path(cmd[-1])
            (dest / ".git").mkdir(parents=True, exist_ok=True)
            _write_minimal_repo_tree(dest)
            (dest / "pipeline" / "colab_runtime.py").write_text("# TEST FIXTURE stub\n", encoding="utf-8")
            return subprocess.CompletedProcess(cmd, returncode=0, stdout="", stderr="")
        if "rev-parse" in cmd and "--abbrev-ref" in cmd:
            return subprocess.CompletedProcess(cmd, returncode=0, stdout="captions\n", stderr="")
        if "rev-parse" in cmd:
            return subprocess.CompletedProcess(cmd, returncode=0, stdout=f"{expected_sha}\n", stderr="")
        # `remote set-url`, `fetch`, `checkout -B` on idempotent second execution
        return subprocess.CompletedProcess(cmd, returncode=0, stdout="", stderr="")

    ws = tmp_path / "colab_ws"
    # Run 1 (fresh clone path)
    r1 = bootstrap_repository(
        "github",
        repo_url="https://github.com/Edward2106/lecture-vision-voice.git",
        repo_branch="captions",
        work_dir=ws,
        runner=fake_git_runner,
    )
    assert r1.git_branch == "captions"
    assert r1.git_commit == expected_sha
    assert any(c[:2] == ["git", "clone"] for c in commands_seen)

    # Run 2 (idempotent re-execution when `repo_github/.git` already exists -> uses `fetch` + `checkout -B`!)
    commands_seen.clear()
    r2 = bootstrap_repository(
        "github",
        repo_url="https://github.com/Edward2106/lecture-vision-voice.git",
        repo_branch="captions",
        work_dir=ws,
        runner=fake_git_runner,
    )
    assert r2.repo_root == r1.repo_root
    assert r2.git_commit == expected_sha
    assert not any(c[:2] == ["git", "clone"] for c in commands_seen)
    assert any("fetch" in c for c in commands_seen)
    assert sys.path.count(str(r2.repo_root)) == 1

    # Execute actual Notebook Step 2 code cell TWICE from an empty `/content`-like working dir
    # using Mode B (`upload_zip`) to prove real cell execution & idempotency!
    src_zip = _make_zip_from_entries(
        tmp_path / "lecturesight-src.zip",
        {
            "eval/__init__.py": b"",
            "pipeline/__init__.py": b"",
            "pipeline/cli.py": b"def main(argv=None):\n    return 0\n",
            "pipeline/colab_runtime.py": b"# TEST FIXTURE stub\n",
            "pipeline/requirements.txt": b"PyYAML==6.0.2\n",
            "pipeline/configs/default.yaml": b"seed: 42\n",
        },
    )
    nb = json.loads((REPO_ROOT / "notebooks" / "build_pack_colab.ipynb").read_text(encoding="utf-8"))
    code_cells = ["".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "code"]
    step2_code = code_cells[1]

    bare_dir = tmp_path / "bare_start"
    bare_dir.mkdir()
    os.chdir(bare_dir)
    monkeypatch.delenv("LECTURESIGHT_SOURCE_MODE", raising=False)
    monkeypatch.setenv("LECTURESIGHT_ARCHIVE_PATH", str(src_zip))
    monkeypatch.setenv("LECTURESIGHT_COLAB_WORKDIR", str(tmp_path / "nb_ws"))

    ns: dict[str, object] = {"_STEP_1_RUNTIME_OK": True}
    exec(compile(step2_code, "notebook_step2", "exec"), ns)
    assert ns["_STEP_2_REPO_OK"] is True
    # Re-run Step 2 in the exact same namespace to prove cell idempotency!
    exec(compile(step2_code, "notebook_step2_rerun", "exec"), ns)
    assert ns["_STEP_2_REPO_OK"] is True


def test_input_video_validation_preflight_and_pack_verification(tmp_path: Path) -> None:
    # 1. Missing video
    with pytest.raises(VideoValidationError, match="does not exist"):
        validate_input_video(tmp_path / "missing_lecture.mp4")

    # 2. Empty (0-byte) video
    empty_vid = tmp_path / "empty.mp4"
    empty_vid.write_bytes(b"")
    with pytest.raises(VideoValidationError, match="empty"):
        validate_input_video(empty_vid)

    # 3. Unsupported extension
    bad_ext = tmp_path / "notes.txt"
    bad_ext.write_text("not a video", encoding="utf-8")
    with pytest.raises(VideoValidationError, match="Unsupported video file extension"):
        validate_input_video(bad_ext)

    fake_which = lambda name: f"/usr/bin/{name}"  # noqa: E731

    # 4. Video without audio stream -> rejected when require_audio=True
    valid_mp4 = tmp_path / "lecture.mp4"
    valid_mp4.write_bytes(b"\x00" * 4096)

    def probe_video_only(cmd: list[str]) -> subprocess.CompletedProcess[str]:
        body = {
            "format": {"format_name": "mov,mp4", "duration": "45.5"},
            "streams": [{"codec_type": "video", "codec_name": "h264", "width": 1280, "height": 720}],
        }
        return subprocess.CompletedProcess(cmd, returncode=0, stdout=json.dumps(body), stderr="")

    with pytest.raises(VideoValidationError, match="no audio stream"):
        validate_input_video(valid_mp4, require_audio=True, which_fn=fake_which, runner=probe_video_only)

    # 5. Valid video + audio stream -> returns full VideoProbeInfo
    def probe_ok(cmd: list[str]) -> subprocess.CompletedProcess[str]:
        body = {
            "format": {"format_name": "mov,mp4", "duration": "62.4"},
            "streams": [
                {"codec_type": "video", "codec_name": "h264", "width": 1920, "height": 1080},
                {"codec_type": "audio", "codec_name": "aac", "sample_rate": "44100", "channels": 2},
            ],
        }
        return subprocess.CompletedProcess(cmd, returncode=0, stdout=json.dumps(body), stderr="")

    vinfo = validate_input_video(valid_mp4, which_fn=fake_which, runner=probe_ok)
    assert isinstance(vinfo, VideoProbeInfo)
    assert vinfo.duration_s == 62.4
    assert vinfo.width == 1920 and vinfo.audio_codec == "aac"

    # 6. Preflight protects `demo-mock` from overwrite and checks missing requirements.txt
    cfg = PipelineConfig()
    cfg.llm.provider = "heuristic"
    cfg.tts.engine = "none"
    with pytest.raises(PreflightCheckError, match="demo-mock"):
        run_build_preflight(
            cfg,
            video_info=vinfo,
            out_dir=tmp_path / "demo-mock",
            pack_id="demo-mock",
            which_fn=fake_which,
            check_ml_imports=False,
        )

    report = run_build_preflight(
        cfg,
        video_info=vinfo,
        out_dir=tmp_path / "packs_out" / "lec-01",
        pack_id="lec-01",
        repo_root=REPO_ROOT,
        which_fn=fake_which,
        check_ml_imports=False,
    )
    assert report.pack_id == "lec-01"

    # 7. Post-build pack validator rejects missing assets and accepts complete schema-valid pack
    bad_pack = tmp_path / "bad_pack"
    bad_pack.mkdir()
    with pytest.raises(PackVerificationError, match="missing manifest.json"):
        validate_built_pack(bad_pack)

    good_pack = tmp_path / "good_pack"
    (good_pack / "slides").mkdir(parents=True)
    (good_pack / "slides" / "slide_001.jpg").write_bytes(b"\xff\xd8\xff\xd9")
    vtt_content = "WEBVTT\n\n1\n00:00:00.000 --> 00:00:03.000\nWelcome to OLS.\n"
    (good_pack / "captions.vtt").write_text(vtt_content, encoding="utf-8")
    vtt_bytes = (good_pack / "captions.vtt").stat().st_size
    manifest = {
        "lecture": {
            "id": "good-pack",
            "title": "TEST FIXTURE Pack",
            "lang": "en",
            "duration_s": 30.0,
            "license": "CC BY 4.0 (TEST FIXTURE)",
            "mock": False,
        },
        "files": {"video": "video.mp4", "captions": "captions.vtt"},
        "sizes": {"captions_bytes": vtt_bytes},
        "descriptions": [],
        "slides": [{"t": 0.0, "thumb": "slides/slide_001.jpg", "ocr_text": "OLS"}],
        "transcript_segments": [
            {"start": 0.0, "end": 3.0, "slide_index": 0, "highlighted_terms": ["OLS"]}
        ],
    }
    (good_pack / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    validated = validate_built_pack(good_pack, repo_root=REPO_ROOT, allow_mock=False)
    assert validated.pack_id == "good-pack"
    assert validated.n_cues == 1 and validated.n_slides == 1 and validated.n_transcript_segments == 1


def test_notebook_12_step_order_prerequisites_hygiene_and_eval_refusals(tmp_path: Path) -> None:
    nb_path = REPO_ROOT / "notebooks" / "build_pack_colab.ipynb"
    assert strip_and_validate_notebook(nb_path, check_only=True) is True

    raw_text = nb_path.read_text(encoding="utf-8")
    # Confirm old broken assumption `VIDEO_PATH = "data/raw/sample_lecture.mp4"` is gone
    assert 'VIDEO_PATH = "data/raw/sample_lecture.mp4"' not in raw_text
    # Confirm `--publish` is off by default (`PUBLISH_REVIEWED_EVIDENCE = False`)
    assert "PUBLISH_REVIEWED_EVIDENCE = False" in raw_text

    nb = json.loads(raw_text)
    cells = nb["cells"]
    # Intro markdown + 12 (Markdown + Code) step pairs = 25 cells
    assert len(cells) == 25
    assert cells[0]["cell_type"] == "markdown"

    code_cells: list[str] = []
    for step_num in range(1, 13):
        md_c = cells[2 * step_num - 1]
        code_c = cells[2 * step_num]
        assert md_c["cell_type"] == "markdown", f"Step {step_num} missing adjacent Markdown cell"
        assert code_c["cell_type"] == "code", f"Step {step_num} missing code cell"
        md_src = "".join(md_c["source"])
        code_src = "".join(code_c["source"])
        assert f"## Step {step_num} " in md_src
        assert "Prerequisites:" in md_src
        ast.parse(code_src)
        code_cells.append(code_src)

    # Verify Steps 2..12 fail early with RuntimeError when run out of order (empty namespace)
    for idx in range(1, 12):
        with pytest.raises(RuntimeError, match="Prerequisite missing"):
            exec(compile(code_cells[idx], f"step_{idx + 1}", "exec"), {})

    # Verify both evaluation runners refuse cleanly when human reference data is missing
    with pytest.raises(EmptyGoldSetError):
        run_evaluation(gold_dir=REPO_ROOT / "eval" / "gold", results_root=tmp_path / "ev_out")
    with pytest.raises(MissingReferenceTranscriptError):
        run_caption_evaluation(gold_dir=REPO_ROOT / "eval" / "gold", results_root=tmp_path / "cap_out")

    # Verify T4 memory release helper calls `.unload()` on stage providers
    unloaded: list[str] = []

    class _DummyModelHolder:
        def unload(self) -> None:
            unloaded.append("unloaded")

    release_device_memory(_DummyModelHolder(), None)
    assert unloaded == ["unloaded"]
