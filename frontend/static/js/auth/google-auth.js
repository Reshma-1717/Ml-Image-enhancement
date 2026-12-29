
/* ==========================================================
   auth/google-auth.js — Real Google Sign-In Integration

   Responsibilities:
   1. Display the Google sign-in modal.
   2. Render Google's official sign-in button.
   3. Send Google's ID token to the FastAPI backend.
   4. Store the returned session tokens.
   5. Update Lumina's authenticated application state.

   Important:
   - No dummy Gmail accounts.
   - No locally generated passwords.
   - Google authentication is verified by the backend.
   ========================================================== */

(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, toast, switchView } = Lumina;

  // Must match GOOGLE_CLIENT_ID in backend/.env.
  const GOOGLE_CLIENT_ID =
    "176185430924-3ne42p7ue5c6e059a6g1cu6lvih4g1ib.apps.googleusercontent.com";

  // Keep token storage consistent with the normal login module.
  const ACCESS_TOKEN_KEY = "lumina_access_token";
  const REFRESH_TOKEN_KEY = "lumina_refresh_token";

  const AUTH_API = "/api/v1/auth";

  let googleInitialized = false;
  let googleButtonRendered = false;
  let googleRequestInProgress = false;

  /**
   * Sends Google's ID token to the backend.
   * The backend verifies the token with Google's verification library.
   */
  async function authenticateWithBackend(idToken) {
    const response = await fetch(`${AUTH_API}/google`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id_token: idToken,
      }),
    });

    let result;

    try {
      result = await response.json();
    } catch {
      throw new Error("The server returned an invalid response.");
    }

    if (!response.ok) {
      const message =
        result.detail ||
        result.message ||
        "Google sign-in failed. Please try again.";

      throw new Error(
        typeof message === "string"
          ? message
          : "Google sign-in failed. Please try again."
      );
    }

    return result;
  }

  /**
   * Establishes the same authenticated session structure used by login.js.
   */
  function establishGoogleSession(result) {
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

    // Store the backend-issued tokens, never a locally generated password.
    sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token);
    sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token);

    // Update the application state with the backend-authenticated user.
    Lumina.state.user = user;

    if (typeof Lumina.renderAppChrome === "function") {
      Lumina.renderAppChrome();
    }

    return user;
  }

  /**
   * Called by Google Identity Services after the user selects an account.
   */
  async function handleGoogleCredential(googleResponse) {
    if (googleRequestInProgress) return;

    if (!googleResponse || !googleResponse.credential) {
      toast("Google did not return a valid sign-in token.", "error");
      return;
    }

    googleRequestInProgress = true;

    const status = $("google-signin-status");

    if (status) {
      status.textContent = "Signing you in...";
    }

    try {
      // Send the signed Google ID token to our FastAPI backend.
      const result = await authenticateWithBackend(
        googleResponse.credential
      );

      // Save the session returned by our backend.
      const user = establishGoogleSession(result);

      // Close the modal after successful authentication.
      $("google-modal").classList.add("hidden");

      if (status) {
        status.textContent = "";
      }

      // Open the editor using the existing application navigation.
      switchView("editor");

      toast(`Welcome, ${user.full_name || user.email}!`, "success");
    } catch (error) {
      console.error("Google authentication error:", error);

      if (status) {
        status.textContent = error.message;
      }

      toast(error.message, "error");
    } finally {
      googleRequestInProgress = false;
    }
  }

  /**
   * Initializes Google's official Identity Services button.
   * Initialization happens once, even if the modal is opened repeatedly.
   */
  function initializeGoogleButton() {
    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      toast("Google sign-in could not load. Check your internet connection.", "error");
      return;
    }

    const container = $("google-signin-button");

    if (!container) {
      console.error("Google sign-in button container was not found.");
      return;
    }

    if (!googleInitialized) {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleGoogleCredential,
      });

      googleInitialized = true;
    }

    // Render the official Google button only once.
    if (!googleButtonRendered) {
      container.innerHTML = "";

      window.google.accounts.id.renderButton(container, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        width: 300,
      });

      googleButtonRendered = true;
    }
  }

  /**
   * Connects the existing modal controls to the real Google sign-in flow.
   */
  Lumina.initGoogleAuth = function () {
    const openButton = $("open-google-btn");
    const closeButton = $("close-google-modal");
    const modal = $("google-modal");

    if (!openButton || !closeButton || !modal) {
      console.error("Google sign-in modal elements are missing.");
      return;
    }

    openButton.addEventListener("click", () => {
      modal.classList.remove("hidden");
      initializeGoogleButton();
    });

    closeButton.addEventListener("click", () => {
      modal.classList.add("hidden");
    });

    // Close the modal when the user clicks outside its content.
    modal.addEventListener("click", (event) => {
      if (event.target === modal) {
        modal.classList.add("hidden");
      }
    });
  };
})();
