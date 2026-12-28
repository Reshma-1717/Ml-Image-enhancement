"""SQLite database schema, connection helper, and initial seed data."""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from .config import DB_PATH, ensure_directories
from .security import hash_password


DEFAULT_SETTINGS: dict[str, str] = {
    "max_upload_size_mb": "20",
    "max_batch_size": "20",
    "max_upscale_factor": "4",
    "max_output_pixels": "36000000",
    "allowed_formats": "jpg,jpeg,png,webp",
    "ai_enhance_enabled": "true",
    "upscaling_enabled": "true",
    "bg_removal_enabled": "true",
    "history_retention_days": "90",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    ensure_directories()
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    ensure_directories()
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                is_active INTEGER NOT NULL DEFAULT 1,
                bio TEXT NOT NULL DEFAULT '',
                default_format TEXT NOT NULL DEFAULT 'png',
                default_quality INTEGER NOT NULL DEFAULT 92,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS revoked_tokens (
                jti TEXT PRIMARY KEY,
                expires_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS password_resets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                email TEXT NOT NULL,
                otp_hash TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                used INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS images (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                original_filename TEXT NOT NULL,
                original_format TEXT NOT NULL,
                original_path TEXT NOT NULL,
                enhanced_path TEXT NOT NULL,
                thumb_path TEXT NOT NULL,
                original_width INTEGER NOT NULL,
                original_height INTEGER NOT NULL,
                enhanced_width INTEGER NOT NULL,
                enhanced_height INTEGER NOT NULL,
                original_size INTEGER NOT NULL,
                enhanced_size INTEGER NOT NULL,
                has_alpha INTEGER NOT NULL DEFAULT 0,
                operations_json TEXT NOT NULL DEFAULT '{}',
                enhanced_count INTEGER NOT NULL DEFAULT 0,
                last_processing_ms REAL NOT NULL DEFAULT 0,
                source_type TEXT NOT NULL DEFAULT 'single',
                batch_id TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS batches (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                status TEXT NOT NULL,
                settings_json TEXT NOT NULL,
                total_count INTEGER NOT NULL,
                completed_count INTEGER NOT NULL,
                failed_count INTEGER NOT NULL,
                total_ms REAL NOT NULL DEFAULT 0,
                archive_path TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                action TEXT NOT NULL,
                resource_id TEXT,
                status TEXT NOT NULL,
                duration_ms REAL NOT NULL DEFAULT 0,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )

        now = utc_now()
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)",
                (k, v, now),
            )

        # Seed default admin and demo user if not present
        admin_exists = conn.execute("SELECT id FROM users WHERE email = ?", ("admin@lumina.local",)).fetchone()
        if not admin_exists:
            conn.execute(
                """
                INSERT INTO users (full_name, email, password_hash, role, is_active, bio, default_format, default_quality, created_at, updated_at)
                VALUES (?, ?, ?, 'admin', 1, ?, 'png', 95, ?, ?)
                """,
                ("Platform Admin", "admin@lumina.local", hash_password("Admin@12345"), "System administrator account.", now, now),
            )

        demo_exists = conn.execute("SELECT id FROM users WHERE email = ?", ("demo@lumina.local",)).fetchone()
        if not demo_exists:
            conn.execute(
                """
                INSERT INTO users (full_name, email, password_hash, role, is_active, bio, default_format, default_quality, created_at, updated_at)
                VALUES (?, ?, ?, 'user', 1, ?, 'png', 92, ?, ?)
                """,
                ("Demo Creator", "demo@lumina.local", hash_password("Demo@12345"), "Exploring AI & classical image enhancement.", now, now),
            )


def get_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
    raw = {row["key"]: row["value"] for row in rows}
    return {
        "max_upload_size_mb": int(raw.get("max_upload_size_mb", "20")),
        "max_batch_size": int(raw.get("max_batch_size", "20")),
        "max_upscale_factor": int(raw.get("max_upscale_factor", "4")),
        "max_output_pixels": int(raw.get("max_output_pixels", "36000000")),
        "allowed_formats": [s.strip().lower() for s in raw.get("allowed_formats", "jpg,jpeg,png,webp").split(",") if s.strip()],
        "ai_enhance_enabled": raw.get("ai_enhance_enabled", "true").lower() == "true",
        "upscaling_enabled": raw.get("upscaling_enabled", "true").lower() == "true",
        "bg_removal_enabled": raw.get("bg_removal_enabled", "true").lower() == "true",
        "history_retention_days": int(raw.get("history_retention_days", "90")),
    }


def log_activity(
    conn: sqlite3.Connection,
    user_id: int | None,
    action: str,
    status: str = "success",
    resource_id: str | None = None,
    duration_ms: float = 0.0,
    details: dict[str, Any] | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO activity_logs (user_id, action, resource_id, status, duration_ms, details_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (user_id, action, resource_id, status, round(duration_ms, 2), json.dumps(details or {}), utc_now()),
    )
