"""FastAPI backend for the Image Enhancement Application (Lumina Studio)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import os
import secrets
import smtplib
import sqlite3
import time
from email.message import EmailMessage
from email.parser import BytesParser
from email.policy import default as email_default_policy
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .core.config import (
    ALLOWED_EXTENSIONS,
    FORMAT_TO_MIME,
    FRONTEND_DIR,
    STORAGE_DIR,
    ensure_directories,
)
from .core.database import get_db, get_settings, init_db, log_activity, utc_now
from .core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from .services.image_ops import (
    AVAILABLE_FILTERS,
    EnhancementParams,
    encode_image,
    generate_sample_image,
    make_thumbnail,
    process_image,
    validate_and_open_image,
)
from .services.storage import (
    build_batch_zip,
    new_id,
    remove_file_if_exists,
    sanitize_filename,
    save_enhanced,
    save_original,
    save_thumbnail,
)

app = FastAPI(
    title="Image Enhancement Application API",
    description="Web-based platform for classical & AI-assisted image enhancement.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    ensure_directories()
    init_db()


# ---------- Pydantic Schemas ----------

class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: str
    password: str


class GoogleAuthRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    full_name: str = Field(..., min_length=2, max_length=80)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)


class ResetPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    otp: str = Field(..., min_length=6, max_length=6)
    new_password: str = Field(..., min_length=6, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=80)
    bio: str | None = Field(default=None, max_length=300)
    default_format: str | None = None
    default_quality: int | None = Field(default=None, ge=10, le=100)


class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=6, max_length=128)


class JsonUploadRequest(BaseModel):
    filename: str = "upload.png"
    data_url: str


class BatchJsonRequest(BaseModel):
    name: str = "Batch Enhancement"
    image_ids: list[str] = Field(default_factory=list)
    settings: dict[str, Any] = Field(default_factory=dict)
    export_format: str = "png"
    quality: int = 92


class AdminUserUpdateRequest(BaseModel):
    role: str | None = None
    is_active: bool | None = None
    full_name: str | None = None


class AdminSettingsUpdateRequest(BaseModel):
    max_upload_size_mb: int | None = Field(default=None, ge=1, le=100)
    max_batch_size: int | None = Field(default=None, ge=1, le=100)
    max_upscale_factor: int | None = Field(default=None, ge=1, le=4)
    max_output_pixels: int | None = Field(default=None, ge=1_000_000, le=64_000_000)
    allowed_formats: list[str] | None = None
    ai_enhance_enabled: bool | None = None
    upscaling_enabled: bool | None = None
    bg_removal_enabled: bool | None = None
    history_retention_days: int | None = Field(default=None, ge=1, le=3650)


# ---------- Helpers ----------

def _serialize_user(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "full_name": row["full_name"],
        "email": row["email"],
        "role": row["role"],
        "is_active": bool(row["is_active"]),
        "bio": row["bio"],
        "default_format": row["default_format"],
        "default_quality": row["default_quality"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _serialize_image(row: sqlite3.Row) -> dict[str, Any]:
    ops = {}
    try:
        ops = json.loads(row["operations_json"] or "{}")
    except json.JSONDecodeError:
        ops = {}
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "original_filename": row["original_filename"],
        "original_format": row["original_format"],
        "original_width": row["original_width"],
        "original_height": row["original_height"],
        "enhanced_width": row["enhanced_width"],
        "enhanced_height": row["enhanced_height"],
        "original_size": row["original_size"],
        "enhanced_size": row["enhanced_size"],
        "has_alpha": bool(row["has_alpha"]),
        "operations": ops,
        "enhanced_count": row["enhanced_count"],
        "last_processing_ms": row["last_processing_ms"],
        "source_type": row["source_type"],
        "batch_id": row["batch_id"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "original_url": f"/api/v1/images/{row['id']}/file/original",
        "enhanced_url": f"/api/v1/images/{row['id']}/file/enhanced",
        "thumb_url": f"/api/v1/images/{row['id']}/file/thumb",
    }


def _extract_token(authorization: str | None, query_token: str | None = None) -> str:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    if query_token:
        return query_token.strip()
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")


def get_current_user(
    authorization: str | None = Header(default=None),
    token: str | None = Query(default=None),
) -> dict[str, Any]:
    raw_token = _extract_token(authorization, token)
    try:
        payload = decode_access_token(raw_token)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    with get_db() as conn:
        revoked = conn.execute("SELECT 1 FROM revoked_tokens WHERE jti = ?", (payload["jti"],)).fetchone()
        if revoked:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been logged out.")
        row = conn.execute("SELECT * FROM users WHERE id = ?", (int(payload["sub"]),)).fetchone()
        if not row or not row["is_active"]:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account not found or suspended.")
        user = _serialize_user(row)
        user["_jti"] = payload["jti"]
        user["_exp"] = payload["exp"]
        return user


def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator privileges required.")
    return user


def _parse_multipart_files(content_type: str, body: bytes) -> list[tuple[str, bytes]]:
    """Parse multipart/form-data file parts using Python stdlib (no python-multipart needed)."""
    raw_msg = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + body
    msg = BytesParser(policy=email_default_policy).parsebytes(raw_msg)
    files: list[tuple[str, bytes]] = []
    if msg.is_multipart():
        for part in msg.iter_parts():
            filename = part.get_filename()
            if filename:
                payload = part.get_payload(decode=True) or b""
                if payload:
                    files.append((filename, payload))
    return files


def _decode_data_url(data_url: str) -> bytes:
    if "," in data_url and data_url.strip().startswith("data:"):
        _, b64_part = data_url.split(",", 1)
    else:
        b64_part = data_url
    try:
        return base64.b64decode(b64_part)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 image payload.") from exc


def _store_new_image(
    conn: sqlite3.Connection,
    user_id: int,
    filename: str,
    raw_bytes: bytes,
    settings: dict[str, Any],
    source_type: str = "single",
    batch_id: str | None = None,
) -> sqlite3.Row:
    max_mb = int(settings.get("max_upload_size_mb", 20))
    if len(raw_bytes) == 0:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(raw_bytes) > max_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Image exceeds max upload limit of {max_mb} MB.")

    try:
        pil_img, fmt = validate_and_open_image(raw_bytes, settings.get("allowed_formats", list(ALLOWED_EXTENSIONS)))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    image_id = new_id("img_")
    safe_name = sanitize_filename(filename, f"upload.{fmt}")
    ext_for_save = "jpg" if fmt == "jpeg" else fmt
    orig_bytes = encode_image(pil_img, ext_for_save, quality=96, strip_exif=False)
    orig_path = save_original(image_id, orig_bytes, ext_for_save)
    enh_path = save_enhanced(image_id, orig_bytes, ext_for_save)
    has_alpha = pil_img.mode in ("RGBA", "LA")
    thumb_bytes = make_thumbnail(pil_img)
    thumb_path = save_thumbnail(image_id, thumb_bytes, is_alpha=has_alpha)

    now = utc_now()
    w, h = pil_img.size
    conn.execute(
        """
        INSERT INTO images (
            id, user_id, original_filename, original_format, original_path, enhanced_path, thumb_path,
            original_width, original_height, enhanced_width, enhanced_height,
            original_size, enhanced_size, has_alpha, operations_json, enhanced_count,
            last_processing_ms, source_type, batch_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 0, 0, ?, ?, ?, ?)
        """,
        (
            image_id, user_id, safe_name, ext_for_save, str(orig_path), str(enh_path), str(thumb_path),
            w, h, w, h,
            len(orig_bytes), len(orig_bytes), int(has_alpha), source_type, batch_id, now, now,
        ),
    )
    return conn.execute("SELECT * FROM images WHERE id = ?", (image_id,)).fetchone()


def _get_owned_image(conn: sqlite3.Connection, image_id: str, user: dict[str, Any]) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM images WHERE id = ?", (image_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Image not found.")
    if row["user_id"] != user["id"] and user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="You do not have access to this image.")
    return row


def _apply_enhancement_to_row(
    conn: sqlite3.Connection,
    row: sqlite3.Row,
    params: EnhancementParams,
    settings: dict[str, Any],
    user_id: int,
    action_label: str = "image_process",
) -> sqlite3.Row:
    from PIL import Image

    with Image.open(row["original_path"]) as src:
        src.load()
        out_img, duration_ms, has_alpha = process_image(src, params, settings)

    out_fmt = "png" if (has_alpha or params.remove_bg) else row["original_format"]
    if out_fmt not in ("jpg", "jpeg", "png", "webp"):
        out_fmt = "png"
    out_bytes = encode_image(out_img, out_fmt, quality=94, strip_exif=True)
    # Remove old enhanced file if extension changed
    old_enh = Path(row["enhanced_path"])
    enh_path = save_enhanced(row["id"], out_bytes, out_fmt)
    if old_enh != enh_path:
        remove_file_if_exists(str(old_enh))

    old_thumb = Path(row["thumb_path"])
    thumb_bytes = make_thumbnail(out_img)
    thumb_path = save_thumbnail(row["id"], thumb_bytes, is_alpha=has_alpha)
    if old_thumb != thumb_path:
        remove_file_if_exists(str(old_thumb))

    now = utc_now()
    conn.execute(
        """
        UPDATE images
        SET enhanced_path = ?, thumb_path = ?, enhanced_width = ?, enhanced_height = ?,
            enhanced_size = ?, has_alpha = ?, operations_json = ?,
            enhanced_count = enhanced_count + 1, last_processing_ms = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            str(enh_path), str(thumb_path), out_img.size[0], out_img.size[1],
            len(out_bytes), int(has_alpha), json.dumps(params.to_dict()),
            duration_ms, now, row["id"],
        ),
    )
    log_activity(
        conn,
        user_id=user_id,
        action=action_label,
        resource_id=row["id"],
        status="success",
        duration_ms=duration_ms,
        details={
            "ai_enhance": params.ai_enhance,
            "upscale_factor": params.upscale_factor,
            "remove_bg": params.remove_bg,
            "filter": params.filter_name,
            "output_size": f"{out_img.size[0]}x{out_img.size[1]}",
        },
    )
    return conn.execute("SELECT * FROM images WHERE id = ?", (row["id"],)).fetchone()


