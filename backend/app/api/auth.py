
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


from fastapi import APIRouter, HTTPException, status, Depends, Body

from app.api.dependencies import get_current_user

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
    get_user_profile,
    update_user_profile,
    change_user_password,
    request_password_reset,
    reset_user_password,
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



# ------------------------------------------------------------------
# AUTHENTICATED USER PROFILE
# ------------------------------------------------------------------

@router.get("/me")
async def get_my_profile(
    current_user: dict = Depends(get_current_user),
):
    """Return the profile of the currently authenticated user."""

    try:
        return await get_user_profile(current_user)

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error


@router.patch("/me")
async def update_my_profile(
    data: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Update the authenticated user's display name."""

    name = data.get("name")

    if not isinstance(name, str):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A valid name is required.",
        )

    try:
        return await update_user_profile(current_user, name)

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(error),
        ) from error


# ------------------------------------------------------------------
# AUTHENTICATED PASSWORD CHANGE
# ------------------------------------------------------------------

@router.post("/change-password")
async def change_password(
    data: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Change the password after verifying the current password."""

    current_password = data.get("current_password")
    new_password = data.get("new_password")

    if not isinstance(current_password, str) or not isinstance(new_password, str):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Current password and new password are required.",
        )

    try:
        return await change_user_password(
            current_user=current_user,
            current_password=current_password,
            new_password=new_password,
        )

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(error),
        ) from error


# ------------------------------------------------------------------
# FORGOT PASSWORD
# ------------------------------------------------------------------

@router.post("/forgot-password")
async def forgot_password(data: dict = Body(...)):
    """
    Request a password-reset email.

    The response does not reveal whether the supplied email belongs
    to an account, protecting users against account enumeration.
    """

    email = data.get("email")

    if not isinstance(email, str) or "@" not in email:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please provide a valid email address.",
        )

    try:
        await request_password_reset(email)

        return {
            "message": (
                "If an eligible account exists, "
                "a password-reset link will be sent to its email address."
            )
        }

    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Password-reset email service is temporarily unavailable.",
        ) from error


# ------------------------------------------------------------------
# RESET PASSWORD
# ------------------------------------------------------------------

@router.post("/reset-password")
async def reset_password(data: dict = Body(...)):
    """Set a new password using a valid email-reset token."""

    token = data.get("token")
    new_password = data.get("new_password")

    if not isinstance(token, str) or not isinstance(new_password, str):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Reset token and new password are required.",
        )

    try:
        await reset_user_password(token, new_password)

        return {
            "message": "Password has been reset successfully. Please log in again."
        }

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(error),
        ) from error
