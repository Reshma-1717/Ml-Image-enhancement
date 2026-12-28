/* ==========================================================
   auth/register.js — New Account Registration
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, toast, store, saveSession, addLog, switchView } = Lumina;

  Lumina.initRegister = function () {
    $("register-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const email = $("reg-email").value.trim().toLowerCase();
      if (store.users.some((u) => u.email.toLowerCase() === email)) {
        return toast("Email already registered.", "error");
      }
      const user = {
        id: Date.now(),
        full_name: $("reg-name").value.trim(),
        email,
        password: btoa($("reg-password").value),
        role: "user",
        is_active: true,
        bio: "",
        default_format: "png",
        default_quality: 92,
        created_at: new Date().toISOString(),
      };
      store.users.push(user);
      saveSession(user);
      addLog("auth_register");
      switchView("editor");
      toast("Account created!", "success");
    });
  };
})();
