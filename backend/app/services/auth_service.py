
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
8. Secure password-reset email delivery and verification.

API routes call these functions rather than implementing
authentication logic themselves.
"""

import os
import secrets
import hashlib
import smtplib

from datetime import datetime, timezone, timedelta
from email.message import EmailMessage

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

    The password is securely hashed using Argon2id before
    the account is saved in MongoDB.

    Registration does not automatically log the user in.
    The user must sign in separately after successful registration.
    """

    users = get_user_collection()
    normalized_email = str(data.email).lower().strip()

    # Prevent registration with an email that already exists.
    existing_user = await users.find_one({
        "email": normalized_email
    })

    if existing_user:
        raise ValueError("An account with this email already exists.")

    # Never store the original password in the database.
    password_hash = hash_password(data.password)

    # Create a standard user account.
    user_document = create_user_document(
        name=data.name,
        email=normalized_email,
        password_hash=password_hash,
        role="user",
    )

    try:
        await users.insert_one(user_document)

    except DuplicateKeyError as error:
        # The unique email index also protects against
        # simultaneous registration requests.
        raise ValueError(
            "An account with this email already exists."
        ) from error

    return {
        "message": "Account registered successfully.",
        "email": normalized_email,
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

    # Google-only accounts must use Google sign-in until
    # they establish a local password through password reset.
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


# ------------------------------------------------------------------
# USER PROFILE MANAGEMENT
# ------------------------------------------------------------------

async def get_user_profile(current_user: dict) -> dict:
    """
    Retrieve the latest profile information for the authenticated user.

    Fetching the user again ensures that the response reflects the
    latest database values rather than relying on an old token payload.
    """

    user_id = current_user.get("_id")

    if not user_id:
        raise ValueError("Authenticated user information is unavailable.")

    user = await get_user_collection().find_one({"_id": user_id})

    if not user or not user.get("is_active", False):
        raise ValueError("User account is unavailable.")

    return {
        "user": format_user_response(user),
        "auth_providers": get_auth_providers(user),
        "created_at": user.get("created_at"),
        "updated_at": user.get("updated_at"),
    }


async def update_user_profile(current_user: dict, name: str) -> dict:
    """
    Update the display name of the authenticated user.

    Only the name is editable through this endpoint. Email and role
    are intentionally excluded to protect account identity and access.
    """

    user_id = current_user.get("_id")
    normalized_name = name.strip()

    if not user_id:
        raise ValueError("Authenticated user information is unavailable.")

    if not normalized_name:
        raise ValueError("Name cannot be empty.")

    if len(normalized_name) > 100:
        raise ValueError("Name cannot exceed 100 characters.")

    users = get_user_collection()

    result = await users.update_one(
        {
            "_id": user_id,
            "is_active": True,
        },
        {
            "$set": {
                "name": normalized_name,
                "updated_at": datetime.now(timezone.utc),
            }
        },
    )

    if result.matched_count != 1:
        raise ValueError("User account is unavailable.")

    updated_user = await users.find_one({"_id": user_id})

    return {
        "message": "Profile updated successfully.",
        "user": format_user_response(updated_user),
    }


# ------------------------------------------------------------------
# CHANGE ACCOUNT PASSWORD
# ------------------------------------------------------------------

async def change_user_password(
    current_user: dict,
    current_password: str,
    new_password: str,
) -> dict:
    """
    Change the password of an authenticated local account.

    The current password must be verified before a new Argon2id
    password hash is stored. Google-only accounts cannot use this
    endpoint until they establish a local password.
    """

    user_id = current_user.get("_id")

    if not user_id:
        raise ValueError("Authenticated user information is unavailable.")

    if len(new_password) < 8:
        raise ValueError("New password must contain at least 8 characters.")

    if len(new_password) > 128:
        raise ValueError("New password cannot exceed 128 characters.")

    if current_password == new_password:
        raise ValueError("New password must be different from the current password.")

    users = get_user_collection()
    user = await users.find_one({
        "_id": user_id,
        "is_active": True,
    })

    if not user:
        raise ValueError("User account is unavailable.")

    stored_hash = user.get("password_hash")

    # A Google-only account has no local password to verify.
    if not stored_hash:
        raise ValueError(
            "This account uses Google authentication and has no local password."
        )

    if not verify_password(current_password, stored_hash):
        raise ValueError("Current password is incorrect.")

    # Hash the new password before saving it. Never store plain text.
    new_password_hash = hash_password(new_password)

    result = await users.update_one(
        {
            "_id": user_id,
            "password_hash": stored_hash,
            "is_active": True,
        },
        {
            "$set": {
                "password_hash": new_password_hash,
                "updated_at": datetime.now(timezone.utc),
            }
        },
    )

    # The hash condition prevents overwriting a password changed
    # concurrently by another request.
    if result.modified_count != 1:
        raise ValueError(
            "Password could not be changed. Please try again."
        )

    return {
        "message": "Password changed successfully."
    }


# ------------------------------------------------------------------
# PASSWORD RESET EMAIL DELIVERY
# ------------------------------------------------------------------

def send_password_reset_email(email: str, reset_link: str) -> None:
    """
    Send a password-reset link using the configured SMTP email account.

    SMTP credentials are read from environment variables. They are
    never stored in source code or returned through an API response.
    """

    smtp_host = os.getenv("SMTP_HOST")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_username = os.getenv("SMTP_USERNAME")
    smtp_password = os.getenv("SMTP_PASSWORD")
    sender_email = os.getenv("SMTP_FROM_EMAIL")
    frontend_url = os.getenv("FRONTEND_URL")

    if not all([
        smtp_host,
        smtp_username,
        smtp_password,
        sender_email,
        frontend_url,
    ]):
        raise RuntimeError(
            "Password-reset email is not configured. "
            "Please configure the SMTP environment variables."
        )

    message = EmailMessage()
    message["Subject"] = "Reset your Lumina Studio password"
    message["From"] = sender_email
    message["To"] = email

    message.set_content(
        f"""
Hello,

We received a request to reset your Lumina Studio password.

Use the following link to create a new password:

{reset_link}

This link expires in 15 minutes and can only be used once.

If you did not request this change, you can safely ignore this email.

Lumina Studio Team
"""
    )

    # Port 465 uses implicit SSL; other configured ports use STARTTLS.
    if smtp_port == 465:
        with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=20) as server:
            server.login(smtp_username, smtp_password)
            server.send_message(message)
    else:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(smtp_username, smtp_password)
            server.send_message(message)


