/* ==========================================================
   auth/login.js — Email/Password Sign-In & Logout
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, toast, store, saveSession, clearSession, addLog, switchView } = Lumina;

  Lumina.initLogin = function () {
    const adminBtn = $("fill-admin-btn");
    if (adminBtn) {
      adminBtn.addEventListener("click", () => {
        $("login-email").value = "admin@lumina.local";
        $("login-password").value = "Admin@12345";
      });
    }

    $("login-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const email = $("login-email").value.trim().toLowerCase();
      const pw = $("login-password").value;
      const user = store.users.find((u) => u.email.toLowerCase() === email && u.password === btoa(pw));
      if (!user) return toast("Invalid email or password.", "error");
      if (!user.is_active) return toast("Account suspended by administrator.", "error");
      saveSession(user);
      addLog("auth_login");
      switchView("editor");
      toast(`Welcome back, ${user.full_name}!`, "success");
    });

    $("logout-btn").addEventListener("click", () => {
      addLog("auth_logout");
      clearSession();
      toast("Logged out.", "info");
    });
  };
})();
