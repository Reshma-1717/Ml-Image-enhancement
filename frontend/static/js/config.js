/* ==========================================================
   config.js — Shared App Constants, Defaults, State & Helpers
   ========================================================== */
(function () {
  "use strict";

  const Lumina = (window.Lumina = window.Lumina || {});

  Lumina.STORE_KEY = "lumina_studio_store_v1";
  Lumina.ASSETS_DIR = "static/assets/images/";

  Lumina.ADJUST_TOOLS = [
    { key: "denoise", label: "Noise Red.", icon: "◌", min: 0, max: 100, suffix: "" },
    { key: "portrait_light", label: "Portrait Light", icon: "◐", min: 0, max: 100, suffix: "" },
    { key: "brightness", label: "Brightness", icon: "☀", min: -100, max: 100, suffix: "" },
    { key: "contrast", label: "Contrast", icon: "◑", min: -100, max: 100, suffix: "" },
    { key: "adaptive_contrast", label: "Tone", icon: "△", min: 0, max: 100, suffix: "" },
    { key: "black_point", label: "Black point", icon: "●", min: -100, max: 100, suffix: "" },
    { key: "white_point", label: "White point", icon: "○", min: -100, max: 100, suffix: "" },
    { key: "highlights", label: "Highlights", icon: "✧", min: -100, max: 100, suffix: "" },
    { key: "shadows", label: "Shadows", icon: "◔", min: -100, max: 100, suffix: "" },
    { key: "saturation", label: "Saturation", icon: "◈", min: -100, max: 100, suffix: "" },
    { key: "temperature", label: "Warmth", icon: "♨", min: -100, max: 100, suffix: "" },
    { key: "tint", label: "Tint", icon: "◇", min: -100, max: 100, suffix: "" },
    { key: "skin_tone", label: "Skin tone", icon: "◎", min: -100, max: 100, suffix: "" },
    { key: "color_b", label: "Blue tone", icon: "❄", min: -100, max: 100, suffix: "" },
    { key: "vignette", label: "Vignette", icon: "▣", min: 0, max: 100, suffix: "" },
    { key: "sharpen", label: "Sharpen", icon: "▲", min: 0, max: 100, suffix: "" },
  ];

  Lumina.EXTRA_TOOLS = {
    rotate: { key: "rotate", label: "Framing", icon: "⫶", min: -45, max: 45, suffix: "°" },
    bg_sensitivity: { key: "bg_sensitivity", label: "BG Sensitivity", icon: "◎", min: 10, max: 90, suffix: "" },
    filter_strength: { key: "filter_strength", label: "Filter Strength", icon: "✦", min: 0, max: 100, suffix: "" },
  };

  Lumina.FILTERS = [
    { key: "none", label: "Original", css: "none" },
    { key: "honey", label: "Honey", css: "sepia(0.28) saturate(1.22) brightness(1.04) contrast(1.06)" },
    { key: "isla", label: "Isla", css: "saturate(1.32) contrast(1.14)" },
    { key: "clay", label: "Clay", css: "sepia(0.22) contrast(0.96) saturate(0.92)" },
    { key: "metro", label: "Metro", css: "contrast(1.22) saturate(0.68) hue-rotate(-6deg)" },
    { key: "vista", label: "Vista", css: "grayscale(1) contrast(1.42)" },
    { key: "vivid", label: "Vivid", css: "saturate(1.5) contrast(1.15)" },
    { key: "warm", label: "Warm", css: "sepia(0.2) saturate(1.18) brightness(1.02)" },
    { key: "cool", label: "Cool", css: "hue-rotate(14deg) saturate(1.05)" },
    { key: "grayscale", label: "B&W", css: "grayscale(1)" },
    { key: "sepia", label: "Sepia", css: "sepia(0.85)" },
    { key: "vintage", label: "Vintage", css: "sepia(0.4) contrast(0.92) brightness(1.05)" },
    { key: "dramatic", label: "Dramatic", css: "contrast(1.35) saturate(0.75)" },
    { key: "cyberpunk", label: "Neon", css: "contrast(1.2) saturate(1.45) hue-rotate(-22deg)" },
    { key: "soft_glow", label: "Glow", css: "brightness(1.08) contrast(0.94) saturate(1.1)" },
    { key: "sketch", label: "Sketch", css: "grayscale(1) contrast(2.2) brightness(1.15)" },
  ];

  Lumina.defaultParams = function () {
    return {
      crop_x: 0, crop_y: 0, crop_w: 1, crop_h: 1,
      rotate: 0, flip_h: false, flip_v: false,
      resize_width: null, resize_height: null,
      brightness: 0, contrast: 0, adaptive_contrast: 0,
      portrait_light: 0, black_point: 0, white_point: 0,
      highlights: 0, shadows: 0, saturation: 0,
      temperature: 0, tint: 0, skin_tone: 0, vignette: 0,
      color_r: 0, color_g: 0, color_b: 0,
      sharpen: 0, denoise: 0,
      filter_name: "none", filter_strength: 100,
      ai_enhance: false, upscale_factor: 1, remove_bg: false, bg_sensitivity: 50,
    };
  };

  Lumina.defaultStore = function () {
    const now = new Date().toISOString();
    return {
      users: [
        {
          id: 1, full_name: "Platform Admin", email: "admin@lumina.local", password: btoa("Admin@12345"),
          role: "admin", is_active: true, bio: "Platform administrator.", default_format: "png", default_quality: 95,
          created_at: now,
        },
        {
          id: 2, full_name: "Reshma Kodavali", email: "reshmakodavali@gmail.com", password: btoa("Demo@12345"),
          role: "user", is_active: true, bio: "Image enhancement creator.", default_format: "png", default_quality: 92,
          created_at: now,
        },
      ],
      currentUserId: null,
      history: [],
      batches: [],
      logs: [],
      resets: {},
      settings: {
        max_upload_size_mb: 20, max_batch_size: 20, max_upscale_factor: 4, history_retention_days: 90,
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
        ai_enhance_enabled: true, upscaling_enabled: true, bg_removal_enabled: true,
      },
    };
  };

  Lumina.state = {
    user: null,
    currentImage: null,
    sourceCanvas: null,
    params: Lumina.defaultParams(),
    activeTool: null,
    compareMode: "slider",
    slideIdx: 0,
    slideTimer: null,
    slidePaused: false,
  };

  Lumina.$ = (id) => document.getElementById(id);
  Lumina.qsa = (sel) => Array.from(document.querySelectorAll(sel));

  Lumina.toast = function (message, type = "info") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    Lumina.$("toast-container").appendChild(el);
    setTimeout(() => el.remove(), 3600);
  };

  Lumina.setLoading = function (show, text = "Processing photo...") {
    Lumina.$("loading-text").textContent = text;
    Lumina.$("loading-overlay").classList.toggle("hidden", !show);
  };

  Lumina.formatBytes = function (bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  Lumina.escapeHtml = function (val) {
    return String(val ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

  Lumina.uid = function (prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  };
})();
