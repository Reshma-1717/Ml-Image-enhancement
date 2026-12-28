
"""
Main entry point of the Image Enhancement Application.

This module:
1. Creates the FastAPI application.
2. Manages application startup and shutdown.
3. Connects to MongoDB.
4. Creates database indexes.
5. Configures CORS.
6. Registers authentication and user API routes.
7. Provides root and health-check endpoints.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings

from app.core.database import (
    connect_to_mongodb,
    create_database_indexes,
    close_mongodb_connection,
)

from app.api.auth import router as auth_router
from app.api.users import router as users_router


# ------------------------------------------------------------------
# APPLICATION LIFECYCLE
# ------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Manage resources during application startup and shutdown.

    Startup:
        Connect to MongoDB and create required indexes.

    Shutdown:
        Close the MongoDB connection.

    The try/finally block ensures cleanup is attempted even if
    startup or application execution raises an exception.
    """

    try:
        # Establish the asynchronous MongoDB connection.
        await connect_to_mongodb()

        # Create indexes needed for user and session operations.
        await create_database_indexes()

        # FastAPI starts accepting requests after this point.
        yield

    finally:
        # Release database resources when the application stops.
        await close_mongodb_connection()


# ------------------------------------------------------------------
# FASTAPI APPLICATION INITIALIZATION
# ------------------------------------------------------------------

app = FastAPI(
    title=settings.APP_NAME,
    description="Backend API for the Image Enhancement Application",
    version="1.0.0",
    lifespan=lifespan,
)


# ------------------------------------------------------------------
# CORS CONFIGURATION
# ------------------------------------------------------------------

# CORS allows the frontend to communicate with the backend
# when they run on different origins or development ports.
#
# Configure allowed frontend URLs in the backend .env file.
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


# ------------------------------------------------------------------
# API ROUTER REGISTRATION
# ------------------------------------------------------------------

# Authentication endpoints:
# POST /api/v1/auth/register
# POST /api/v1/auth/login
# POST /api/v1/auth/google
# POST /api/v1/auth/refresh
# POST /api/v1/auth/logout
app.include_router(auth_router)

# User endpoints:
# GET /api/v1/users/me
# GET /api/v1/users/admin-check
app.include_router(users_router)


# ------------------------------------------------------------------
# GENERAL APPLICATION ENDPOINTS
# ------------------------------------------------------------------

@app.get("/", tags=["General"])
async def root():
    """Return basic information confirming that the API is running."""

    return {
        "message": "Image Enhancement API is running",
        "environment": settings.APP_ENV,
    }


@app.get("/health", tags=["General"])
async def health_check():
    """
    Return basic application health information.

    This endpoint confirms that FastAPI is responding.
    It does not independently ping MongoDB on every request;
    database connectivity is established during startup.
    """

    return {
        "status": "healthy",
        "application": settings.APP_NAME,
    }
