
/* ==========================================================
   auth/login.js — Backend Email/Password Authentication

   Responsibilities:
   1. Authenticate users through the FastAPI backend.
   2. Store the returned session tokens for API requests.
   3. Update the application with the authenticated user.
   4. Revoke the refresh session when the user logs out.

   Password verification is performed by the backend.
   No passwords are compared or stored in browser storage.
   ========================================================== */

(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, toast, clearSession, switchView } = Lumina;

  // Use the same origin because FastAPI serves our frontend
  // and exposes the authentication API on that same server.
  const AUTH_API = "/api/v1/auth";

  // Keep token keys consistent so other frontend modules
  // can use them when making authenticated API requests.
  const ACCESS_TOKEN_KEY = "lumina_access_token";
  const REFRESH_TOKEN_KEY = "lumina_refresh_token";

  /**
   * Send a JSON request to an authentication endpoint.
   *
   * Converts backend error responses into readable JavaScript
   * errors so the login interface can show useful messages.
   */
  async function authRequest(endpoint, options = {}) {
    const response = await fetch(`${AUTH_API}${endpoint}`, {
      method: options.method || "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    let result = {};

    try {
      result = await response.json();
    } catch {
      throw new Error("The server returned an invalid response.");
    }

    if (!response.ok) {
      throw new Error(
        result.detail ||
        result.message ||
        "Authentication request failed."
      );
    }

    return result;
  }

  /**
   * Save the authenticated session returned by FastAPI.
   *
   * The backend supplies the user profile and both tokens.
   * The frontend does not create or verify user credentials.
   */
  function establishSession(result) {
    const user = result.user;
    const tokens = result.tokens;

    if (
      !user ||
      !tokens ||
      !tokens.access_token ||
      !tokens.refresh_token
    ) {
      throw new Error("The server returned incomplete session data.");
    }

    // Store tokens for authenticated requests during this
    // browser tab's session.
    sessionStorage.setItem(
      ACCESS_TOKEN_KEY,
      tokens.access_token
    );

    sessionStorage.setItem(
      REFRESH_TOKEN_KEY,
      tokens.refresh_token
    );

    // Update the application's existing shared user state.
    Lumina.state.user = user;

    // Refresh the navigation and user-specific application UI.
    if (typeof Lumina.renderAppChrome === "function") {
      Lumina.renderAppChrome();
    }

    return user;
  }

  /**
   * Initialize the email/password login and logout controls.
   */
  Lumina.initLogin = function () {
    const loginForm = $("login-form");
    const logoutButton = $("logout-btn");

    // ------------------------------------------------------
    // EMAIL/PASSWORD LOGIN
    // ------------------------------------------------------

    if (loginForm) {
      loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const email = $("login-email").value.trim().toLowerCase();
        const password = $("login-password").value;

        if (!email || !password) {
          toast("Please enter your email and password.", "error");
          return;
        }

        const submitButton = loginForm.querySelector(
          'button[type="submit"]'
        );

        if (submitButton) {
          submitButton.disabled = true;
        }

        try {
          // Send credentials to FastAPI.
          // Password hashing and verification happen server-side.
          const result = await authRequest("/login", {
            body: {
              email: email,
              password: password
            }
          });

          const user = establishSession(result);

          // Open the editor only after authentication succeeds.
          switchView("editor");

          toast(
            `Welcome back, ${user.full_name || user.name || user.email}!`,
            "success"
          );

          // Clear the password field after successful login.
          $("login-password").value = "";

        } catch (error) {
          console.error("Login failed:", error);

          toast(
            error.message || "Unable to sign in. Please try again.",
            "error"
          );

        } finally {
          if (submitButton) {
            submitButton.disabled = false;
          }
        }
      });
    }

    // ------------------------------------------------------
    // LOGOUT
    // ------------------------------------------------------

    if (logoutButton) {
      logoutButton.addEventListener("click", async () => {
        const accessToken = sessionStorage.getItem(
          ACCESS_TOKEN_KEY
        );

        const refreshToken = sessionStorage.getItem(
          REFRESH_TOKEN_KEY
        );

        try {
          // Ask the backend to revoke the refresh-token session.
          if (refreshToken) {
            await authRequest("/logout", {
              body: {
                refresh_token: refreshToken
              },
              headers: accessToken
                ? {
                    Authorization: `Bearer ${accessToken}`
                  }
                : {}
            });
          }

        } catch (error) {
          // Even if the network request fails, remove the local
          // session so the user is not left signed in visually.
          console.error("Backend logout request failed:", error);

        } finally {
          // Remove both authentication tokens from this session.
          sessionStorage.removeItem(ACCESS_TOKEN_KEY);
          sessionStorage.removeItem(REFRESH_TOKEN_KEY);

          // Clear the existing application user and editor state.
          clearSession();

          toast("Logged out.", "info");
        }
      });
    }
  };
})();