def _dir_size_bytes(directory: Path) -> int:
    total = 0
    if not directory.exists():
        return 0
    for p in directory.rglob("*"):
        if p.is_file() and p.name != "app.db" and p.name != ".secret_key":
            try:
                total += p.stat().st_size
            except OSError:
                pass
    return total


# ---------- Health & Metadata ----------

@app.get("/api/v1/health")
def health() -> dict[str, Any]:
    with get_db() as conn:
        settings = get_settings(conn)
    return {
        "status": "ok",
        "service": "Image Enhancement Application",
        "filters": sorted(AVAILABLE_FILTERS),
        "allowed_formats": settings["allowed_formats"],
        "features": {
            "ai_enhance_enabled": settings["ai_enhance_enabled"],
            "upscaling_enabled": settings["upscaling_enabled"],
            "bg_removal_enabled": settings["bg_removal_enabled"],
            "max_upload_size_mb": settings["max_upload_size_mb"],
            "max_batch_size": settings["max_batch_size"],
            "max_upscale_factor": settings["max_upscale_factor"],
        },
    }


# ---------- Auth Endpoints ----------

@app.post("/api/v1/auth/register", status_code=201)
def register(payload: RegisterRequest) -> dict[str, Any]:
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    with get_db() as conn:
        exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        now = utc_now()
        cur = conn.execute(
            """
            INSERT INTO users (full_name, email, password_hash, role, is_active, bio, default_format, default_quality, created_at, updated_at)
            VALUES (?, ?, ?, 'user', 1, '', 'png', 92, ?, ?)
            """,
            (payload.full_name.strip(), email, hash_password(payload.password), now, now),
        )
        user_id = cur.lastrowid
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        token, _, exp = create_access_token(user_id, "user", email)
        log_activity(conn, user_id, "auth_register", "success", str(user_id))
        return {"access_token": token, "token_type": "bearer", "expires_at": exp, "user": _serialize_user(row)}


