
"""
Authentication service for the Image Enhancement Application.

This module contains the business logic for:
1. Email/password registration and login.
2. Google registration and login.
3. Linking verified Google identities to existing accounts.
4. Access-token and refresh-token generation.
5. Refresh-token session management.
6. Refresh-token rotation.
7. Logout through session revocation.

API routes call these functions rather than implementing
authentication logic themselves.
"""

from datetime import datetime, timezone

from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

from app.core.database import get_database
from app.core.security import (
    hash_password,
    verify_password,
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_refresh_token,
)
from app.models.user import create_user_document
from app.schemas.auth import UserRegister, UserLogin
from app.services.google_auth import verify_google_id_token


# ------------------------------------------------------------------
# DATABASE COLLECTION ACCESS
# ------------------------------------------------------------------

def get_user_collection():
    """Return the MongoDB users collection."""
    return get_database()["users"]


def get_session_collection():
    """Return the MongoDB refresh-token sessions collection."""
    return get_database()["refresh_sessions"]


# ------------------------------------------------------------------
# PUBLIC USER INFORMATION
# ------------------------------------------------------------------

def format_user_response(user: dict) -> dict:
    """
    Convert a MongoDB user document into safe public information.

    Sensitive information such as password hashes and Google IDs
    must never be included in API responses.
    """

    return {
        "id": str(user["_id"]),
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "is_active": user["is_active"],
    }


# ------------------------------------------------------------------
# AUTHENTICATION PROVIDER MANAGEMENT
# ------------------------------------------------------------------

def get_auth_providers(user: dict) -> list[str]:
    """
    Return the authentication providers associated with an account.

    Older user documents may not contain auth_providers.
    In that case, infer the available methods from their stored
    password hash and Google account ID.
    """

    providers = user.get("auth_providers")

    if providers:
        return list(dict.fromkeys(providers))

    # Compatibility with accounts created before auth_providers
    # was introduced.
    providers = []

    if user.get("password_hash"):
        providers.append("local")

    if user.get("google_id"):
        providers.append("google")

    return providers


# ------------------------------------------------------------------
# TOKEN AND SESSION CREATION
# ------------------------------------------------------------------

async def create_user_session(user: dict) -> dict:
    """
    Generate authentication tokens and store a refresh session.

    The original refresh token is returned to the client.
    Only its SHA-256 hash is stored in MongoDB.
    """

    user_id = str(user["_id"])

    # Access tokens are short-lived and identify the authenticated user.
    access_token = create_access_token(
        user_id=user_id,
        role=user["role"],
    )

    # Refresh tokens have a longer lifetime and identify a session.
    refresh_token, token_id = create_refresh_token(user_id)

    # Read the expiry time from the generated token.
    token_payload = decode_token(refresh_token)

    session_document = {
        "user_id": user_id,
        "token_id": token_id,
        "token_hash": hash_refresh_token(refresh_token),
        "created_at": datetime.now(timezone.utc),
        "expires_at": datetime.fromtimestamp(
            token_payload["exp"],
            tz=timezone.utc,
        ),
        "revoked_at": None,
    }

    # Persist the session so that logout and refresh can validate it.
    await get_session_collection().insert_one(session_document)

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
    }


# ------------------------------------------------------------------
# EMAIL/PASSWORD REGISTRATION
# ------------------------------------------------------------------

async def register_user(data: UserRegister) -> dict:
    """
    Register a new user with an email address and password.

    The password is hashed before it is stored in MongoDB.
    """

    users = get_user_collection()
    normalized_email = str(data.email).lower().strip()

    # Check whether the email already belongs to an account.
    existing_user = await users.find_one({
        "email": normalized_email
    })

    if existing_user:
        raise ValueError("An account with this email already exists.")

    # Convert the password into a secure Argon2id hash.
    password_hash = hash_password(data.password)

    user_document = create_user_document(
        name=data.name,
        email=normalized_email,
        password_hash=password_hash,
        role="user",
    )

    try:
        result = await users.insert_one(user_document)

    except DuplicateKeyError as error:
        # The unique MongoDB email index protects against
        # simultaneous registration requests.
        raise ValueError(
            "An account with this email already exists."
        ) from error

    user_document["_id"] = result.inserted_id

    # Automatically create a login session after registration.
    tokens = await create_user_session(user_document)

    return {
        "user": format_user_response(user_document),
        "tokens": tokens,
    }


