
"""
Authentication and authorization dependencies.

This module contains reusable functions for protecting API routes.

Authentication answers:
    Who is making this request?

Authorization answers:
    Is this user allowed to perform this action?

Protected routes use these dependencies to verify JWT access
tokens and check the user's permissions.
"""

from bson import ObjectId

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.security import decode_token
from app.core.database import get_database


# HTTPBearer extracts tokens from the Authorization header.
#
# Expected header:
# Authorization: Bearer <access_token>
#
# auto_error=False allows us to return our own consistent
# authentication error instead of FastAPI's default response.
bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(
        bearer_scheme
    ),
) -> dict:
    """
    Identify and return the currently authenticated user.

    This dependency must be included in any endpoint that requires
    a logged-in user.

    Validation steps:
    1. Check that a bearer token was provided.
    2. Verify the JWT signature and expiration.
    3. Confirm that the token is an access token.
    4. Validate the MongoDB user ID.
    5. Retrieve the user from MongoDB.
    6. Confirm that the account is active.

    Returns:
        The authenticated MongoDB user document.

    Raises:
        HTTPException: If authentication fails.
    """

    # A protected endpoint cannot be accessed without a token.
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials

    try:
        # Verify the token's signature and expiration.
        payload = decode_token(token)

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from error

    # A refresh token must never be accepted for API authorization.
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="An access token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id = payload.get("sub")

    # MongoDB user identifiers must be valid ObjectId values.
    if not user_id or not ObjectId.is_valid(user_id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user identifier.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Retrieve the latest account information from MongoDB.
    # We do not rely only on the role stored inside the JWT because
    # an administrator's permissions may have changed since login.
    user = await get_database()["users"].find_one({
        "_id": ObjectId(user_id)
    })

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Deactivated accounts must not access protected endpoints.
    if not user.get("is_active", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated.",
        )

    return user


async def get_current_admin(
    current_user: dict = Depends(get_current_user),
) -> dict:
    """
    Allow access only to authenticated administrators.

    This dependency first authenticates the user and then checks
    the user's current role in MongoDB.

    It should be used for administrative API endpoints.
    """

    if current_user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access is required.",
        )

    return current_user