@app.post("/api/v1/auth/login")
def login(payload: LoginRequest) -> dict[str, Any]:
    email = payload.email.strip().lower()
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            log_activity(conn, row["id"] if row else None, "auth_login", "failed", details={"email": email})
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        if not row["is_active"]:
            raise HTTPException(status_code=403, detail="This account has been suspended by an administrator.")
        token, _, exp = create_access_token(row["id"], row["role"], row["email"])
        log_activity(conn, row["id"], "auth_login", "success", str(row["id"]))
        return {"access_token": token, "token_type": "bearer", "expires_at": exp, "user": _serialize_user(row)}


@app.post("/api/v1/auth/google")
def google_sign_in(payload: GoogleAuthRequest) -> dict[str, Any]:
    """Local Google Sign-In flow (auto-provisions or signs in a user account)."""
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid Google email address.")
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if row:
            if not row["is_active"]:
                raise HTTPException(status_code=403, detail="This account has been suspended by an administrator.")
            user_id = row["id"]
        else:
            now = utc_now()
            random_pw = secrets.token_urlsafe(24)
            cur = conn.execute(
                """
                INSERT INTO users (full_name, email, password_hash, role, is_active, bio, default_format, default_quality, created_at, updated_at)
                VALUES (?, ?, ?, 'user', 1, ?, 'png', 92, ?, ?)
                """,
                (payload.full_name.strip(), email, hash_password(random_pw), "Signed in with Google", now, now),
            )
            user_id = cur.lastrowid
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        token, _, exp = create_access_token(row["id"], row["role"], row["email"])
        log_activity(conn, user_id, "auth_google", "success", str(user_id), details={"email": email})
        return {"access_token": token, "token_type": "bearer", "expires_at": exp, "user": _serialize_user(row)}


def _try_send_otp_email(to_email: str, otp_code: str) -> bool:
    """Send OTP via SMTP when SMTP_HOST/SMTP_USER/SMTP_PASS are configured."""
    host = os.getenv("SMTP_HOST", "").strip()
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASS", "").strip()
    if not (host and user and password):
        return False
    port = int(os.getenv("SMTP_PORT", "587"))
    sender = os.getenv("SMTP_FROM", user)
    msg = EmailMessage()
    msg["Subject"] = "Lumina Studio — Your Password Reset Code"
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(
        f"Your 6-digit password reset verification code is: {otp_code}\n\n"
        f"This code expires in 10 minutes. If you did not request a password reset, you can ignore this email."
    )
    try:
        with smtplib.SMTP(host, port, timeout=10) as smtp:
            smtp.starttls()
            smtp.login(user, password)
            smtp.send_message(msg)
        return True
    except Exception:
        return False


def _hash_otp(email: str, otp_code: str) -> str:
    return hashlib.sha256(f"{email.lower()}:{otp_code}".encode("utf-8")).hexdigest()


