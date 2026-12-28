
"""
Centralized application configuration.

Pydantic Settings loads values from environment variables and the
.env file. Directory paths are also prepared here so that other
modules can safely use a consistent storage structure.
"""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings and environment configuration."""

    # Application details
    APP_NAME: str = "Image Enhancement Application"
    APP_ENV: str = "development"

    # Security
    APP_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Google authentication
    GOOGLE_CLIENT_ID: str = ""

    # MongoDB
    MONGODB_URL: str = "mongodb://localhost:27017"
    DATABASE_NAME: str = "image_enhancement"

    # Frontend access
    ALLOWED_ORIGINS: str = "http://localhost:5173"

    # Upload limits
    MAX_UPLOAD_SIZE_MB: int = 20
    MAX_BATCH_SIZE: int = 20

    # Image-processing limits
    MAX_OUTPUT_PIXELS: int = 36_000_000
    MAX_UPSCALE_FACTOR: int = 4
    ALLOWED_IMAGE_FORMATS: str = "jpg,jpeg,png,webp"

    # Feature switches
    AI_ENHANCE_ENABLED: bool = True
    UPSCALING_ENABLED: bool = True
    BG_REMOVAL_ENABLED: bool = True

    # Storage directories
    STORAGE_DIR: str = "./storage"
    UPLOAD_DIR: str = "./storage/uploads"
    OUTPUT_DIR: str = "./storage/outputs"
    THUMB_DIR: str = "./storage/thumbnails"
    BATCH_DIR: str = "./storage/batches"

    model_config = SettingsConfigDict(
    env_file=str(Path(__file__).resolve().parents[2] / ".env"),
    env_file_encoding="utf-8",
    case_sensitive=True,
    extra="ignore",

    )


# Create one shared settings object for the application.
settings = Settings()

# Resolve storage paths as Path objects for safe filesystem operations.
STORAGE_DIR = Path(settings.STORAGE_DIR)
UPLOAD_DIR = Path(settings.UPLOAD_DIR)
OUTPUT_DIR = Path(settings.OUTPUT_DIR)
THUMB_DIR = Path(settings.THUMB_DIR)
BATCH_DIR = Path(settings.BATCH_DIR)


def ensure_directories() -> None:
    """
    Create all required storage directories if they do not exist.

    exist_ok=True makes this safe to call repeatedly during uploads
    or application startup.
    """
    for directory in (
        STORAGE_DIR,
        UPLOAD_DIR,
        OUTPUT_DIR,
        THUMB_DIR,
        BATCH_DIR,
    ):
        directory.mkdir(parents=True, exist_ok=True)