# ------------------------------------------------------------------
# EMAIL/PASSWORD LOGIN
# ------------------------------------------------------------------

async def login_user(data: UserLogin) -> dict:
    """Authenticate an existing user with email and password."""

    users = get_user_collection()
    normalized_email = str(data.email).lower().strip()

    user = await users.find_one({
        "email": normalized_email
    })

    # Use a generic error to avoid revealing whether an email
    # address is registered.
    if not user:
        raise ValueError("Invalid email or password.")

    if not user.get("is_active", False):
        raise ValueError("This account has been deactivated.")

    stored_password_hash = user.get("password_hash")

    # Google-only accounts must use Google sign-in.
    if not stored_password_hash:
        raise ValueError(
            "This account uses Google authentication. "
            "Please sign in with Google."
        )

    if not verify_password(data.password, stored_password_hash):
        raise ValueError("Invalid email or password.")

    tokens = await create_user_session(user)

    return {
        "user": format_user_response(user),
        "tokens": tokens,
    }


# ------------------------------------------------------------------
# GOOGLE REGISTRATION AND LOGIN
# ------------------------------------------------------------------

async def google_login(token: str) -> dict:
    """
    Register or authenticate a user through Google.

    Google account information is trusted only after the backend
    independently verifies the Google ID token.

    A verified Google email can be linked to an existing account
    with the same normalized email address.
    """

    users = get_user_collection()

    # Google token verification performs synchronous network I/O.
    # Running it in a worker thread avoids blocking FastAPI's event loop.
    google_info = await run_in_threadpool(
        verify_google_id_token,
        token,
    )

    google_id = google_info["sub"]
    normalized_email = google_info["email"].lower().strip()
    google_name = (
        google_info.get("name")
        or normalized_email.split("@")[0]
    )

    # --------------------------------------------------------------
    # CASE 1: GOOGLE ID IS ALREADY LINKED
    # --------------------------------------------------------------

    user = await users.find_one({
        "google_id": google_id
    })

    if user:
        if not user.get("is_active", False):
            raise ValueError("This account has been deactivated.")

        tokens = await create_user_session(user)

        return {
            "user": format_user_response(user),
            "tokens": tokens,
        }

    # --------------------------------------------------------------
    # CASE 2: EMAIL ALREADY BELONGS TO AN ACCOUNT
    # --------------------------------------------------------------

    user = await users.find_one({
        "email": normalized_email
    })

    if user:
        if not user.get("is_active", False):
            raise ValueError("This account has been deactivated.")

        # Never overwrite a different Google identity already linked
        # to this account.
        if user.get("google_id") and user["google_id"] != google_id:
            raise ValueError(
                "This email is already linked to another Google account."
            )

        providers = get_auth_providers(user)

        if "google" not in providers:
            providers.append("google")

        if "local" not in providers and user.get("password_hash"):
            providers.append("local")

        try:
            # Update only if no Google identity is already linked.
            # This condition protects against concurrent account-linking
            # requests overwriting each other's Google identity.
            await users.update_one(
                {
                    "_id": user["_id"],
                    "$or": [
                        {"google_id": None},
                        {"google_id": {"$exists": False}},
                    ],
                },
                {
                    "$set": {
                        "google_id": google_id,
                        "auth_providers": providers,
                        "auth_provider": "+".join(providers),
                        "updated_at": datetime.now(timezone.utc),
                    }
                },
            )

        except DuplicateKeyError as error:
            raise ValueError(
                "This Google account is already linked to another user."
            ) from error

        # Re-read the record because another request may have
        # changed it while this request was executing.
        user = await users.find_one({
            "_id": user["_id"]
        })

        if not user or user.get("google_id") != google_id:
            raise ValueError(
                "This account could not be linked to the Google account."
            )

        tokens = await create_user_session(user)

        return {
            "user": format_user_response(user),
            "tokens": tokens,
        }

    # --------------------------------------------------------------
    # CASE 3: CREATE A NEW GOOGLE ACCOUNT
    # --------------------------------------------------------------

    user_document = create_user_document(
        name=google_name,
        email=normalized_email,
        password_hash=None,
        google_id=google_id,
        role="user",
    )

    try:
        result = await users.insert_one(user_document)
        user_document["_id"] = result.inserted_id

    except DuplicateKeyError as error:
        # Another request may have created the account concurrently.
        user_document = await users.find_one({
            "google_id": google_id
        })

        if not user_document:
            raise ValueError(
                "An account with this email already exists."
            ) from error

    if not user_document.get("is_active", False):
        raise ValueError("This account has been deactivated.")

    tokens = await create_user_session(user_document)

    return {
        "user": format_user_response(user_document),
        "tokens": tokens,
    }


