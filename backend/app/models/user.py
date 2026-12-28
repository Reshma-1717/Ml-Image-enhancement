
"""
User model utilities.

This module creates MongoDB documents for application users.

The application supports:
- Local authentication using email and password.
- Google authentication using a verified Google account.
- Accounts that support both authentication methods.

Only password hashes are stored. Original passwords are
never saved in the database.
"""

from datetime import datetime, timezone

from bson import ObjectId


def create_user_document(
    name: str,
    email: str,
    password_hash: str | None = None,
    google_id: str | None = None,
    role: str = "user",
) -> dict:
    """
    Build a new user document ready for MongoDB insertion.

    Args:
        name: User's display name.
        email: User's email address.
        password_hash: Argon2id password hash, if using local login.
        google_id: Verified Google account ID, if using Google login.
        role: Permission level assigned by the backend.

    Returns:
        MongoDB-compatible user document.
    """

    now = datetime.now(timezone.utc)

    # Normalize the email to prevent duplicate accounts caused
    # by capitalization differences or accidental spaces.
    normalized_email = email.lower().strip()

    # Record every authentication method available to this account.
    auth_providers = []

    if password_hash:
        auth_providers.append("local")

    if google_id:
        auth_providers.append("google")

    return {
        # MongoDB's unique identifier for this user.
        "_id": ObjectId(),

        # Basic account information.
        "name": name.strip(),
        "email": normalized_email,

        # Never store the original password.
        "password_hash": password_hash,

        # Google's stable identifier, if the account is linked.
        "google_id": google_id,

        # An account can support one or multiple login methods.
        "auth_providers": auth_providers,

        # Retained for compatibility with earlier project code.
        "auth_provider": "+".join(auth_providers),

        # Public registration always receives the normal user role.
        # Administrative roles must be assigned through trusted code.
        "role": role,

        # Inactive users cannot authenticate.
        "is_active": True,

        # Store timestamps in UTC.
        "created_at": now,
        "updated_at": now,
    }