# ------------------------------------------------------------------
# FORGOT PASSWORD
# ------------------------------------------------------------------

async def request_password_reset(email: str) -> None:
    """
    Generate a short-lived password-reset token and email its link.

    Only a SHA-256 hash of the token is stored in MongoDB.
    Both regular and Google-registered users can request reset links.

    The API does not reveal whether an email address has an account.
    """

    normalized_email = email.lower().strip()

    user = await get_user_collection().find_one({
        "email": normalized_email,
        "is_active": True,
    })

    # Do not reveal whether an account exists.
    # Google-only users are also eligible for password-reset emails.
    if not user:
        return

    raw_token = secrets.token_urlsafe(48)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=15)

    reset_collection = get_database()["password_reset_tokens"]

    # Invalidate any earlier unused reset tokens for this account.
    await reset_collection.update_many(
        {
            "user_id": str(user["_id"]),
            "used_at": None,
        },
        {
            "$set": {
                "used_at": now,
            }
        },
    )

    await reset_collection.insert_one({
        "user_id": str(user["_id"]),
        "token_hash": token_hash,
        "created_at": now,
        "expires_at": expires_at,
        "used_at": None,
    })

    frontend_url = os.getenv("FRONTEND_URL", "").rstrip("/")

    # The frontend is a single-page application.
    # Open its main page and let JavaScript read the reset token.
    reset_link = f"{frontend_url}/?token={raw_token}"

        # SMTP is synchronous, so run it in a worker thread rather than
    # blocking FastAPI's asynchronous event loop.
    try:
        await run_in_threadpool(
            send_password_reset_email,
            normalized_email,
            reset_link,
        )

    except Exception as error:
        # Print the actual SMTP failure for debugging.
        # Never print passwords or reset tokens.
        print(
            f"[PASSWORD RESET EMAIL ERROR] "
            f"{type(error).__name__}: {error}"
        )

        # Invalidate the reset token because email delivery failed.
        await reset_collection.update_one(
            {
                "token_hash": token_hash,
                "used_at": None,
            },
            {
                "$set": {
                    "used_at": datetime.now(timezone.utc),
                }
            },
        )

        # Pass the error to the API route.
        raise
# ------------------------------------------------------------------
# RESET PASSWORD USING EMAIL TOKEN
# ------------------------------------------------------------------

async def reset_user_password(token: str, new_password: str) -> None:
    """
    Validate a reset token and replace the account's password.

    The token must exist, be unused, and not be expired.
    Its database record is marked used before the password update
    to prevent the same reset link from being reused.

    Google-only accounts can use this verified email flow to
    establish their first local password.
    """

    if len(new_password) < 8:
        raise ValueError("Password must contain at least 8 characters.")

    if len(new_password) > 128:
        raise ValueError("Password cannot exceed 128 characters.")

    if not token or len(token) > 200:
        raise ValueError("Invalid or expired password-reset link.")

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)

    reset_collection = get_database()["password_reset_tokens"]

    # Atomically claim the token. Only one request can use it.
    reset_record = await reset_collection.find_one_and_update(
        {
            "token_hash": token_hash,
            "used_at": None,
            "expires_at": {"$gt": now},
        },
        {
            "$set": {
                "used_at": now,
            }
        },
        return_document=True,
    )

    if not reset_record:
        raise ValueError("Invalid or expired password-reset link.")

    user_id = reset_record.get("user_id")

    if not user_id or not ObjectId.is_valid(user_id):
        raise ValueError("Invalid password-reset account.")

    users = get_user_collection()

    user = await users.find_one({
        "_id": ObjectId(user_id),
        "is_active": True,
    })

    # A verified reset link can also establish a local password
    # for an account that previously used Google authentication only.
    if not user:
        raise ValueError("Password reset is unavailable for this account.")

    # Preserve existing authentication methods and add local login.
    # For example, a Google-only account becomes ["google", "local"].
    providers = get_auth_providers(user)

    if "local" not in providers:
        providers.append("local")

    new_password_hash = hash_password(new_password)

    result = await users.update_one(
        {
            "_id": user["_id"],
            "is_active": True,
        },
        {
            "$set": {
                "password_hash": new_password_hash,
                "auth_providers": providers,
                "auth_provider": "+".join(providers),
                "updated_at": now,
            }
        },
    )

    if result.modified_count != 1:
        raise ValueError(
            "Password could not be reset. Please request a new reset link."
        )

    # Revoke all existing refresh sessions after a password reset.
    # This forces the user to authenticate again on their devices.
    await get_session_collection().update_many(
        {
            "user_id": str(user["_id"]),
            "revoked_at": None,
        },
        {
            "$set": {
                "revoked_at": now,
            }
        },
    )