@app.post("/api/v1/auth/forgot-password")
def forgot_password(payload: ForgotPasswordRequest) -> dict[str, Any]:
    email = payload.email.strip().lower()
    with get_db() as conn:
        row = conn.execute("SELECT id, email, is_active FROM users WHERE email = ?", (email,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="No account found with that email address.")
        if not row["is_active"]:
            raise HTTPException(status_code=403, detail="This account is suspended. Contact an administrator.")

        # Invalidate previous unused OTPs for this user
        conn.execute("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", (row["id"],))

        otp_code = f"{secrets.randbelow(1_000_000):06d}"
        expires_at = int(time.time()) + 600  # 10 minutes
        conn.execute(
            """
            INSERT INTO password_resets (user_id, email, otp_hash, expires_at, attempts, used, created_at)
            VALUES (?, ?, ?, ?, 0, 0, ?)
            """,
            (row["id"], email, _hash_otp(email, otp_code), expires_at, utc_now()),
        )
        sent_email = _try_send_otp_email(email, otp_code)
        log_activity(conn, row["id"], "auth_forgot_password", "success", str(row["id"]), details={"smtp_sent": sent_email})

    resp: dict[str, Any] = {
        "message": "Verification code sent to your email." if sent_email else "Verification code generated (local real-time mode).",
        "email_sent": sent_email,
        "expires_in_seconds": 600,
    }
    if not sent_email:
        resp["demo_otp"] = otp_code
    return resp


@app.post("/api/v1/auth/reset-password")
def reset_password(payload: ResetPasswordRequest) -> dict[str, Any]:
    email = payload.email.strip().lower()
    otp = payload.otp.strip()
    if not otp.isdigit() or len(otp) != 6:
        raise HTTPException(status_code=400, detail="Enter the 6-digit numeric verification code.")

    with get_db() as conn:
        user_row = conn.execute("SELECT id, email FROM users WHERE email = ?", (email,)).fetchone()
        if not user_row:
            raise HTTPException(status_code=404, detail="Account not found.")
        reset_row = conn.execute(
            "SELECT * FROM password_resets WHERE user_id = ? AND used = 0 ORDER BY id DESC LIMIT 1",
            (user_row["id"],),
        ).fetchone()
        if not reset_row:
            raise HTTPException(status_code=400, detail="No active reset code found. Please request a new code.")
        if int(reset_row["expires_at"]) < int(time.time()):
            conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
            raise HTTPException(status_code=400, detail="Verification code expired. Please request a new one.")
        if int(reset_row["attempts"]) >= 5:
            conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
            raise HTTPException(status_code=429, detail="Too many invalid attempts. Please request a new code.")

        expected = reset_row["otp_hash"]
        actual = _hash_otp(email, otp)
        if not hmac.compare_digest(actual, expected):
            conn.execute("UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?", (reset_row["id"],))
            remaining = max(0, 4 - int(reset_row["attempts"]))
            raise HTTPException(status_code=400, detail=f"Invalid code. {remaining} attempt(s) remaining.")

        conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
        conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (hash_password(payload.new_password), utc_now(), user_row["id"]),
        )
        log_activity(conn, user_row["id"], "auth_password_reset", "success", str(user_row["id"]))

    return {"message": "Password reset successfully! You can now sign in with your new password."}


@app.post("/api/v1/auth/logout")
def logout(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)",
            (user["_jti"], int(user["_exp"])),
        )
        log_activity(conn, user["id"], "auth_logout", "success", str(user["id"]))
    return {"message": "Logged out successfully."}


@app.get("/api/v1/auth/me")
def auth_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    clean = {k: v for k, v in user.items() if not k.startswith("_")}
    return {"user": clean}


# ---------- User Profile Endpoints ----------

