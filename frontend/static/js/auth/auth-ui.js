/* ==========================================================
   auth/auth-ui.js — Landing Camera Slideshow, Tabs & Shell Chrome
   ========================================================== */
(function () {
  "use strict";

  const { $, qsa, state } = window.Lumina;

  function showSlide(index) {
    const slides = qsa("#phone-slides .phone-slide");
    const dots = qsa("#phone-dots .phone-dot");
    if (!slides.length) return;
    state.slideIdx = ((index % slides.length) + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle("active", i === state.slideIdx));
    dots.forEach((d, i) => d.classList.toggle("active", i === state.slideIdx));
    const current = slides[state.slideIdx];
    $("slide-counter").textContent = `${String(state.slideIdx + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;
    $("slide-title").textContent = current.dataset.title || "";
    $("slide-desc").textContent = current.dataset.desc || "";
    const bar = $("slide-progress-fill");
    if (bar) {
      bar.classList.remove("running");
      void bar.offsetWidth;
      if (!state.slidePaused) bar.classList.add("running");
    }
  }

  function startSlideshow() {
    stopSlideshow();
    if (!qsa("#phone-slides .phone-slide").length) return;
    showSlide(state.slideIdx);
    state.slideTimer = setInterval(() => {
      if (!state.slidePaused && !$("auth-view").classList.contains("hidden")) {
        showSlide(state.slideIdx + 1);
      }
    }, 3000);
  }

  function stopSlideshow() {
    if (state.slideTimer) {
      clearInterval(state.slideTimer);
      state.slideTimer = null;
    }
  }

  function setAuthTab(mode) {
    qsa("[data-auth-tab]").forEach((b) => b.classList.toggle("active", b.dataset.authTab === mode));
    $("login-form").classList.toggle("hidden", mode !== "login");
    $("register-form").classList.toggle("hidden", mode !== "register");
  }

  function renderAppChrome() {
    if (!state.user) return window.Lumina.clearSession();
    stopSlideshow();
    $("auth-view").classList.add("hidden");
    $("google-modal").classList.add("hidden");
    $("forgot-modal").classList.add("hidden");
    $("app-shell").classList.remove("hidden");
    $("topbar-user").textContent = `${state.user.full_name} · ${state.user.role}`;
    qsa(".admin-only").forEach((el) => el.classList.toggle("hidden", state.user.role !== "admin"));
    $("export-format").value = state.user.default_format || "png";
    $("export-quality").value = state.user.default_quality || 92;
    $("export-quality-val").textContent = `${$("export-quality").value}%`;
  }

  function switchView(name) {
    qsa(".nav-link").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    qsa(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    $("main-nav").classList.remove("open");
    if (name === "history" && window.Lumina.loadHistory) window.Lumina.loadHistory();
    if (name === "batch" && window.Lumina.loadBatches) window.Lumina.loadBatches();
    if (name === "profile" && window.Lumina.loadProfile) window.Lumina.loadProfile();
    if (name === "admin" && window.Lumina.loadAdminDashboard) window.Lumina.loadAdminDashboard();
  }

  function initAuthUI() {
    const slides = qsa("#phone-slides .phone-slide");
    $("phone-dots").innerHTML = slides
      .map((_, i) => `<button type="button" class="phone-dot${i === 0 ? " active" : ""}" data-slide="${i}" aria-label="Show image ${i + 1}"></button>`)
      .join("");
    qsa("#phone-dots .phone-dot").forEach((dot) =>
      dot.addEventListener("click", () => { showSlide(Number(dot.dataset.slide)); startSlideshow(); })
    );
    const mockup = $("phone-mockup");
    if (mockup) {
      mockup.addEventListener("mouseenter", () => { state.slidePaused = true; $("slide-progress-fill").classList.remove("running"); });
      mockup.addEventListener("mouseleave", () => { state.slidePaused = false; showSlide(state.slideIdx); });
    }
    startSlideshow();

    $("nav-focus-login").addEventListener("click", () => $("login-email").focus());
    qsa("[data-auth-tab]").forEach((b) => b.addEventListener("click", () => setAuthTab(b.dataset.authTab)));
    qsa("[data-switch-auth]").forEach((b) => b.addEventListener("click", () => setAuthTab(b.dataset.switchAuth)));
    qsa("[data-toggle-pw]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const inp = $(btn.dataset.togglePw);
        const hide = inp.type === "password";
        inp.type = hide ? "text" : "password";
        btn.textContent = hide ? "Hide" : "Show";
      })
    );
  }

  Object.assign(window.Lumina, { showSlide, startSlideshow, stopSlideshow, setAuthTab, renderAppChrome, switchView, initAuthUI });
})();
