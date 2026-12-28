
"""
Authentication schemas for the Image Enhancement Application.

This module defines the structure and validation rules for
registration, login, Google authentication, and token responses.

Pydantic validates incoming API data before it reaches
our authentication service.
"""

from pydantic import BaseModel, EmailStr, Field, ConfigDict


class UserRegister(BaseModel):
    """
    Request schema for creating a new account.

    The frontend must provide a valid name, email address,
    and password when registering with email and password.
    """

    # User's display name must contain at least 2 characters.
    name: str = Field(
        min_length=2,
        max_length=100,
        description="Full name of the user."
    )

    # EmailStr validates the email format automatically.
    email: EmailStr

    # Enforce a minimum password length.
    # Additional password-strength rules can be added later.
    password: str = Field(
        min_length=8,
        max_length=128,
        description="Account password."
    )


class UserLogin(BaseModel):
    """
    Request schema for logging into an existing account.

    Both fields are required for email/password authentication.
    """

    email: EmailStr

    password: str = Field(
        min_length=1,
        max_length=128
    )


class GoogleAuthRequest(BaseModel):
    """
    Request schema for Google authentication.

    The frontend obtains a Google ID token after the user
    completes Google's sign-in process.

    The backend must independently verify this token before
    creating an account or signing in the user.
    """

    id_token: str = Field(
        min_length=1,
        description="Google ID token received from the frontend."
    )


class RefreshTokenRequest(BaseModel):
    """
    Request schema for refreshing an expired access token.

    The client provides its refresh token to request a new
    access token without asking the user to log in again.
    """

    refresh_token: str = Field(
        min_length=1,
        description="Currently valid refresh token."
    )


class LogoutRequest(BaseModel):
    """
    Request schema for logging out.

    The refresh token identifies the session that should
    be revoked in the database.
    """

    refresh_token: str = Field(
        min_length=1,
        description="Refresh token belonging to the session."
    )


class TokenResponse(BaseModel):
    """
    Response schema returned after successful authentication.

    The frontend receives the tokens and token type.
    It can use the access token for protected API requests.
    """

    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    """
    Public user information returned by the backend.

    Sensitive fields such as password_hash and Google ID
    must never be included in this response.
    """

    id: str
    name: str
    email: EmailStr
    role: str
    is_active: bool

    # Allow Pydantic to populate fields from object attributes
    # when needed, while our service can explicitly map MongoDB data.
    model_config = ConfigDict(from_attributes=True)
