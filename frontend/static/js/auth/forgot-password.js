
/* ==========================================================
   auth/forgot-password.js — Secure Backend Password Reset

   This module manages the complete password-reset process.

   Step 1: User enters their registered email address.
           The backend sends a secure reset link by email.

   Step 2: User opens the email link.
           The reset token is read from the URL.

   Step 3: User enters and confirms a new password.
           The backend validates the token and updates
           the password securely.

   Security:
   - No passwords are stored in localStorage.
   - No OTP codes are generated in the browser.
   - Reset tokens are validated by the backend.
   - The backend handles token expiration and reuse.
   ========================================================== */

(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, toast, setAuthTab } = Lumina;

  // All password-reset requests use the existing FastAPI API.
  const AUTH_API = "/api/v1/auth";

  // Stores the temporary reset token received through the email URL.
  let activeResetToken = "";

  /* ----------------------------------------------------------
     Backend API helper

     Sends JSON requests to the authentication endpoints and
     converts unsuccessful responses into readable errors.
     ---------------------------------------------------------- */

  async function authRequest(endpoint, body) {
    const response = await fetch(`${AUTH_API}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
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
        "The password-reset request failed."
      );
    }

    return result;
  }

  /* ----------------------------------------------------------
     Modal and form helpers
     ---------------------------------------------------------- */

  // Display the email-entry form.
  function showRequestStep() {
    $("forgot-step1-form").classList.remove("hidden");
    $("forgot-step2-form").classList.add("hidden");
  }

  // Display the new-password form.
  function showPasswordStep() {
    $("forgot-step1-form").classList.add("hidden");
    $("forgot-step2-form").classList.remove("hidden");
  }

  // Open the modal.
  function openForgotModal() {
    $("forgot-modal").classList.remove("hidden");
    showRequestStep();
  }

  // Close the modal and clear temporary form information.
  function closeForgotModal() {
    $("forgot-modal").classList.add("hidden");

    $("forgot-step1-form").reset();
    $("forgot-step2-form").reset();

    activeResetToken = "";
  }

  /* ----------------------------------------------------------
     Step 1 — Request the password-reset email

     The backend intentionally returns a generic message
     regardless of whether an account exists. This prevents
     exposing registered email addresses.
     ---------------------------------------------------------- */

  async function requestResetLink(event) {
    event.preventDefault();

    const emailInput = $("forgot-email");
    const sendButton = $("forgot-send-btn");

    const email = emailInput.value.trim().toLowerCase();

    if (!email) {
      toast("Please enter your registered email address.", "error");
      return;
    }

    // Prevent repeated submissions while the request is processing.
    sendButton.disabled = true;
    sendButton.textContent = "Sending...";

    try {
      const result = await authRequest("/forgot-password", {
        email: email,
      });

      toast(
        result.message ||
        "If an account exists, a password-reset link has been sent.",
        "success"
      );

    } catch (error) {
      console.error("Password-reset request failed:", error);

      toast(
        error.message || "Unable to send the reset link.",
        "error"
      );

    } finally {
      // Restore the button even when the request fails.
      sendButton.disabled = false;
      sendButton.textContent = "Send Reset Link";
    }
  }

  /* ----------------------------------------------------------
     Step 2 — Reset the password

     The user reaches this step by opening the secure link
     received in their email.
     ---------------------------------------------------------- */

  async function submitNewPassword(event) {
    event.preventDefault();

    const newPassword = $("forgot-new-password").value;
    const confirmPassword = $("forgot-confirm-password").value;

    // A valid token is required before submitting a new password.
    if (!activeResetToken) {
      toast(
        "The reset link is missing or invalid. Please request a new one.",
        "error"
      );
      return;
    }

    // Match the password length restrictions used by the backend.
    if (newPassword.length < 8 || newPassword.length > 128) {
      toast(
        "Your password must contain between 8 and 128 characters.",
        "error"
      );
      return;
    }

    // Confirm both password fields match.
    if (newPassword !== confirmPassword) {
      toast("The passwords do not match.", "error");
      return;
    }

    const resetButton = $("forgot-reset-btn");

    resetButton.disabled = true;
    resetButton.textContent = "Resetting...";

    try {
      // Send the token and new password to the backend.
      const result = await authRequest("/reset-password", {
        token: activeResetToken,
        new_password: newPassword,
      });

      // Remove the one-time token from the browser address bar.
      window.history.replaceState(
        {},
        document.title,
        window.location.pathname
      );

      // Close the reset form after successful password update.
      closeForgotModal();

      // Return the user to the existing login interface.
      setAuthTab("login");

      toast(
        result.message || "Your password has been reset successfully.",
        "success"
      );

    } catch (error) {
      console.error("Password reset failed:", error);

      toast(
        error.message || "Unable to reset your password.",
        "error"
      );

    } finally {
      resetButton.disabled = false;
      resetButton.textContent = "Reset Password";
    }
  }

  /* ----------------------------------------------------------
     Initialization

     Connects the HTML elements to the password-reset handlers.
     ---------------------------------------------------------- */

  Lumina.initForgotPassword = function () {

    // Open the Forgot Password modal from the login screen.
    $("open-forgot-btn").addEventListener("click", (event) => {
      event.preventDefault();

      openForgotModal();

      // Pre-fill the email field when the login email is available.
      $("forgot-email").value = $("login-email").value.trim();
    });

    // Close the modal using its close button.
    $("close-forgot-modal").addEventListener(
      "click",
      closeForgotModal
    );

    // Close the modal when the user clicks outside its content.
    $("forgot-modal").addEventListener("click", (event) => {
      if (event.target === $("forgot-modal")) {
        closeForgotModal();
      }
    });

    // Connect the email form to the backend reset-request endpoint.
    $("forgot-step1-form").addEventListener(
      "submit",
      requestResetLink
    );

    // Connect the new-password form to the backend reset endpoint.
    $("forgot-step2-form").addEventListener(
      "submit",
      submitNewPassword
    );

    // Read the reset token when the user opens an email link.
    // Example: http://127.0.0.1:8000/?token=RESET_TOKEN
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get("token");

    if (token) {
      activeResetToken = token;

      // Automatically open the modal at the new-password step.
      $("forgot-modal").classList.remove("hidden");
      showPasswordStep();
    }
  };

})();
