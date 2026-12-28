
"""
Authentication API routes.

This module exposes HTTP endpoints for:
- Email/password registration.
- Email/password login.
- Google authentication.
- Refresh-token rotation.
- Logout.

The authentication service contains the actual business logic.
"""

from fastapi import APIRouter, HTTPException, status

from app.schemas.auth import (
    UserRegister,
    UserLogin,
    GoogleAuthRequest,
    RefreshTokenRequest,
    LogoutRequest,
)

from app.services.auth_service import (
    register_user,
    login_user,
    google_login,
    refresh_access_token,
    logout_user,
)


# Group authentication endpoints under a common URL prefix.
router = APIRouter(
    prefix="/api/v1/auth",
    tags=["Authentication"],
)


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
)
async def register(data: UserRegister):
    """Register a new account using email and password."""

    try:
        result = await register_user(data)

        return {
            "message": "Account registered successfully.",
            **result,
        }

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(error),
        ) from error


@router.post("/login")
async def login(data: UserLogin):
    """Authenticate an existing account using email and password."""

    try:
        result = await login_user(data)

        return {
            "message": "Login successful.",
            **result,
        }

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(error),
        ) from error


@router.post("/google")
async def google_authentication(data: GoogleAuthRequest):
    """Register or authenticate a user using a Google ID token."""

    try:
        result = await google_login(data.id_token)

        return {
            "message": "Google authentication successful.",
            **result,
        }

    except RuntimeError as error:
        # A missing Google OAuth client ID is a server configuration issue.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(error),
        ) from error


@router.post("/refresh")
async def refresh(data: RefreshTokenRequest):
    """Rotate a valid refresh token and return replacement tokens."""

    try:
        tokens = await refresh_access_token(data.refresh_token)

        return {
            "message": "Tokens refreshed successfully.",
            **tokens,
        }

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(error),
        ) from error


@router.post("/logout")
async def logout(data: LogoutRequest):
    """Revoke the refresh-token session associated with the user."""

    try:
        return await logout_user(data.refresh_token)

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(error),
        ) from error
