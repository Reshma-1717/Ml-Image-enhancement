
/* ==========================================================
   auth/register.js — Backend User Registration

   Responsibilities:
   1. Collect the user's name, email, and password.
   2. Send registration details to the FastAPI backend.
   3. Display meaningful success or error messages.
   4. Switch to the login form after successful registration.

   Security:
   - Passwords are sent over the application's API connection.
   - Password hashing is handled by the backend using Argon2id.
   - No passwords or user accounts are stored in localStorage.
   - Registration does not automatically log the user in.
   ========================================================== */

(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, toast, setAuthTab } = Lumina;

  // All authentication endpoints share this API prefix.
  const AUTH_API = "/api/v1/auth";

  /**
   * Send a JSON request to the authentication API.
   *
   * The backend returns validation and authentication errors
   * through its "detail" field, which is displayed to the user.
   */
  async function sendRegistrationRequest(userData) {
    const response = await fetch(`${AUTH_API}/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(userData)
    });

    let result;

    try {
      result = await response.json();
    } catch {
      throw new Error("The server returned an invalid response.");
    }

    if (!response.ok) {
      throw new Error(
        result.detail ||
        result.message ||
        "Registration failed. Please try again."
      );
    }

    return result;
  }

  /**
   * Attach the registration handler to the signup form.
   */
  Lumina.initRegister = function () {
    const registerForm = $("register-form");

    if (!registerForm) {
      console.error("Registration form was not found.");
      return;
    }

    registerForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const name = $("reg-name").value.trim();
      const email = $("reg-email").value.trim().toLowerCase();
      const password = $("reg-password").value;

      // Perform basic checks before sending the request.
      // FastAPI independently validates these fields as well.
      if (name.length < 2 || name.length > 100) {
        toast("Name must contain between 2 and 100 characters.", "error");
        return;
      }

      if (!email) {
        toast("Please enter your email address.", "error");
        return;
      }

      if (password.length < 8 || password.length > 128) {
        toast("Password must contain between 8 and 128 characters.", "error");
        return;
      }

      const submitButton = registerForm.querySelector(
        'button[type="submit"]'
      );

      // Prevent duplicate registration requests while the server
      // is processing the current request.
      if (submitButton) {
        submitButton.disabled = true;
      }

      try {
        await sendRegistrationRequest({
          name: name,
          email: email,
          password: password
        });

        // Clear the password immediately after successful registration.
        $("reg-password").value = "";

        // Pre-fill the login email to make the next step easier.
        $("login-email").value = email;
        $("login-password").value = "";

        // Registration is complete; the user must now sign in.
        setAuthTab("login");

        toast(
          "Account registered successfully! Please sign in.",
          "success"
        );

      } catch (error) {
        console.error("Registration failed:", error);

        toast(
          error.message || "Unable to create your account.",
          "error"
        );

      } finally {
        // Re-enable the button whether the request succeeds or fails.
        if (submitButton) {
          submitButton.disabled = false;
        }
      }
    });
  };
})();
