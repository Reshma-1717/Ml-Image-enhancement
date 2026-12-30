
"""
Google authentication utilities.

This module verifies Google ID tokens received from the frontend.

The frontend handles the Google sign-in interface, but the backend
must verify the ID token before trusting the user's identity.

Google's verification checks the token signature, expiration,
issuer, and audience (our registered Google OAuth client ID).
"""

import ssl

import requests
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request
from google.oauth2 import id_token
from requests.adapters import HTTPAdapter

from app.core.config import settings


class _SystemTrustAdapter(HTTPAdapter):
    """
    HTTPS adapter that verifies certificates against the operating system's
    trust store instead of only certifi's bundled CA list.

    This keeps full TLS verification enabled while supporting environments
    with locally trusted root CAs (for example, corporate or antivirus
    HTTPS inspection roots installed in the OS certificate store).
    """

    def _ssl_context(self) -> ssl.SSLContext:
        return ssl.create_default_context()

    def init_poolmanager(self, *args, **kwargs):
        kwargs["ssl_context"] = self._ssl_context()
        return super().init_poolmanager(*args, **kwargs)

    def proxy_manager_for(self, *args, **kwargs):
        kwargs["ssl_context"] = self._ssl_context()
        return super().proxy_manager_for(*args, **kwargs)

    def cert_verify(self, conn, url, verify, cert):
        if verify is True:
            conn.cert_reqs = "CERT_REQUIRED"
            conn.ca_certs = None
            conn.ca_cert_dir = None
            return
        super().cert_verify(conn, url, verify, cert)


def verify_google_id_token(token: str) -> dict:
    """
    Verify a Google ID token and return its user information.

    Args:
        token: ID token received from the frontend after Google sign-in.

    Returns:
        Verified Google account information, including:
        - sub: Google's unique identifier for the account.
        - email: Verified email address.
        - email_verified: Whether Google verified the email.
        - name: User's display name.

    Raises:
        RuntimeError: If the Google OAuth client ID is not configured.
        ValueError: If the token is invalid or the email is unverified.
    """

    # The backend must know which Google application issued the token.
    # This value must match the OAuth client ID used by the frontend.
    if not settings.GOOGLE_CLIENT_ID:
        raise RuntimeError(
            "Google authentication is not configured. "
            "Set GOOGLE_CLIENT_ID in the backend .env file."
        )

    try:
        # Ask Google's authentication library to verify the token.
        # This checks its signature, expiration, issuer, and audience.
        # The audience check ensures the token belongs to our application.
        with requests.Session() as session:
            session.mount("https://", _SystemTrustAdapter())
            user_info = id_token.verify_oauth2_token(
                token,
                Request(session=session),
                settings.GOOGLE_CLIENT_ID,
            )

    except (ValueError, GoogleAuthError) as error:
        # Do not accept tokens that fail Google's verification.
        raise ValueError("Invalid Google ID token.") from error

    # Google must confirm that the account's email address is verified.
    if not user_info.get("email_verified", False):
        raise ValueError("Google email address is not verified.")

    # Ensure the token contains the minimum identity information
    # needed to create or locate a user account.
    if not user_info.get("sub") or not user_info.get("email"):
        raise ValueError("Google account information is incomplete.")

    return user_info
