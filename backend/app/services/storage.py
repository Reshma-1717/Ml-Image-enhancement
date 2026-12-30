
"""
storage.py — Safe, persistent file storage for Lumina Studio.

This module owns filesystem operations for:
- Original uploaded images.
- Enhanced image outputs.
- Image thumbnails.
- Batch ZIP downloads.

Files are written atomically: data is first written to a temporary file
in the destination directory and then renamed into place. This prevents
partially written files from being treated as completed uploads.

The configured storage directories can point to a local folder during
development or a persistent mounted disk in production.
"""

from __future__ import annotations

import logging
import os
import re
import uuid
import zipfile

from pathlib import Path, PurePosixPath

from ..core.config import (
    BATCH_DIR,
    OUTPUT_DIR,
    THUMB_DIR,
    UPLOAD_DIR,
    ensure_directories,
)


logger = logging.getLogger(__name__)

# Only allow simple, safe characters in generated IDs and filenames.
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")

# File formats supported by the image-processing service.
_ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}


def sanitize_filename(
    filename: str,
    fallback: str = "image.png",
) -> str:
    """
    Convert an uploaded filename into a safe, portable filename.

    Directory components, control characters and unsupported symbols
    are removed. The original filename is never used as a filesystem
    directory path.
    """
    raw_name = str(filename or "").replace("\\", "/").split("/")[-1]
    cleaned = _SAFE_NAME_RE.sub("_", raw_name).strip("._-")

    if not cleaned:
        cleaned = fallback

    # Keep filenames manageable and preserve their extension.
    stem = Path(cleaned).stem[:100].strip("._-")
    suffix = Path(cleaned).suffix.lower()[:12]

    if not stem:
        stem = Path(fallback).stem or "image"

    return f"{stem}{suffix}"


def new_id(prefix: str = "") -> str:
    """
    Create a short, unpredictable identifier for stored resources.

    The prefix makes identifiers easier to recognise in logs and
    database records, for example: img_a1b2c3...
    """
    safe_prefix = _SAFE_NAME_RE.sub("", str(prefix or ""))[:20]
    return f"{safe_prefix}{uuid.uuid4().hex[:24]}"


def _validate_resource_id(resource_id: str) -> str:
    """Reject IDs that could escape their assigned storage directory."""
    value = str(resource_id or "")

    if not _SAFE_ID_RE.fullmatch(value):
        raise ValueError("Invalid storage resource ID.")

    return value


def _validate_extension(ext: str) -> str:
    """Normalize and validate an image file extension."""
    value = str(ext or "").lower().strip().lstrip(".")

    if value == "jpg":
        value = "jpeg"

    if value not in _ALLOWED_EXTENSIONS:
        raise ValueError("Unsupported image file extension.")

    return value


def _directory_path(directory: str | Path) -> Path:
    """Resolve a configured storage directory and ensure it exists."""
    path = Path(directory).expanduser().resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def _write_bytes_atomic(destination: Path, data: bytes) -> Path:
    """
    Write bytes safely without exposing an incomplete destination file.

    The temporary file is created in the destination directory so that
    os.replace() operates on the same filesystem.
    """
    if not isinstance(data, bytes):
        raise TypeError("Storage data must be bytes.")

    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = destination.with_name(
        f".{destination.name}.{uuid.uuid4().hex}.tmp"
    )

    try:
        with temporary_path.open("xb") as file_handle:
            file_handle.write(data)
            file_handle.flush()
            os.fsync(file_handle.fileno())

        os.replace(temporary_path, destination)
        return destination

    except Exception:
        try:
            temporary_path.unlink(missing_ok=True)
        except OSError:
            logger.exception(
                "Could not remove incomplete temporary file: %s",
                temporary_path,
            )
        raise


def save_original(image_id: str, data: bytes, ext: str) -> Path:
    """Save the uploaded original image and return its absolute path."""
    ensure_directories()

    safe_id = _validate_resource_id(image_id)
    safe_ext = _validate_extension(ext)

    destination = _directory_path(UPLOAD_DIR) / f"{safe_id}.{safe_ext}"
    return _write_bytes_atomic(destination, data)


