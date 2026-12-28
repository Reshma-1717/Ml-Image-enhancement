/* ==========================================================
   auth/forgot-password.js — Real-Time 6-Digit OTP Password Reset
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, toast, store, saveStore, addLog, setAuthTab } = Lumina;

  let timerInterval = null;
  let activeEmail = "";

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer(seconds) {
    stopTimer();
    let left = seconds;
    const render = () => {
      const m = String(Math.floor(left / 60)).padStart(2, "0");
      const s = String(left % 60).padStart(2, "0");
      $("forgot-timer").textContent = `${m}:${s}`;
    };
    render();
    timerInterval = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        stopTimer();
        $("forgot-timer").textContent = "expired";
      } else {
        render();
      }
    }, 1000);
  }

  function requestOtp(email) {
    const normalized = email.trim().toLowerCase();
    const user = store.users.find((u) => u.email.toLowerCase() === normalized);
    if (!user) return toast("No account found with that email address.", "error");
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    store.resets[normalized] = { otp, expires_at: Date.now() + 600000 };
    saveStore();
    activeEmail = normalized;
    $("forgot-email-display").textContent = normalized;
    $("forgot-step1-form").classList.add("hidden");
    $("forgot-step2-form").classList.remove("hidden");
    const banner = $("forgot-otp-banner");
    banner.innerHTML = `Your real-time reset code: <strong>${otp}</strong>`;
    banner.classList.remove("hidden");
    $("forgot-otp").value = otp;
    startTimer(600);
    addLog("auth_forgot_password", "success", 0, { email: normalized });
    toast("6-digit verification code generated!", "success");
  }

  Lumina.initForgotPassword = function () {
    const close = () => {
      stopTimer();
      $("forgot-modal").classList.add("hidden");
    };
    $("open-forgot-btn").addEventListener("click", () => {
      $("forgot-email").value = $("login-email").value.trim();
      $("forgot-step1-form").classList.remove("hidden");
      $("forgot-step2-form").classList.add("hidden");
      $("forgot-otp").value = "";
      $("forgot-new-password").value = "";
      $("forgot-confirm-password").value = "";
      $("forgot-modal").classList.remove("hidden");
    });
    $("close-forgot-modal").addEventListener("click", close);
    $("forgot-modal").addEventListener("click", (e) => {
      if (e.target === $("forgot-modal")) close();
    });
    $("forgot-step1-form").addEventListener("submit", (e) => {
      e.preventDefault();
      requestOtp($("forgot-email").value);
    });
    $("forgot-resend-btn").addEventListener("click", () => {
      if (activeEmail) requestOtp(activeEmail);
    });
    $("forgot-change-email-btn").addEventListener("click", () => {
      stopTimer();
      $("forgot-step2-form").classList.add("hidden");
      $("forgot-step1-form").classList.remove("hidden");
    });
    $("forgot-step2-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const np = $("forgot-new-password").value;
      const cp = $("forgot-confirm-password").value;
      if (np !== cp) return toast("Passwords do not match.", "error");
      const rec = store.resets[activeEmail];
      if (!rec || rec.expires_at < Date.now()) return toast("Verification code expired. Request a new one.", "error");
      if ($("forgot-otp").value.trim() !== rec.otp) return toast("Invalid 6-digit verification code.", "error");
      const user = store.users.find((u) => u.email.toLowerCase() === activeEmail);
      if (user) {
        user.password = btoa(np);
        delete store.resets[activeEmail];
        saveStore();
      }
      addLog("auth_password_reset", "success", 0, { email: activeEmail });
      close();
      setAuthTab("login");
      $("login-email").value = activeEmail;
      $("login-password").value = "";
      $("login-password").focus();
      toast("Password reset! Sign in with your new password.", "success");
    });
  };
})();
