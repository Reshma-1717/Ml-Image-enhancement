"""Safe filesystem persistence for uploads, enhanced outputs, thumbnails, and batch ZIPs."""
from __future__ import annotations

import re
import uuid
import zipfile
from pathlib import Path

from ..core.config import BATCH_DIR, OUTPUT_DIR, THUMB_DIR, UPLOAD_DIR, ensure_directories

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(filename: str, fallback: str = "image.png") -> str:
    base = Path(filename or fallback).name.strip()
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    return cleaned[:120] if cleaned else fallback


def new_id(prefix: str = "") -> str:
    token = uuid.uuid4().hex[:16]
    return f"{prefix}{token}" if prefix else token


def save_original(image_id: str, data: bytes, ext: str) -> Path:
    ensure_directories()
    safe_ext = "jpg" if ext.lower() in ("jpg", "jpeg") else ext.lower()
    path = UPLOAD_DIR / f"{image_id}_orig.{safe_ext}"
    path.write_bytes(data)
    return path


def save_enhanced(image_id: str, data: bytes, ext: str) -> Path:
    ensure_directories()
    safe_ext = ext.lower()
    path = OUTPUT_DIR / f"{image_id}_enh.{safe_ext}"
    path.write_bytes(data)
    return path


def save_thumbnail(image_id: str, data: bytes, is_alpha: bool = False) -> Path:
    ensure_directories()
    ext = "png" if is_alpha else "webp"
    path = THUMB_DIR / f"{image_id}_thumb.{ext}"
    path.write_bytes(data)
    return path


def build_batch_zip(batch_id: str, entries: list[tuple[str, bytes]]) -> Path:
    ensure_directories()
    zip_path = BATCH_DIR / f"{batch_id}.zip"
    used_names: set[str] = set()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for raw_name, content in entries:
            name = sanitize_filename(raw_name, "enhanced.png")
            stem, dot, ext = name.rpartition(".")
            if not dot:
                stem, ext = name, "png"
            candidate = f"{stem}.{ext}"
            idx = 2
            while candidate in used_names:
                candidate = f"{stem}_{idx}.{ext}"
                idx += 1
            used_names.add(candidate)
            zf.writestr(candidate, content)
    return zip_path


def remove_file_if_exists(path_str: str | None) -> None:
    if not path_str:
        return
    try:
        p = Path(path_str)
        if p.exists() and p.is_file():
            p.unlink()
    except OSError:
        pass
