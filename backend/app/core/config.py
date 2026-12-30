
"""
config.py — Central configuration for Lumina Studio.

Responsibilities:
1. Load application settings from backend/.env or environment variables.
2. Centralize authentication, database and image-processing configuration.
3. Configure persistent storage directories.
4. Keep local development and production configuration consistent.

Production deployments should provide sensitive settings through
environment variables rather than committing credentials to Git.
"""

from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


# -------------------------------------------------------------
# Project paths
# -------------------------------------------------------------

# config.py is located at backend/app/core/config.py.
# Resolving from this file avoids dependence on the terminal's directory.
PROJECT_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = PROJECT_ROOT / "backend"
ENV_FILE = BACKEND_DIR / ".env"


# -------------------------------------------------------------
# Application settings
# -------------------------------------------------------------

class Settings(BaseSettings):
    """Centralized, typed configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # Application
    APP_NAME: str = "Lumina Studio"
    APP_ENV: str = "development"
    DEBUG: bool = False

    # Database
    MONGODB_URL: str = "mongodb://localhost:27017"
    DATABASE_NAME: str = "image_enhancement"

    # Authentication
    APP_SECRET_KEY: str = "change-this-in-production"

    # JWT algorithm used to sign and verify authentication tokens.
    JWT_ALGORITHM: str = "HS256"

    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    GOOGLE_CLIENT_ID: str = ""

    # Frontend and CORS
    ALLOWED_ORIGINS: str = (
        "http://localhost:8000,"
        "http://127.0.0.1:8000"
    )

    # Image upload and processing limits
    MAX_UPLOAD_SIZE_MB: int = 20
    MAX_BATCH_SIZE: int = 20

    MAX_OUTPUT_PIXELS: int = 36_000_000
    MAX_UPSCALE_FACTOR: float = 4.0

    AI_ENHANCE_ENABLED: bool = True
    UPSCALING_ENABLED: bool = True
    BG_REMOVAL_ENABLED: bool = True

    ALLOWED_IMAGE_FORMATS: str = "jpeg,jpg,png,webp"

    # Persistent storage
    # Set STORAGE_ROOT to your persistent disk mount in production.
    # The local default is <project-root>/storage.
    STORAGE_ROOT: str = str(PROJECT_ROOT / "storage")

    # Account and password-reset settings
    PASSWORD_RESET_EXPIRE_MINUTES: int = 30

    # Email configuration
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_USE_TLS: bool = True

    # Public frontend URL used in password-reset emails.
    FRONTEND_URL: str = "http://127.0.0.1:8000"


# One shared settings instance used throughout the backend.
settings = Settings()


# -------------------------------------------------------------
# Storage directory configuration
# -------------------------------------------------------------

# Resolve the configured storage root into an absolute path.
STORAGE_ROOT = Path(settings.STORAGE_ROOT).expanduser().resolve()

# Keep uploaded files, processed files, thumbnails and batch archives
# in separate directories for easier management.
UPLOAD_DIR = STORAGE_ROOT / "uploads"
OUTPUT_DIR = STORAGE_ROOT / "outputs"
THUMB_DIR = STORAGE_ROOT / "thumbnails"
BATCH_DIR = STORAGE_ROOT / "batches"


def ensure_directories() -> None:
    """
    Create all directories required by Lumina Studio.

    Safe to call repeatedly during application startup or before
    storage operations because existing directories are preserved.
    """
    directories = (
        STORAGE_ROOT,
        UPLOAD_DIR,
        OUTPUT_DIR,
        THUMB_DIR,
        BATCH_DIR,
    )

    for directory in directories:
        directory.mkdir(parents=True, exist_ok=True)