def save_enhanced(image_id: str, data: bytes, ext: str) -> Path:
    """Save the enhanced image output and return its absolute path."""
    ensure_directories()

    safe_id = _validate_resource_id(image_id)
    safe_ext = _validate_extension(ext)

    destination = _directory_path(OUTPUT_DIR) / f"{safe_id}.{safe_ext}"
    return _write_bytes_atomic(destination, data)


def save_thumbnail(
    image_id: str,
    data: bytes,
    is_alpha: bool = False,
) -> Path:
    """
    Save a thumbnail using PNG for transparency or WebP otherwise.

    The extension is selected from the actual thumbnail encoding
    expected by the existing image-processing pipeline.
    """
    ensure_directories()

    safe_id = _validate_resource_id(image_id)
    extension = "png" if is_alpha else "webp"

    destination = _directory_path(THUMB_DIR) / f"{safe_id}.{extension}"
    return _write_bytes_atomic(destination, data)


def build_batch_zip(
    batch_id: str,
    entries: list[tuple[str, bytes]],
) -> Path:
    """
    Create a ZIP archive containing completed batch image outputs.

    Each entry contains a suggested filename and its image bytes.
    Duplicate filenames are renamed instead of overwriting one another.
    """
    ensure_directories()

    safe_batch_id = _validate_resource_id(batch_id)
    destination = _directory_path(BATCH_DIR) / f"{safe_batch_id}.zip"
    temporary_path = destination.with_name(
        f".{destination.name}.{uuid.uuid4().hex}.tmp"
    )

    used_names: set[str] = set()

    try:
        with zipfile.ZipFile(
            temporary_path,
            mode="w",
            compression=zipfile.ZIP_DEFLATED,
            compresslevel=6,
        ) as archive:
            for index, entry in enumerate(entries, start=1):
                if not isinstance(entry, tuple) or len(entry) != 2:
                    raise ValueError("Invalid batch ZIP entry.")

                filename, image_bytes = entry

                if not isinstance(image_bytes, bytes):
                    raise TypeError("Batch image data must be bytes.")

                # Strip directory components so ZIP entries cannot
                # create unexpected paths when extracted.
                safe_filename = sanitize_filename(
                    str(filename).replace("\\", "/").split("/")[-1],
                    fallback=f"image_{index}.webp",
                )

                original_path = PurePosixPath(safe_filename)
                stem = original_path.stem or f"image_{index}"
                suffix = original_path.suffix

                candidate = safe_filename
                duplicate_number = 1

                while candidate.casefold() in used_names:
                    candidate = f"{stem}_{duplicate_number}{suffix}"
                    duplicate_number += 1

                used_names.add(candidate.casefold())
                archive.writestr(candidate, image_bytes)

        os.replace(temporary_path, destination)
        return destination

    except Exception:
        try:
            temporary_path.unlink(missing_ok=True)
        except OSError:
            logger.exception(
                "Could not remove incomplete batch archive: %s",
                temporary_path,
            )
        raise


def remove_file_if_exists(path_str: str | None) -> None:
    """
    Remove a stored file only when it belongs to a configured storage area.

    This prevents database values or malformed paths from being used
    to delete unrelated files elsewhere on the server.
    """
    if not path_str:
        return

    try:
        candidate = Path(path_str).expanduser().resolve()

        allowed_directories = (
            _directory_path(UPLOAD_DIR),
            _directory_path(OUTPUT_DIR),
            _directory_path(THUMB_DIR),
            _directory_path(BATCH_DIR),
        )

        is_managed_file = any(
            candidate != directory and directory in candidate.parents
            for directory in allowed_directories
        )

        if not is_managed_file:
            logger.warning(
                "Skipped deletion of a path outside Lumina storage: %s",
                candidate,
            )
            return

        if candidate.is_file():
            candidate.unlink()
        elif candidate.exists():
            logger.warning(
                "Skipped deletion because the storage path is not a file: %s",
                candidate,
            )

    except OSError:
        # A failed cleanup should be visible in logs for later diagnosis.
        logger.exception("Could not remove stored file: %s", path_str)
