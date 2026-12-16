"""TEST FIXTURE suite for Milestone 7: Colab notebook JSON validity, stripped outputs,
and zero secrets / private Drive IDs check.
"""

from __future__ import annotations

import json
from pathlib import Path
import re

from pipeline.strip_notebook import strip_and_validate_notebook


def test_colab_notebook_is_valid_clean_and_secret_free() -> None:
    nb_path = Path("notebooks/build_pack_colab.ipynb")
    assert nb_path.is_file()
    assert strip_and_validate_notebook(nb_path, check_only=True) is True

    raw = nb_path.read_text(encoding="utf-8")
    parsed = json.loads(raw)
    assert parsed["nbformat"] == 4
    assert len(parsed["cells"]) >= 5

    # Ensure zero API key literals or private Google Drive file/folder IDs appear in the notebook
    assert re.search(r"AIza[0-9A-Za-z\-_]{35}", raw) is None
    assert re.search(r"sk-[A-Za-z0-9]{20,}", raw) is None
    assert "drive.google.com/file/d/" not in raw
    assert "drive.google.com/drive/folders/" not in raw
