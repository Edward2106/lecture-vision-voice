"""Utility to strip cell outputs and execution counts from Jupyter notebooks and verify
clean nbformat v4 JSON hygiene before committing.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


def strip_and_validate_notebook(path: str | Path, *, check_only: bool = False) -> bool:
    """Strips outputs/execution_count (unless `check_only=True`) and validates nbformat v4 structure.
    Returns True if clean, False if dirty in `check_only` mode.
    """
    nb_path = Path(path)
    data: dict[str, Any] = json.loads(nb_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("nbformat") != 4 or not isinstance(data.get("cells"), list):
        raise ValueError(f"{nb_path}: not a valid nbformat v4 Jupyter notebook.")

    dirty = False
    for cell in data["cells"]:
        if cell.get("cell_type") == "code":
            if cell.get("outputs"):
                dirty = True
                if not check_only:
                    cell["outputs"] = []
            if cell.get("execution_count") is not None:
                dirty = True
                if not check_only:
                    cell["execution_count"] = None

    if check_only:
        return not dirty

    if dirty:
        nb_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Strip outputs and execution counts from .ipynb files.")
    parser.add_argument("notebooks", nargs="+", help="Notebook path(s)")
    parser.add_argument("--check", action="store_true", help="Fail if any notebook has outputs or execution counts")
    args = parser.parse_args(argv)

    all_clean = True
    for nb in args.notebooks:
        clean = strip_and_validate_notebook(nb, check_only=args.check)
        if not clean:
            print(f"DIRTY NOTEBOOK (has outputs or execution_count): {nb}")
            all_clean = False
    return 0 if all_clean else 1


if __name__ == "__main__":
    raise SystemExit(main())
