"""Deterministic SHA-256 disk cache for ASR transcripts and LLM/VLM calls."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: str | Path, chunk_size: int = 1024 * 1024) -> str:
    h = hashlib.sha256()
    with Path(path).open("rb") as fh:
        while True:
            chunk = fh.read(chunk_size)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def stable_json_hash(payload: Any) -> str:
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return sha256_bytes(canonical.encode("utf-8"))


class DiskCache:
    """Simple JSON disk cache segmented by namespace and SHA-256 key."""

    def __init__(self, root_dir: str | Path, enabled: bool = True) -> None:
        self.root_dir = Path(root_dir)
        self.enabled = enabled

    def _entry_path(self, namespace: str, key: str) -> Path:
        safe_ns = "".join(ch for ch in namespace if ch.isalnum() or ch in ("-", "_")) or "default"
        return self.root_dir / safe_ns / f"{key}.json"

    def get(self, namespace: str, key: str) -> Any | None:
        if not self.enabled:
            return None
        path = self._entry_path(namespace, key)
        if not path.is_file():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def set(self, namespace: str, key: str, value: Any) -> Path | None:
        if not self.enabled:
            return None
        path = self._entry_path(namespace, key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        return path
