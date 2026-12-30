/* ==========================================================
   auth/auth-ui.js — Landing Camera Slideshow, Tabs & Shell Chrome
   ========================================================== */

(function () {
  "use strict";

  const { $, qsa, state } = window.Lumina;

  // ----------------------------------------------------------
  // LANDING PAGE CAMERA SLIDESHOW
  // ----------------------------------------------------------

  function showSlide(index) {
    const slides = qsa("#phone-slides .phone-slide");
    const dots = qsa("#phone-dots .phone-dot");

    if (!slides.length) return;

    // Keep the slide index within the available slide range.
    state.slideIdx = ((index % slides.length) + slides.length) % slides.length;

    slides.forEach((slide, i) => {
      slide.classList.toggle("active", i === state.slideIdx);
    });

    dots.forEach((dot, i) => {
      dot.classList.toggle("active", i === state.slideIdx);
    });

    const current = slides[state.slideIdx];

    $("slide-counter").textContent =
      `${String(state.slideIdx + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;

    $("slide-title").textContent = current.dataset.title || "";
    $("slide-desc").textContent = current.dataset.desc || "";

    // Restart the progress animation whenever the slide changes.
    const bar = $("slide-progress-fill");

    if (bar) {
      bar.classList.remove("running");
      void bar.offsetWidth;

      if (!state.slidePaused) {
        bar.classList.add("running");
      }
    }
  }

  function startSlideshow() {
    stopSlideshow();

    if (!qsa("#phone-slides .phone-slide").length) return;

    showSlide(state.slideIdx);

    // Automatically advance slides while the authentication page is visible.
    state.slideTimer = setInterval(() => {
      if (
        !state.slidePaused &&
        !$("auth-view").classList.contains("hidden")
      ) {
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

  // ----------------------------------------------------------
  // LOGIN AND REGISTRATION TAB MANAGEMENT
  // ----------------------------------------------------------

  function setAuthTab(mode) {
    // Highlight only the currently selected authentication tab.
    qsa("[data-auth-tab]").forEach((button) => {
      button.classList.toggle("active", button.dataset.authTab === mode);
    });

    const loginForm = $("login-form");
    const registerForm = $("register-form");

    // Explicitly control which authentication form is visible.
    if (loginForm) {
      loginForm.classList.toggle("hidden", mode !== "login");
    }

    if (registerForm) {
      registerForm.classList.toggle("hidden", mode !== "register");
    }
  }

  // ----------------------------------------------------------
  // APPLICATION HEADER AND USER SESSION DISPLAY
  // ----------------------------------------------------------

  function renderAppChrome() {
    if (!state.user) {
      return window.Lumina.clearSession();
    }

    stopSlideshow();

    $("auth-view").classList.add("hidden");
    $("google-modal").classList.add("hidden");
    $("forgot-modal").classList.add("hidden");

    $("app-shell").classList.remove("hidden");

    // Display the signed-in user's name and role.
    $("topbar-user").textContent =
  `${state.user.name || state.user.full_name || state.user.email || "User"} · ${state.user.role || "user"}`;
    // Show administrator navigation only for administrator accounts.
    qsa(".admin-only").forEach((element) => {
      element.classList.toggle("hidden", state.user.role !== "admin");
    });

    $("export-format").value = state.user.default_format || "png";
    $("export-quality").value = state.user.default_quality || 92;

    $("export-quality-val").textContent =
      `${$("export-quality").value}%`;
  }

  // ----------------------------------------------------------
  // APPLICATION NAVIGATION
  // ----------------------------------------------------------

  function switchView(name) {
    qsa(".nav-link").forEach((button) => {
      button.classList.toggle("active", button.dataset.view === name);
    });

    qsa(".view").forEach((view) => {
      view.classList.toggle("active", view.id === `view-${name}`);
    });

    $("main-nav").classList.remove("open");

    // Load view-specific information when the corresponding page opens.
    if (name === "history" && window.Lumina.loadHistory) {
      window.Lumina.loadHistory();
    }

    if (name === "batch" && window.Lumina.loadBatches) {
      window.Lumina.loadBatches();
    }

    if (name === "profile" && window.Lumina.loadProfile) {
      window.Lumina.loadProfile();
    }

    if (name === "admin" && window.Lumina.loadAdminDashboard) {
      window.Lumina.loadAdminDashboard();
    }
  }

  // ----------------------------------------------------------
  // INITIALIZE AUTHENTICATION PAGE EVENTS
  // ----------------------------------------------------------

  function initAuthUI() {
    const slides = qsa("#phone-slides .phone-slide");

    // Generate navigation dots for the landing-page slideshow.
    $("phone-dots").innerHTML = slides
      .map(
        (_, i) =>
          `<button type="button" class="phone-dot${i === 0 ? " active" : ""}" data-slide="${i}" aria-label="Show image ${i + 1}"></button>`
      )
      .join("");

    qsa("#phone-dots .phone-dot").forEach((dot) => {
      dot.addEventListener("click", () => {
        showSlide(Number(dot.dataset.slide));
        startSlideshow();
      });
    });

    // Pause the slideshow while the user interacts with the camera mockup.
    const mockup = $("phone-mockup");

    if (mockup) {
      mockup.addEventListener("mouseenter", () => {
        state.slidePaused = true;
        $("slide-progress-fill").classList.remove("running");
      });

      mockup.addEventListener("mouseleave", () => {
        state.slidePaused = false;
        showSlide(state.slideIdx);
      });
    }

    startSlideshow();

    // Show only the Sign In form when the authentication page first loads.
    setAuthTab("login");

    // Focus the email field when the navigation login shortcut is clicked.
    $("nav-focus-login").addEventListener("click", () => {
      $("login-email").focus();
    });

    // Switch between Sign In and Create Account using the tab buttons.
    qsa("[data-auth-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        setAuthTab(button.dataset.authTab);
      });
    });

    // Support links inside the forms that switch to the other form.
    qsa("[data-switch-auth]").forEach((button) => {
      button.addEventListener("click", () => {
        setAuthTab(button.dataset.switchAuth);
      });
    });

    // Toggle password visibility without changing the input value.
    qsa("[data-toggle-pw]").forEach((button) => {
      button.addEventListener("click", () => {
        const input = $(button.dataset.togglePw);
        const hide = input.type === "password";

        input.type = hide ? "text" : "password";
        button.textContent = hide ? "Hide" : "Show";
      });
    });
  }

  // ----------------------------------------------------------
  // EXPOSE FUNCTIONS TO THE MAIN LUMINA APPLICATION
  // ----------------------------------------------------------

  Object.assign(window.Lumina, {
    showSlide,
    startSlideshow,
    stopSlideshow,
    setAuthTab,
    renderAppChrome,
    switchView,
    initAuthUI
  });

})();