@app.get("/api/v1/users/me")
def get_profile(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        img_stats = conn.execute(
            "SELECT COUNT(*) AS count, COALESCE(SUM(enhanced_count), 0) AS enhancements, COALESCE(SUM(enhanced_size), 0) AS storage_bytes FROM images WHERE user_id = ?",
            (user["id"],),
        ).fetchone()
        batch_count = conn.execute("SELECT COUNT(*) AS count FROM batches WHERE user_id = ?", (user["id"],)).fetchone()["count"]
    clean = {k: v for k, v in user.items() if not k.startswith("_")}
    return {
        "user": clean,
        "stats": {
            "total_images": img_stats["count"],
            "total_enhancements": img_stats["enhancements"],
            "total_batches": batch_count,
            "storage_bytes": img_stats["storage_bytes"],
        },
    }


@app.patch("/api/v1/users/me")
def update_profile(payload: ProfileUpdateRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    updates: list[str] = []
    values: list[Any] = []
    if payload.full_name is not None:
        updates.append("full_name = ?")
        values.append(payload.full_name.strip())
    if payload.bio is not None:
        updates.append("bio = ?")
        values.append(payload.bio.strip())
    if payload.default_format is not None:
        fmt = payload.default_format.lower().strip()
        if fmt not in ALLOWED_EXTENSIONS:
            raise HTTPException(status_code=400, detail="Default format must be jpg, jpeg, png, or webp.")
        updates.append("default_format = ?")
        values.append(fmt)
    if payload.default_quality is not None:
        updates.append("default_quality = ?")
        values.append(payload.default_quality)

    if not updates:
        raise HTTPException(status_code=400, detail="No profile fields provided to update.")

    updates.append("updated_at = ?")
    values.append(utc_now())
    values.append(user["id"])

    with get_db() as conn:
        conn.execute(f"UPDATE users SET {', '.join(updates)} WHERE id = ?", values)
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        log_activity(conn, user["id"], "profile_update", "success", str(user["id"]))
        return {"user": _serialize_user(row)}


@app.post("/api/v1/users/me/password")
def change_password(payload: PasswordChangeRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not verify_password(payload.current_password, row["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")
        conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (hash_password(payload.new_password), utc_now(), user["id"]),
        )
        log_activity(conn, user["id"], "password_change", "success", str(user["id"]))
    return {"message": "Password updated successfully."}


# ---------- Image Upload, Sample, Processing & Download ----------

@app.post("/api/v1/images/upload", status_code=201)
async def upload_image(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type:
        data = await request.json()
        req = JsonUploadRequest(**data)
        raw_bytes = _decode_data_url(req.data_url)
        filename = req.filename
    elif "multipart/form-data" in content_type:
        body = await request.body()
        files = _parse_multipart_files(content_type, body)
        if not files:
            raise HTTPException(status_code=400, detail="No image file found in form upload.")
        filename, raw_bytes = files[0]
    else:
        raise HTTPException(status_code=415, detail="Send image as multipart/form-data or JSON data_url.")

    with get_db() as conn:
        settings = get_settings(conn)
        row = _store_new_image(conn, user["id"], filename, raw_bytes, settings, source_type="single")
        log_activity(conn, user["id"], "image_upload", "success", row["id"], details={"filename": row["original_filename"], "format": row["original_format"]})
        return {"image": _serialize_image(row)}


@app.post("/api/v1/images/sample", status_code=201)
def create_sample_image(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    sample_bytes = generate_sample_image()
    with get_db() as conn:
        settings = get_settings(conn)
        row = _store_new_image(conn, user["id"], "studio_lens_sample.png", sample_bytes, settings, source_type="sample")
        log_activity(conn, user["id"], "image_sample_load", "success", row["id"])
        return {"image": _serialize_image(row)}


@app.get("/api/v1/images/{image_id}")
def get_image(image_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        row = _get_owned_image(conn, image_id, user)
        return {"image": _serialize_image(row)}


@app.get("/api/v1/images/{image_id}/file/{variant}")
def get_image_file(
    image_id: str,
    variant: str,
    user: dict[str, Any] = Depends(get_current_user),
) -> FileResponse:
    if variant not in ("original", "enhanced", "thumb"):
        raise HTTPException(status_code=400, detail="Variant must be original, enhanced, or thumb.")
    with get_db() as conn:
        row = _get_owned_image(conn, image_id, user)
        path_key = {"original": "original_path", "enhanced": "enhanced_path", "thumb": "thumb_path"}[variant]
        file_path = Path(row[path_key])
        if not file_path.exists():
            raise HTTPException(status_code=404, detail="Image file not found on disk.")
        ext = file_path.suffix.lstrip(".").lower()
        media_type = FORMAT_TO_MIME.get(ext, "application/octet-stream")
        return FileResponse(str(file_path), media_type=media_type, headers={"Cache-Control": "no-store"})


@app.post("/api/v1/images/{image_id}/process")
async def process_image_endpoint(
    image_id: str,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    body = await request.json()
    params = EnhancementParams.from_dict(body if isinstance(body, dict) else {})
    with get_db() as conn:
        settings = get_settings(conn)
        row = _get_owned_image(conn, image_id, user)

        # Enforce admin feature flags
        if params.ai_enhance and not settings["ai_enhance_enabled"]:
            raise HTTPException(status_code=403, detail="AI Image Enhancement is disabled by the administrator.")
        if params.upscale_factor > 1 and not settings["upscaling_enabled"]:
            raise HTTPException(status_code=403, detail="Image Upscaling is disabled by the administrator.")
        if params.remove_bg and not settings["bg_removal_enabled"]:
            raise HTTPException(status_code=403, detail="Background Removal is disabled by the administrator.")

        updated = _apply_enhancement_to_row(conn, row, params, settings, user["id"], action_label="image_enhance")
        return {"image": _serialize_image(updated)}


@app.post("/api/v1/images/{image_id}/reset")
def reset_image(image_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    from PIL import Image

    with get_db() as conn:
        row = _get_owned_image(conn, image_id, user)
        orig_path = Path(row["original_path"])
        if not orig_path.exists():
            raise HTTPException(status_code=404, detail="Original image missing.")
        raw = orig_path.read_bytes()
        old_enh = Path(row["enhanced_path"])
        enh_path = save_enhanced(row["id"], raw, row["original_format"])
        if old_enh != enh_path:
            remove_file_if_exists(str(old_enh))
        with Image.open(orig_path) as im:
            im.load()
            has_alpha = im.mode in ("RGBA", "LA")
            thumb_bytes = make_thumbnail(im)
            old_thumb = Path(row["thumb_path"])
            thumb_path = save_thumbnail(row["id"], thumb_bytes, is_alpha=has_alpha)
            if old_thumb != thumb_path:
                remove_file_if_exists(str(old_thumb))
        conn.execute(
            """
            UPDATE images
            SET enhanced_path = ?, thumb_path = ?, enhanced_width = original_width, enhanced_height = original_height,
                enhanced_size = original_size, has_alpha = ?, operations_json = '{}', last_processing_ms = 0, updated_at = ?
            WHERE id = ?
            """,
            (str(enh_path), str(thumb_path), int(has_alpha), utc_now(), row["id"]),
        )
        updated = conn.execute("SELECT * FROM images WHERE id = ?", (row["id"],)).fetchone()
        log_activity(conn, user["id"], "image_reset", "success", row["id"])
        return {"image": _serialize_image(updated)}


@app.get("/api/v1/images/{image_id}/download")
def download_image(
    image_id: str,
    format: str = Query(default="png"),
    quality: int = Query(default=92, ge=10, le=100),
    strip_exif: bool = Query(default=True),
    user: dict[str, Any] = Depends(get_current_user),
) -> Response:
    from PIL import Image

    fmt = format.lower().strip()
    if fmt not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Unsupported export format. Use jpg, jpeg, png, or webp.")

    with get_db() as conn:
        row = _get_owned_image(conn, image_id, user)
        enh_path = Path(row["enhanced_path"])
        if not enh_path.exists():
            raise HTTPException(status_code=404, detail="Enhanced image file not found.")
        with Image.open(enh_path) as im:
            im.load()
            data = encode_image(im, fmt, quality=quality, strip_exif=strip_exif)
        log_activity(conn, user["id"], "image_download", "success", row["id"], details={"format": fmt, "quality": quality})

    stem = Path(row["original_filename"]).stem
    dl_name = sanitize_filename(f"{stem}_enhanced.{fmt}", f"enhanced.{fmt}")
    media_type = FORMAT_TO_MIME[fmt]
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{dl_name}"'},
    )


# ---------- Batch Image Processing ----------

@app.post("/api/v1/batch", status_code=201)
async def create_batch(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    from PIL import Image

    content_type = request.headers.get("content-type", "")
    start = time.perf_counter()

    with get_db() as conn:
        app_settings = get_settings(conn)
        max_batch = int(app_settings["max_batch_size"])
        batch_id = new_id("bat_")
        created_rows: list[sqlite3.Row] = []
        zip_entries: list[tuple[str, bytes]] = []
        failed = 0
        export_fmt = "png"
        export_quality = 92
        batch_name = "Batch Enhancement"
        params_dict: dict[str, Any] = {}

        if "multipart/form-data" in content_type:
            body = await request.body()
            files = _parse_multipart_files(content_type, body)
            if not files:
                raise HTTPException(status_code=400, detail="Upload at least one image for batch processing.")
            if len(files) > max_batch:
                raise HTTPException(status_code=400, detail=f"Batch exceeds maximum allowed size of {max_batch} images.")
            # Parse optional JSON settings embedded in multipart form
            raw_msg = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + body
            msg = BytesParser(policy=email_default_policy).parsebytes(raw_msg)
            for part in msg.iter_parts():
                if part.get_param("name", header="content-disposition") == "settings" and not part.get_filename():
                    try:
                        params_dict = json.loads(part.get_content())
                    except Exception:
                        params_dict = {}
                elif part.get_param("name", header="content-disposition") == "export_format":
                    export_fmt = str(part.get_content() or "png").strip().lower()
                elif part.get_param("name", header="content-disposition") == "quality":
                    try:
                        export_quality = max(10, min(100, int(str(part.get_content() or "92").strip())))
                    except ValueError:
                        export_quality = 92
                elif part.get_param("name", header="content-disposition") == "name":
                    batch_name = str(part.get_content() or batch_name).strip()[:80]

            params = EnhancementParams.from_dict(params_dict)
            if export_fmt not in ALLOWED_EXTENSIONS:
                export_fmt = "png"

            for fname, fbytes in files:
                try:
                    row = _store_new_image(conn, user["id"], fname, fbytes, app_settings, source_type="batch", batch_id=batch_id)
                    updated = _apply_enhancement_to_row(conn, row, params, app_settings, user["id"], action_label="batch_image_enhance")
                    created_rows.append(updated)
                    with Image.open(updated["enhanced_path"]) as im:
                        im.load()
                        encoded = encode_image(im, export_fmt, quality=export_quality)
                    zip_entries.append((f"{Path(fname).stem}_enhanced.{export_fmt}", encoded))
                except Exception:
                    failed += 1
        elif "application/json" in content_type:
            req = BatchJsonRequest(**(await request.json()))
            batch_name = req.name.strip()[:80] or "Batch Enhancement"
            export_fmt = req.export_format.lower().strip() if req.export_format.lower().strip() in ALLOWED_EXTENSIONS else "png"
            export_quality = max(10, min(100, req.quality))
            params = EnhancementParams.from_dict(req.settings)
            if not req.image_ids:
                raise HTTPException(status_code=400, detail="Provide at least one image_id.")
            if len(req.image_ids) > max_batch:
                raise HTTPException(status_code=400, detail=f"Batch exceeds maximum allowed size of {max_batch} images.")
            for img_id in req.image_ids:
                try:
                    row = _get_owned_image(conn, img_id, user)
                    updated = _apply_enhancement_to_row(conn, row, params, app_settings, user["id"], action_label="batch_image_enhance")
                    created_rows.append(updated)
                    with Image.open(updated["enhanced_path"]) as im:
                        im.load()
                        encoded = encode_image(im, export_fmt, quality=export_quality)
                    zip_entries.append((f"{Path(row['original_filename']).stem}_enhanced.{export_fmt}", encoded))
                except Exception:
                    failed += 1
        else:
            raise HTTPException(status_code=415, detail="Unsupported content type for batch processing.")

        total_ms = round((time.perf_counter() - start) * 1000.0, 2)
        zip_path = build_batch_zip(batch_id, zip_entries) if zip_entries else None
        status_text = "completed" if failed == 0 else ("partial" if created_rows else "failed")
        conn.execute(
            """
            INSERT INTO batches (id, user_id, name, status, settings_json, total_count, completed_count, failed_count, total_ms, archive_path, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                batch_id, user["id"], batch_name, status_text, json.dumps(params.to_dict()),
                len(created_rows) + failed, len(created_rows), failed, total_ms,
                str(zip_path) if zip_path else None, utc_now(),
            ),
        )
        log_activity(conn, user["id"], "batch_process", status_text, batch_id, duration_ms=total_ms, details={"completed": len(created_rows), "failed": failed})
        return {
            "batch": {
                "id": batch_id,
                "name": batch_name,
                "status": status_text,
                "total_count": len(created_rows) + failed,
                "completed_count": len(created_rows),
                "failed_count": failed,
                "total_ms": total_ms,
                "download_url": f"/api/v1/batch/{batch_id}/download" if zip_path else None,
                "images": [_serialize_image(r) for r in created_rows],
            }
        }


@app.get("/api/v1/batch")
def list_batches(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM batches WHERE user_id = ? ORDER BY created_at DESC LIMIT 30",
            (user["id"],),
        ).fetchall()
    return {
        "batches": [
            {
                "id": r["id"],
                "name": r["name"],
                "status": r["status"],
                "total_count": r["total_count"],
                "completed_count": r["completed_count"],
                "failed_count": r["failed_count"],
                "total_ms": r["total_ms"],
                "download_url": f"/api/v1/batch/{r['id']}/download" if r["archive_path"] else None,
                "created_at": r["created_at"],
            }
            for r in rows
        ]
    }


@app.get("/api/v1/batch/{batch_id}/download")
def download_batch(batch_id: str, user: dict[str, Any] = Depends(get_current_user)) -> FileResponse:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM batches WHERE id = ?", (batch_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Batch not found.")
        if row["user_id"] != user["id"] and user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Access denied.")
        if not row["archive_path"] or not Path(row["archive_path"]).exists():
            raise HTTPException(status_code=404, detail="Batch archive not found.")
        return FileResponse(
            row["archive_path"],
            media_type="application/zip",
            filename=sanitize_filename(f"{row['name']}_{batch_id}.zip", f"{batch_id}.zip"),
        )


# ---------- History Management ----------

@app.get("/api/v1/history")
def get_history(
    search: str = Query(default=""),
    source_type: str = Query(default=""),
    limit: int = Query(default=48, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    clauses = ["user_id = ?"]
    params: list[Any] = [user["id"]]
    if search.strip():
        clauses.append("LOWER(original_filename) LIKE ?")
        params.append(f"%{search.strip().lower()}%")
    if source_type.strip() in ("single", "batch", "sample"):
        clauses.append("source_type = ?")
        params.append(source_type.strip())
    where = " AND ".join(clauses)

    with get_db() as conn:
        total = conn.execute(f"SELECT COUNT(*) AS cnt FROM images WHERE {where}", params).fetchone()["cnt"]
        rows = conn.execute(
            f"SELECT * FROM images WHERE {where} ORDER BY updated_at DESC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        ).fetchall()
    return {"total": total, "items": [_serialize_image(r) for r in rows]}


@app.delete("/api/v1/history/{image_id}")
def delete_history_item(image_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        row = _get_owned_image(conn, image_id, user)
        remove_file_if_exists(row["original_path"])
        remove_file_if_exists(row["enhanced_path"])
        remove_file_if_exists(row["thumb_path"])
        conn.execute("DELETE FROM images WHERE id = ?", (image_id,))
        log_activity(conn, user["id"], "history_delete", "success", image_id)
    return {"message": "Image deleted from history."}


# ---------- Admin Dashboard Endpoints ----------

@app.get("/api/v1/admin/users")
def admin_list_users(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT u.*,
                   (SELECT COUNT(*) FROM images i WHERE i.user_id = u.id) AS image_count,
                   (SELECT COALESCE(SUM(i.enhanced_count), 0) FROM images i WHERE i.user_id = u.id) AS enhance_count
            FROM users u
            ORDER BY u.created_at DESC
            """
        ).fetchall()
    users = []
    for r in rows:
        item = _serialize_user(r)
        item["image_count"] = r["image_count"]
        item["enhance_count"] = r["enhance_count"]
        users.append(item)
    return {"users": users}


@app.patch("/api/v1/admin/users/{user_id}")
def admin_update_user(
    user_id: int,
    payload: AdminUserUpdateRequest,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="User not found.")
        if user_id == admin["id"] and payload.is_active is False:
            raise HTTPException(status_code=400, detail="Administrators cannot suspend their own account.")

        updates: list[str] = []
        values: list[Any] = []
        if payload.role is not None:
            if payload.role not in ("user", "admin"):
                raise HTTPException(status_code=400, detail="Role must be 'user' or 'admin'.")
            updates.append("role = ?")
            values.append(payload.role)
        if payload.is_active is not None:
            updates.append("is_active = ?")
            values.append(int(payload.is_active))
        if payload.full_name is not None:
            updates.append("full_name = ?")
            values.append(payload.full_name.strip())
        if not updates:
            raise HTTPException(status_code=400, detail="No changes provided.")
        updates.append("updated_at = ?")
        values.append(utc_now())
        values.append(user_id)
        conn.execute(f"UPDATE users SET {', '.join(updates)} WHERE id = ?", values)
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        log_activity(conn, admin["id"], "admin_update_user", "success", str(user_id), details=payload.model_dump(exclude_none=True))
        return {"user": _serialize_user(updated)}


@app.get("/api/v1/admin/activity")
def admin_activity(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    with get_db() as conn:
        total_users = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
        active_users = conn.execute("SELECT COUNT(*) AS c FROM users WHERE is_active = 1").fetchone()["c"]
        total_images = conn.execute("SELECT COUNT(*) AS c FROM images").fetchone()["c"]
        total_enhancements = conn.execute("SELECT COALESCE(SUM(enhanced_count), 0) AS c FROM images").fetchone()["c"]
        total_batches = conn.execute("SELECT COUNT(*) AS c FROM batches").fetchone()["c"]
        avg_ms = conn.execute("SELECT COALESCE(AVG(last_processing_ms), 0) AS a FROM images WHERE enhanced_count > 0").fetchone()["a"]
        logs = conn.execute(
            """
            SELECT a.*, u.email AS user_email
            FROM activity_logs a
            LEFT JOIN users u ON u.id = a.user_id
            ORDER BY a.id DESC
            LIMIT 80
            """
        ).fetchall()
    return {
        "metrics": {
            "total_users": total_users,
            "active_users": active_users,
            "total_images": total_images,
            "total_enhancements": total_enhancements,
            "total_batches": total_batches,
            "avg_processing_ms": round(float(avg_ms), 2),
            "storage_bytes": _dir_size_bytes(STORAGE_DIR),
        },
        "logs": [
            {
                "id": l["id"],
                "user_email": l["user_email"] or "system",
                "action": l["action"],
                "resource_id": l["resource_id"],
                "status": l["status"],
                "duration_ms": l["duration_ms"],
                "details": json.loads(l["details_json"] or "{}"),
                "created_at": l["created_at"],
            }
            for l in logs
        ],
    }


@app.get("/api/v1/admin/settings")
def admin_get_settings(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    with get_db() as conn:
        return {"settings": get_settings(conn)}


@app.patch("/api/v1/admin/settings")
def admin_update_settings(
    payload: AdminSettingsUpdateRequest,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    now = utc_now()
    data = payload.model_dump(exclude_none=True)
    with get_db() as conn:
        for key, value in data.items():
            if isinstance(value, bool):
                str_val = "true" if value else "false"
            elif isinstance(value, list):
                cleaned = [str(v).lower().strip() for v in value if str(v).lower().strip() in ALLOWED_EXTENSIONS]
                if not cleaned:
                    raise HTTPException(status_code=400, detail="At least one supported image format must stay enabled.")
                str_val = ",".join(dict.fromkeys(cleaned))
            else:
                str_val = str(value)
            conn.execute(
                "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                (key, str_val, now),
            )
        log_activity(conn, admin["id"], "admin_update_settings", "success", details=data)
        return {"settings": get_settings(conn)}


# ---------- Static Frontend ----------

static_dir = FRONTEND_DIR / "static"
if static_dir.exists():
    app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")


@app.get("/", response_class=HTMLResponse)
def serve_index() -> Response:
    index_file = FRONTEND_DIR / "index.html"
    if not index_file.exists():
        return JSONResponse({"message": "Frontend not built yet."})
    return FileResponse(str(index_file), media_type="text/html", headers={"Cache-Control": "no-store"})
