"""Core application configuration and paths."""
from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[3]
BACKEND_DIR = BASE_DIR / "backend"
FRONTEND_DIR = BASE_DIR / "frontend"
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", str(BASE_DIR / "storage")))
UPLOAD_DIR = STORAGE_DIR / "uploads"
OUTPUT_DIR = STORAGE_DIR / "outputs"
THUMB_DIR = STORAGE_DIR / "thumbs"
BATCH_DIR = STORAGE_DIR / "batches"
DB_PATH = Path(os.getenv("DB_PATH", str(STORAGE_DIR / "app.db")))
SECRET_FILE = STORAGE_DIR / ".secret_key"

ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}
FORMAT_TO_MIME = {
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
}
FORMAT_TO_PIL = {
    "jpg": "JPEG",
    "jpeg": "JPEG",
    "png": "PNG",
    "webp": "WEBP",
}

ACCESS_TOKEN_TTL_SECONDS = int(os.getenv("ACCESS_TOKEN_TTL_SECONDS", str(60 * 60 * 24 * 7)))


def ensure_directories() -> None:
    for d in (STORAGE_DIR, UPLOAD_DIR, OUTPUT_DIR, THUMB_DIR, BATCH_DIR):
        d.mkdir(parents=True, exist_ok=True)


def get_secret_key() -> str:
    env_secret = os.getenv("APP_SECRET_KEY", "").strip()
    if env_secret:
        return env_secret
    ensure_directories()
    if SECRET_FILE.exists():
        stored = SECRET_FILE.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = secrets.token_hex(32)
    SECRET_FILE.write_text(generated, encoding="utf-8")
    return generated
