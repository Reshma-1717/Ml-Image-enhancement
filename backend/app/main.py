
"""
Main entry point of the Image Enhancement Application.

Responsibilities:
1. Create and configure the FastAPI application.
2. Connect to MongoDB and create database indexes at startup.
3. Prepare local storage directories.
4. Configure Cross-Origin Resource Sharing (CORS).
5. Register authentication, user, and image API routes.
6. Serve the frontend application and its static assets.
7. Provide root and health-check endpoints.
"""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import settings, ensure_directories
from app.core.database import (
    connect_to_mongodb,
    create_database_indexes,
    close_mongodb_connection,
)
from app.api.auth import router as auth_router
from app.api.users import router as users_router
from app.api.images import router as images_router
from app.api.batches import router as batches_router

# Resolve paths from this file rather than relying on the terminal's
# current working directory. This keeps frontend serving reliable.
PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIR = PROJECT_ROOT / "frontend"
FRONTEND_INDEX = FRONTEND_DIR / "index.html"
FRONTEND_STATIC_DIR = FRONTEND_DIR / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Manage resources used during the application's lifetime.

    The database connection is opened before requests are accepted and
    closed when the application shuts down.
    """
    ensure_directories()

    try:
        await connect_to_mongodb()
        await create_database_indexes()
        yield
    finally:
        await close_mongodb_connection()


app = FastAPI(
    title=settings.APP_NAME,
    description="Backend API for the Image Enhancement Application",
    version="1.0.0",
    lifespan=lifespan,
)

# Allow the configured frontend origins to communicate with the API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in settings.ALLOWED_ORIGINS.split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API routes before mounting the frontend.
app.include_router(auth_router)
app.include_router(users_router)
app.include_router(images_router)
app.include_router(batches_router)

# Serve CSS, JavaScript, and other frontend assets from /static.
if FRONTEND_STATIC_DIR.is_dir():
    app.mount(
        "/static",
        StaticFiles(directory=str(FRONTEND_STATIC_DIR)),
        name="static",
    )


@app.get("/", tags=["General"])
async def root():
    """Serve the frontend homepage when the frontend files are available."""
    if FRONTEND_INDEX.is_file():
        return FileResponse(FRONTEND_INDEX)

    return {
        "message": "Image Enhancement API is running",
        "environment": settings.APP_ENV,
        "frontend": "Frontend index.html was not found.",
    }


@app.get("/health", tags=["General"])
async def health_check():
    """Simple endpoint for checking whether the API process is responding."""
    return {
        "status": "healthy",
        "application": settings.APP_NAME,
    }
