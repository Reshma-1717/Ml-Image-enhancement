/* ==========================================================
   auth/google-auth.js — Continue with Google Modal & Flow
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, qsa, toast, store, saveSession, addLog, switchView, uid } = Lumina;

  function signInGoogle(fullName, email) {
    const normalized = email.trim().toLowerCase();
    let user = store.users.find((u) => u.email.toLowerCase() === normalized);
    if (!user) {
      user = {
        id: Date.now(),
        full_name: fullName.trim(),
        email: normalized,
        password: btoa(uid("g")),
        role: "user",
        is_active: true,
        bio: "Signed in with Google",
        default_format: "png",
        default_quality: 92,
        created_at: new Date().toISOString(),
      };
      store.users.push(user);
    }
    if (!user.is_active) return toast("This account is suspended.", "error");
    saveSession(user);
    addLog("auth_google", "success", 0, { email: normalized });
    switchView("editor");
    toast(`Welcome, ${user.full_name}!`, "success");
  }

  Lumina.initGoogleAuth = function () {
    $("open-google-btn").addEventListener("click", () => $("google-modal").classList.remove("hidden"));
    $("close-google-modal").addEventListener("click", () => $("google-modal").classList.add("hidden"));
    $("google-modal").addEventListener("click", (e) => {
      if (e.target === $("google-modal")) $("google-modal").classList.add("hidden");
    });
    qsa("[data-g-email]").forEach((btn) =>
      btn.addEventListener("click", () => signInGoogle(btn.dataset.gName, btn.dataset.gEmail))
    );
    $("google-form").addEventListener("submit", (e) => {
      e.preventDefault();
      signInGoogle($("google-name").value, $("google-email").value);
    });
  };
})();
