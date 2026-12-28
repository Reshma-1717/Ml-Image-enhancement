
"""
Centralized application configuration.

This module loads application settings from environment variables
and the .env file.

Keeping configuration in one place avoids hardcoding sensitive
values throughout the backend code.
"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """
    Application settings and environment configuration.

    Pydantic Settings automatically reads matching environment
    variables and validates their values.
    """

    # --------------------------------------------------------------
    # APPLICATION DETAILS
    # --------------------------------------------------------------

    APP_NAME: str = "Image Enhancement Application"
    APP_ENV: str = "development"

    # --------------------------------------------------------------
    # SECURITY CONFIGURATION
    # --------------------------------------------------------------

    # Secret key used to sign and verify our JWT tokens.
    # This must be generated securely and kept private.
    APP_SECRET_KEY: str

    # Algorithm used for signing JWT access and refresh tokens.
    JWT_ALGORITHM: str = "HS256"

    # Access tokens expire relatively quickly for better security.
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    # Refresh tokens allow users to renew their sessions.
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # --------------------------------------------------------------
    # GOOGLE AUTHENTICATION
    # --------------------------------------------------------------

    # OAuth client ID identifies our registered Google application.
    # The backend uses it to verify that incoming Google ID tokens
    # were issued for our application.
    GOOGLE_CLIENT_ID: str = ""

    # --------------------------------------------------------------
    # MONGODB CONFIGURATION
    # --------------------------------------------------------------

    MONGODB_URL: str = "mongodb://localhost:27017"
    DATABASE_NAME: str = "image_enhancement"

    # --------------------------------------------------------------
    # FRONTEND CONFIGURATION
    # --------------------------------------------------------------

    # Only the listed frontend origins are allowed to communicate
    # with our backend through browser-based cross-origin requests.
    ALLOWED_ORIGINS: str = "http://localhost:5173"

    # --------------------------------------------------------------
    # IMAGE UPLOAD CONFIGURATION
    # --------------------------------------------------------------

    MAX_UPLOAD_SIZE_MB: int = 20
    MAX_BATCH_SIZE: int = 20

    # Local directories used for storing uploaded and processed images.
    UPLOAD_DIR: str = "./storage/uploads"
    OUTPUT_DIR: str = "./storage/outputs"

    # --------------------------------------------------------------
    # ENVIRONMENT FILE CONFIGURATION
    # --------------------------------------------------------------

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )


# Create one shared settings object for the entire application.
settings = Settings()