# ------------------------------------------------------------------
# REFRESH ACCESS TOKEN
# ------------------------------------------------------------------

async def refresh_access_token(refresh_token: str) -> dict:
    """
    Validate a refresh token and rotate its session.

    The old session is revoked before a replacement session is created.
    A previously rotated token cannot be used again.
    """

    try:
        payload = decode_token(refresh_token)
    except ValueError as error:
        raise ValueError(
            "Invalid or expired refresh token."
        ) from error

    if payload.get("type") != "refresh":
        raise ValueError("A refresh token is required.")

    user_id = payload.get("sub")
    token_id = payload.get("jti")

    if not user_id or not token_id:
        raise ValueError("Invalid refresh token.")

    if not ObjectId.is_valid(user_id):
        raise ValueError("Invalid user identifier.")

    sessions = get_session_collection()

    # Find the exact active session represented by this token.
    session = await sessions.find_one({
        "user_id": user_id,
        "token_id": token_id,
        "token_hash": hash_refresh_token(refresh_token),
        "revoked_at": None,
        "expires_at": {
            "$gt": datetime.now(timezone.utc)
        },
    })

    if not session:
        raise ValueError("Refresh session is invalid or revoked.")

    user = await get_user_collection().find_one({
        "_id": ObjectId(user_id)
    })

    if not user or not user.get("is_active", False):
        raise ValueError("User account is unavailable.")

    # Atomic update prevents the same session being rotated twice.
    revoke_result = await sessions.update_one(
        {
            "_id": session["_id"],
            "revoked_at": None,
        },
        {
            "$set": {
                "revoked_at": datetime.now(timezone.utc)
            }
        },
    )

    if revoke_result.modified_count != 1:
        raise ValueError("Refresh token has already been used.")

    return await create_user_session(user)


# ------------------------------------------------------------------
# USER LOGOUT
# ------------------------------------------------------------------

async def logout_user(refresh_token: str) -> dict:
    """
    Revoke the refresh-token session associated with the client.

    Once revoked, the refresh token cannot be used to obtain
    another access token.
    """

    try:
        payload = decode_token(refresh_token)
    except ValueError as error:
        raise ValueError(
            "Invalid or expired refresh token."
        ) from error

    if payload.get("type") != "refresh":
        raise ValueError("A refresh token is required.")

    user_id = payload.get("sub")
    token_id = payload.get("jti")

    if not user_id or not token_id:
        raise ValueError("Invalid refresh token.")

    result = await get_session_collection().update_one(
        {
            "user_id": user_id,
            "token_id": token_id,
            "token_hash": hash_refresh_token(refresh_token),
            "revoked_at": None,
        },
        {
            "$set": {
                "revoked_at": datetime.now(timezone.utc)
            }
        },
    )

    if result.modified_count != 1:
        raise ValueError("Session is already revoked or unavailable.")

    return {
        "message": "Logged out successfully."
    }
