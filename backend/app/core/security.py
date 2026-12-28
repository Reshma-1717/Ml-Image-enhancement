
"""
Security utilities for the Image Enhancement Application.

This module handles:
1. Secure password hashing and verification using Argon2id.
2. JWT access-token generation.
3. JWT refresh-token generation.
4. JWT token verification.
5. Refresh-token hashing for secure database storage.

Keeping these functions in one module makes security logic
reusable across authentication routes and services.
"""

import hashlib
import secrets

from datetime import datetime, timedelta, timezone

import jwt
from jwt.exceptions import InvalidTokenError
from pwdlib import PasswordHash

from app.core.config import settings


# PasswordHash.recommended() selects a secure password-hashing
# algorithm supported by pwdlib. We have installed Argon2 support,
# so this uses Argon2id as our password-hashing algorithm.
password_hasher = PasswordHash.recommended()


def hash_password(password: str) -> str:
    """
    Convert a plain-text password into a secure Argon2id hash.

    Why do we hash passwords?
    If the database is ever exposed, attackers should not be able
    to immediately read users' original passwords.

    Argon2id also uses a random salt, meaning identical passwords
    do not necessarily produce identical hashes.

    Args:
        password: Original password entered by the user.

    Returns:
        Secure password hash that can be stored in MongoDB.
    """

    return password_hasher.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    """
    Check whether a user's entered password matches the stored hash.

    We never decrypt a password because password hashes are
    designed to be one-way. Instead, Argon2id verifies the
    entered password against the existing hash.

    Args:
        password: Password entered during login.
        hashed_password: Argon2id hash retrieved from MongoDB.

    Returns:
        True if the password matches; otherwise, False.
    """

    return password_hasher.verify(password, hashed_password)


def create_access_token(user_id: str, role: str) -> str:
    """
    Generate a short-lived JWT access token.

    Access tokens are sent with protected API requests to identify
    the authenticated user and their role.

    The token contains:
    - sub: User's unique MongoDB ID.
    - role: User's application role.
    - type: Identifies this as an access token.
    - iat: Time when the token was created.
    - exp: Time when the token expires.

    Args:
        user_id: MongoDB ID of the authenticated user.
        role: User's permission level.

    Returns:
        Encoded JWT access token.
    """

    now = datetime.now(timezone.utc)

    # Calculate the expiration time using the configured lifetime.
    expires_at = now + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )

    # JWT payload contains claims used by the backend.
    payload = {
        "sub": user_id,
        "role": role,
        "type": "access",
        "iat": now,
        "exp": expires_at,
    }

    # Sign the token using our application secret key.
    # The signature allows the backend to detect token tampering.
    return jwt.encode(
        payload,
        settings.APP_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )


def create_refresh_token(user_id: str) -> tuple[str, str]:
    """
    Generate a longer-lived JWT refresh token.

    A refresh token allows a user to obtain a new access token
    without entering their password again.

    A unique JWT ID (jti) is generated for every refresh token.
    We can use this ID to identify and revoke individual sessions.

    Args:
        user_id: MongoDB ID of the authenticated user.

    Returns:
        A tuple containing:
        1. The encoded refresh token.
        2. Its unique JWT ID (jti).
    """

    now = datetime.now(timezone.utc)

    # Generate a cryptographically secure random identifier.
    token_id = secrets.token_urlsafe(32)

    # Refresh tokens have a longer lifetime than access tokens.
    expires_at = now + timedelta(
        days=settings.REFRESH_TOKEN_EXPIRE_DAYS
    )

    payload = {
        "sub": user_id,
        "jti": token_id,
        "type": "refresh",
        "iat": now,
        "exp": expires_at,
    }

    refresh_token = jwt.encode(
        payload,
        settings.APP_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )

    # Return the token and its ID so the authentication service
    # can create a corresponding session record in MongoDB.
    return refresh_token, token_id


def decode_token(token: str) -> dict:
    """
    Verify and decode a JWT token.

    JWT verification checks:
    - Whether the token's signature is valid.
    - Whether the token has expired.
    - Whether the token follows the expected algorithm.

    Args:
        token: Encoded JWT received from the client.

    Returns:
        Decoded JWT payload as a dictionary.

    Raises:
        ValueError: If the token is invalid, expired, or tampered with.
    """

    try:
        return jwt.decode(
            token,
            settings.APP_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )

    except InvalidTokenError as error:
        # Convert JWT library errors into a consistent application error.
        raise ValueError("Invalid or expired token.") from error


def hash_refresh_token(token: str) -> str:
    """
    Create a SHA-256 hash of a refresh token before database storage.

    We should not store the original refresh token in MongoDB.
    If the session collection is exposed, storing only its hash
    reduces the risk of attackers reusing active refresh tokens.

    The original token is presented by the client during refresh
    or logout, and its hash is compared with the stored hash.

    Args:
        token: Original encoded refresh token.

    Returns:
        SHA-256 hexadecimal hash of the token.
    """

    return hashlib.sha256(token.encode("utf-8")).hexdigest()
