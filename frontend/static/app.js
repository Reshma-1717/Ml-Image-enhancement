(() => {
  "use strict";

  /* =====================================================================
     Lumina Studio — 100% Standalone Frontend (Zero Backend / Zero SQLite)
     Uses localStorage + HTML5 Canvas real pixel processing
     ===================================================================== */

  const STORE_KEY = "lumina_studio_store_v1";

  const ADJUST_TOOLS = [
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

  const EXTRA_TOOLS = {
    rotate: { key: "rotate", label: "Framing", icon: "⫶", min: -45, max: 45, suffix: "°" },
    bg_sensitivity: { key: "bg_sensitivity", label: "BG Sensitivity", icon: "◎", min: 10, max: 90, suffix: "" },
    filter_strength: { key: "filter_strength", label: "Filter Strength", icon: "✦", min: 0, max: 100, suffix: "" },
  };

  const FILTERS = [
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

  function defaultParams() {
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
  }

  function defaultStore() {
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
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return { ...defaultStore(), ...JSON.parse(raw) };
    } catch {}
    const fresh = defaultStore();
    saveStore(fresh);
    return fresh;
  }

  function saveStore(data) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch {
      // Trim oldest history thumbnails if browser storage quota fills up
      if (data.history.length > 4) {
        data.history = data.history.slice(0, 4);
        try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch {}
      }
    }
  }

  function addLog(action, status = "success", duration_ms = 0, details = {}) {
    store.logs.unshift({
      id: Date.now() + Math.random(),
      user_email: state.user ? state.user.email : "guest",
      action, status, duration_ms, details,
      created_at: new Date().toISOString(),
    });
    if (store.logs.length > 60) store.logs.length = 60;
    saveStore(store);
  }

  const store = loadStore();

  const state = {
    user: store.users.find((u) => u.id === store.currentUserId && u.is_active) || null,
    currentImage: null,
    sourceCanvas: null,
    params: defaultParams(),
    activeTool: null,
    compareMode: "slider",
    slideIdx: 0,
    slideTimer: null,
    slidePaused: false,
  };

  let forgotTimerInterval = null;
  let forgotEmailValue = "";

  const $ = (id) => document.getElementById(id);
  const qsa = (sel) => Array.from(document.querySelectorAll(sel));

  function toast(message, type = "info") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    $("toast-container").appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function setLoading(show, text = "Processing photo...") {
    $("loading-text").textContent = text;
    $("loading-overlay").classList.toggle("hidden", !show);
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function escapeHtml(val) {
    return String(val ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function uid(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  // ---------- Pure Client-Side Image Processing Engine (Canvas) ----------
  function loadImageEl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load image file."));
      img.src = src;
    });
  }

  function makeSampleDataUrl(w = 960, h = 640) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#d9cfc6"); grad.addColorStop(1, "#b8aaa0");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);

    // Shadow
    ctx.fillStyle = "rgba(85, 65, 50, 0.32)";
    ctx.beginPath(); ctx.ellipse(w / 2, h * 0.81, 210, 28, 0, 0, Math.PI * 2); ctx.fill();

    // Camera sculpture subject
    const cx = w / 2, cy = h * 0.48;
    ctx.fillStyle = "#2b1a12";
    roundRect(ctx, cx - 185, cy - 145, 370, 295, 42); ctx.fill();
    ctx.fillStyle = "#3c261b";
    roundRect(ctx, cx - 172, cy - 132, 344, 269, 36); ctx.fill();
    ctx.fillStyle = "#21120c";
    ctx.beginPath(); ctx.moveTo(cx - 72, cy - 145); ctx.lineTo(cx - 42, cy - 190); ctx.lineTo(cx + 42, cy - 190); ctx.lineTo(cx + 72, cy - 145); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#e07b52";
    ctx.beginPath(); ctx.arc(cx + 122, cy - 92, 20, 0, Math.PI * 2); ctx.fill();
    [[118, "#160d09"], [100, "#6d5040"], [88, "#1c120d"], [70, "#2f78a3"], [50, "#194366"], [32, "#120a07"]].forEach(([r, col]) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy + 6, r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = "#a8e6ff"; ctx.beginPath(); ctx.arc(cx - 32, cy - 22, 19, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd79c"; ctx.beginPath(); ctx.arc(cx + 28, cy + 32, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(cx - 14, cy - 10, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e6a74c"; roundRect(ctx, cx - 115, cy + 160, 230, 18, 9); ctx.fill();

    // Add mild grain so Noise Reduction & AI Enhance visibly shine
    const id = ctx.getImageData(0, 0, w, h);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * 18;
      d[i] = clamp(d[i] * 0.9 + 12 + n);
      d[i + 1] = clamp(d[i + 1] * 0.9 + 12 + n);
      d[i + 2] = clamp(d[i + 2] * 0.9 + 12 + n);
    }
    ctx.putImageData(id, 0, 0);
    return c.toDataURL("image/png");
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  function renderCanvasPipeline(sourceImg, p, settings = store.settings) {
    const t0 = performance.now();

    // 1. Crop
    const sx = Math.round(sourceImg.width * p.crop_x);
    const sy = Math.round(sourceImg.height * p.crop_y);
    const sw = Math.max(8, Math.round(sourceImg.width * p.crop_w));
    const sh = Math.max(8, Math.round(sourceImg.height * p.crop_h));

    // Geometry canvas
    const rad = (p.rotate * Math.PI) / 180;
    const sin = Math.abs(Math.sin(rad)), cos = Math.abs(Math.cos(rad));
    let tw = Math.round(sw * cos + sh * sin);
    let th = Math.round(sw * sin + sh * cos);
    if (p.resize_width || p.resize_height) {
      tw = p.resize_width || Math.round(tw * (p.resize_height / th));
      th = p.resize_height || Math.round(th * (p.resize_width / tw));
    }
    const maxUpscale = settings.upscaling_enabled ? Math.min(p.upscale_factor, settings.max_upscale_factor || 4) : 1;
    const finalW = Math.min(3200, Math.max(8, tw * maxUpscale));
    const finalH = Math.min(3200, Math.max(8, th * maxUpscale));

    const canvas = document.createElement("canvas");
    canvas.width = finalW; canvas.height = finalH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    ctx.translate(finalW / 2, finalH / 2);
    ctx.rotate(rad);
    ctx.scale(p.flip_h ? -1 : 1, p.flip_v ? -1 : 1);
    const drawW = (sw * maxUpscale) * (finalW / (tw * maxUpscale));
    const drawH = (sh * maxUpscale) * (finalH / (th * maxUpscale));
    ctx.drawImage(sourceImg, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    const imgData = ctx.getImageData(0, 0, finalW, finalH);
    const data = imgData.data;
    const len = data.length;

    // 2. Fast Noise Reduction (edge-preserving 3x3 blend)
    if (p.denoise > 0) {
      const s = p.denoise / 100;
      const copy = new Uint8ClampedArray(data);
      const step = finalW * 4;
      const thresh = 22 + (1 - s) * 28;
      for (let y = 1; y < finalH - 1; y++) {
        for (let x = 1; x < finalW - 1; x++) {
          const idx = (y * finalW + x) * 4;
          let sr = 0, sg = 0, sb = 0, wt = 0;
          const r0 = copy[idx], g0 = copy[idx + 1], b0 = copy[idx + 2];
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const ni = idx + dy * step + dx * 4;
              const diff = Math.abs(copy[ni] - r0) + Math.abs(copy[ni + 1] - g0) + Math.abs(copy[ni + 2] - b0);
              if (diff < thresh * 3) {
                const w = 1 / (1 + diff / (thresh * 1.4));
                sr += copy[ni] * w; sg += copy[ni + 1] * w; sb += copy[ni + 2] * w; wt += w;
              }
            }
          }
          if (wt > 0) {
            const blend = 0.25 + 0.65 * s;
            data[idx] = r0 * (1 - blend) + (sr / wt) * blend;
            data[idx + 1] = g0 * (1 - blend) + (sg / wt) * blend;
            data[idx + 2] = b0 * (1 - blend) + (sb / wt) * blend;
          }
        }
      }
    }

    // 3. Background Removal (border color prototype distance)
    let hasAlpha = false;
    if (p.remove_bg && settings.bg_removal_enabled) {
      hasAlpha = true;
      const samplePts = [
        [4, 4], [finalW - 5, 4], [4, finalH - 5], [finalW - 5, finalH - 5],
        [Math.floor(finalW / 2), 4], [4, Math.floor(finalH / 2)], [finalW - 5, Math.floor(finalH / 2)],
      ];
      const protos = samplePts.map(([px, py]) => {
        const i = (py * finalW + px) * 4;
        return [data[i], data[i + 1], data[i + 2]];
      });
      const thresh = 26 + (p.bg_sensitivity / 100) * 115;
      for (let i = 0; i < len; i += 4) {
        let minD = 9999;
        for (const [pr, pg, pb] of protos) {
          const dr = data[i] - pr, dg = data[i + 1] - pg, db = data[i + 2] - pb;
          const d = Math.sqrt(dr * dr + dg * dg + db * db);
          if (d < minD) minD = d;
        }
        if (minD < thresh) {
          data[i + 3] = 0;
        } else if (minD < thresh + 22) {
          data[i + 3] = Math.round(((minD - thresh) / 22) * 255);
        }
      }
    }

    // 4. AI Auto-Enhance stats (percentile auto-levels + gentle WB)
    let aiGainR = 1, aiGainG = 1, aiGainB = 1, aiLo = 0, aiScale = 1;
    if (p.ai_enhance && settings.ai_enhance_enabled) {
      let mr = 0, mg = 0, mb = 0, cnt = 0;
      const lums = [];
      const stride = Math.max(4, Math.floor(len / 40000) * 4);
      for (let i = 0; i < len; i += stride) {
        mr += data[i]; mg += data[i + 1]; mb += data[i + 2]; cnt++;
        lums.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      }
      mr /= cnt; mg /= cnt; mb /= cnt;
      const avg = (mr + mg + mb) / 3 + 1e-4;
      aiGainR = 1 + (Math.max(0.86, Math.min(1.16, avg / (mr + 1e-4))) - 1) * 0.5;
      aiGainG = 1 + (Math.max(0.86, Math.min(1.16, avg / (mg + 1e-4))) - 1) * 0.5;
      aiGainB = 1 + (Math.max(0.86, Math.min(1.16, avg / (mb + 1e-4))) - 1) * 0.5;
      lums.sort((a, b) => a - b);
      aiLo = lums[Math.floor(lums.length * 0.02)] || 0;
      const aiHi = lums[Math.floor(lums.length * 0.98)] || 255;
      if (aiHi - aiLo > 20) aiScale = Math.min(1.65, 255 / (aiHi - aiLo));
    }

    // 5. Pixel color, tone, shadows/highlights, black/white point, filter & vignette
    const cFactor = p.contrast ? (259 * (p.contrast * 1.1 + 255)) / (255 * (259 - p.contrast * 1.1)) : 1;
    const satFactor = 1 + (p.saturation / 100) * 1.25;
    const fBlend = p.filter_name !== "none" ? p.filter_strength / 100 : 0;
    const bp = (p.black_point / 100) * 50;
    const wp = 255 - (p.white_point / 100) * 50;
    const bwScale = 255 / Math.max(30, wp - bp);
    const toneBoost = 1 + (p.adaptive_contrast / 100) * 0.28;
    const vigStr = (p.vignette / 100) * 0.72;
    const plStr = (p.portrait_light / 100) * 52;

    for (let y = 0; y < finalH; y++) {
      const ny = (y / finalH - 0.5) * 2;
      for (let x = 0; x < finalW; x++) {
        const i = (y * finalW + x) * 4;
        if (data[i + 3] === 0) continue;
        let r = data[i], g = data[i + 1], b = data[i + 2];

        if (p.ai_enhance && settings.ai_enhance_enabled) {
          r = (r * aiGainR - aiLo) * (0.4 + 0.6 * aiScale);
          g = (g * aiGainG - aiLo) * (0.4 + 0.6 * aiScale);
          b = (b * aiGainB - aiLo) * (0.4 + 0.6 * aiScale);
          const gm = 0.299 * r + 0.587 * g + 0.114 * b;
          r = gm + (r - gm) * 1.14; g = gm + (g - gm) * 1.14; b = gm + (b - gm) * 1.14;
        }

        const nx = (x / finalW - 0.5) * 2;
        if (plStr > 0) {
          const spot = Math.exp(-(nx * nx + (ny + 0.12) * (ny + 0.12)) * 1.25);
          r += spot * plStr; g += spot * plStr; b += spot * plStr;
        }

        if (p.black_point || p.white_point) {
          r = (r - bp) * bwScale; g = (g - bp) * bwScale; b = (b - bp) * bwScale;
        }
        if (p.brightness) { const bv = p.brightness * 1.15; r += bv; g += bv; b += bv; }

        if (p.shadows || p.highlights) {
          const ln = Math.max(0, Math.min(1, (0.299 * r + 0.587 * g + 0.114 * b) / 255));
          const sh = (1 - ln) * (1 - ln) * p.shadows * 0.85;
          const hi = ln * ln * p.highlights * 0.85;
          r += sh + hi; g += sh + hi; b += sh + hi;
        }

        if (p.contrast || p.adaptive_contrast) {
          const cf = cFactor * toneBoost;
          r = cf * (r - 128) + 128; g = cf * (g - 128) + 128; b = cf * (b - 128) + 128;
        }

        if (p.temperature) { const t = p.temperature * 0.55; r += t; g += t * 0.22; b -= t; }
        if (p.tint) { const ti = p.tint * 0.45; r += ti * 0.5; g -= ti; b += ti * 0.5; }
        if (p.skin_tone) { const st = p.skin_tone * 0.35; r += st * 0.9; g += st * 0.35; b -= st * 0.4; }
        if (p.color_r || p.color_g || p.color_b) { r += p.color_r * 0.65; g += p.color_g * 0.65; b += p.color_b * 0.65; }

        if (p.saturation) {
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          r = gray + (r - gray) * satFactor; g = gray + (g - gray) * satFactor; b = gray + (b - gray) * satFactor;
        }

        // Filter blend
        if (fBlend > 0) {
          let fr = r, fg = g, fb = b;
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          switch (p.filter_name) {
            case "grayscale": fr = fg = fb = gray; break;
            case "vista": fr = fg = fb = (gray - 122) * 1.48 + 122; break;
            case "sepia": fr = 0.393 * r + 0.769 * g + 0.189 * b; fg = 0.349 * r + 0.686 * g + 0.168 * b; fb = 0.272 * r + 0.534 * g + 0.131 * b; break;
            case "honey": fr = r * 1.12 + 12; fg = g * 1.04 + 6; fb = b * 0.86; break;
            case "isla": fr = (gray + (r - gray) * 1.3) * 1.05; fg = gray + (g - gray) * 1.25; fb = (gray + (b - gray) * 1.3) * 1.04; break;
            case "clay": fr = r * 1.08 + 8; fg = g * 0.99 + 4; fb = b * 0.9 + 10; break;
            case "metro": fr = (gray + (r - gray) * 0.65 - 128) * 1.2 + 124; fg = (gray + (g - gray) * 0.65 - 128) * 1.2 + 124; fb = (gray + (b - gray) * 0.65 - 128) * 1.2 + 134; break;
            case "vivid": fr = (gray + (r - gray) * 1.45 - 128) * 1.14 + 128; fg = (gray + (g - gray) * 1.45 - 128) * 1.14 + 128; fb = (gray + (b - gray) * 1.45 - 128) * 1.14 + 128; break;
            case "warm": fr = r * 1.12; fg = g * 1.03; fb = b * 0.88; break;
            case "cool": fr = r * 0.9; fg = g * 1.02; fb = b * 1.14; break;
            case "vintage": fr = r * 0.92 + 24; fg = g * 0.92 + 12; fb = b * 0.92 - 2; break;
            case "dramatic": fr = (gray + (r - gray) * 0.72 - 128) * 1.35 + 124; fg = (gray + (g - gray) * 0.72 - 128) * 1.35 + 124; fb = (gray + (b - gray) * 0.72 - 128) * 1.35 + 124; break;
            case "cyberpunk": fr = r * 1.18 + 10; fg = g * 0.85; fb = b * 1.32 + 16; break;
            case "soft_glow": fr = r * 1.06 + 8; fg = g * 1.05 + 6; fb = b * 1.04 + 5; break;
            case "sketch": fr = fg = fb = gray > 120 ? 245 : gray * 1.4; break;
          }
          r = r * (1 - fBlend) + fr * fBlend;
          g = g * (1 - fBlend) + fg * fBlend;
          b = b * (1 - fBlend) + fb * fBlend;
        }

        if (vigStr > 0) {
          const d2 = nx * nx + ny * ny;
          const v = Math.max(0.22, 1 - d2 * vigStr * 0.55);
          r *= v; g *= v; b *= v;
        }

        data[i] = clamp(r); data[i + 1] = clamp(g); data[i + 2] = clamp(b);
      }
    }

    // 6. Unsharp Mask / Sharpening (3x3 Laplacian)
    if (p.sharpen > 0 || (p.ai_enhance && settings.ai_enhance_enabled) || maxUpscale > 1) {
      const amt = (p.sharpen / 100) * 1.15 + (p.ai_enhance ? 0.18 : 0) + (maxUpscale > 1 ? 0.16 : 0);
      const copy = new Uint8ClampedArray(data);
      const step = finalW * 4;
      for (let y = 1; y < finalH - 1; y++) {
        for (let x = 1; x < finalW - 1; x++) {
          const idx = (y * finalW + x) * 4;
          if (copy[idx + 3] === 0) continue;
          for (let c = 0; c < 3; c++) {
            const center = copy[idx + c] * 5;
            const neigh = copy[idx - step + c] + copy[idx + step + c] + copy[idx - 4 + c] + copy[idx + 4 + c];
            const sharp = center - neigh;
            data[idx + c] = clamp(copy[idx + c] * (1 - amt) + sharp * amt);
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    return { canvas, duration_ms: ms, has_alpha: hasAlpha };
  }

  function makeThumbUrl(canvas, maxDim = 320) {
    const t = document.createElement("canvas");
    const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
    t.width = Math.max(1, Math.round(canvas.width * scale));
    t.height = Math.max(1, Math.round(canvas.height * scale));
    t.getContext("2d").drawImage(canvas, 0, 0, t.width, t.height);
    return t.toDataURL("image/webp", 0.78);
  }

  function dataUrlBytes(url) {
    const b64 = (url.split(",")[1] || "").length;
    return Math.round(b64 * 0.75);
  }

  // ---------- Auth & Session ----------
  function saveSession(user) {
    state.user = user;
    store.currentUserId = user.id;
    saveStore(store);
    renderAppChrome();
  }

  function clearSession() {
    state.user = null;
    state.currentImage = null;
    state.sourceCanvas = null;
    state.params = defaultParams();
    store.currentUserId = null;
    saveStore(store);
    $("app-shell").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
    startSlideshow();
  }

  function renderAppChrome() {
    if (!state.user) return clearSession();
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
    if (name === "history") loadHistory();
    if (name === "batch") loadBatches();
    if (name === "profile") loadProfile();
    if (name === "admin") loadAdminDashboard();
  }

  // ---------- 3-Second DSLR Camera Slideshow ----------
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
      if (!state.slidePaused && !$("auth-view").classList.contains("hidden")) showSlide(state.slideIdx + 1);
    }, 3000);
  }

  function stopSlideshow() {
    if (state.slideTimer) { clearInterval(state.slideTimer); state.slideTimer = null; }
  }

  function initSlideshow() {
    const slides = qsa("#phone-slides .phone-slide");
    $("phone-dots").innerHTML = slides.map((_, i) => `<button type="button" class="phone-dot${i === 0 ? " active" : ""}" data-slide="${i}" aria-label="Show image ${i + 1}"></button>`).join("");
    qsa("#phone-dots .phone-dot").forEach((dot) => dot.addEventListener("click", () => { showSlide(Number(dot.dataset.slide)); startSlideshow(); }));
    const mockup = $("phone-mockup");
    mockup.addEventListener("mouseenter", () => { state.slidePaused = true; $("slide-progress-fill").classList.remove("running"); });
    mockup.addEventListener("mouseleave", () => { state.slidePaused = false; showSlide(state.slideIdx); });
    startSlideshow();
  }

  // ---------- Forgot Password (Real-Time OTP in Browser) ----------
  function stopForgotTimer() {
    if (forgotTimerInterval) { clearInterval(forgotTimerInterval); forgotTimerInterval = null; }
  }

  function startForgotTimer(seconds) {
    stopForgotTimer();
    let left = seconds;
    const render = () => {
      $("forgot-timer").textContent = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
    };
    render();
    forgotTimerInterval = setInterval(() => {
      left -= 1;
      if (left <= 0) { stopForgotTimer(); $("forgot-timer").textContent = "expired"; }
      else render();
    }, 1000);
  }

  function requestForgotOtp(email) {
    const normalized = email.trim().toLowerCase();
    const user = store.users.find((u) => u.email.toLowerCase() === normalized);
    if (!user) return toast("No account found with that email address.", "error");
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    store.resets[normalized] = { otp, expires_at: Date.now() + 600000 };
    saveStore(store);
    forgotEmailValue = normalized;
    $("forgot-email-display").textContent = normalized;
    $("forgot-step1-form").classList.add("hidden");
    $("forgot-step2-form").classList.remove("hidden");
    const banner = $("forgot-otp-banner");
    banner.innerHTML = `Your real-time reset code: <strong>${otp}</strong>`;
    banner.classList.remove("hidden");
    $("forgot-otp").value = otp;
    startForgotTimer(600);
    addLog("auth_forgot_password", "success", 0, { email: normalized });
    toast("6-digit verification code generated!", "success");
  }

  function initForgotPassword() {
    const close = () => { stopForgotTimer(); $("forgot-modal").classList.add("hidden"); };
    $("open-forgot-btn").addEventListener("click", () => {
      $("forgot-email").value = $("login-email").value.trim();
      $("forgot-step1-form").classList.remove("hidden");
      $("forgot-step2-form").classList.add("hidden");
      $("forgot-otp").value = ""; $("forgot-new-password").value = ""; $("forgot-confirm-password").value = "";
      $("forgot-modal").classList.remove("hidden");
    });
    $("close-forgot-modal").addEventListener("click", close);
    $("forgot-modal").addEventListener("click", (e) => { if (e.target === $("forgot-modal")) close(); });
    $("forgot-step1-form").addEventListener("submit", (e) => { e.preventDefault(); requestForgotOtp($("forgot-email").value); });
    $("forgot-resend-btn").addEventListener("click", () => { if (forgotEmailValue) requestForgotOtp(forgotEmailValue); });
    $("forgot-change-email-btn").addEventListener("click", () => {
      stopForgotTimer(); $("forgot-step2-form").classList.add("hidden"); $("forgot-step1-form").classList.remove("hidden");
    });
    $("forgot-step2-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const np = $("forgot-new-password").value, cp = $("forgot-confirm-password").value;
      if (np !== cp) return toast("Passwords do not match.", "error");
      const rec = store.resets[forgotEmailValue];
      if (!rec || rec.expires_at < Date.now()) return toast("Verification code expired. Request a new one.", "error");
      if ($("forgot-otp").value.trim() !== rec.otp) return toast("Invalid 6-digit verification code.", "error");
      const user = store.users.find((u) => u.email.toLowerCase() === forgotEmailValue);
      if (user) { user.password = btoa(np); delete store.resets[forgotEmailValue]; saveStore(store); }
      addLog("auth_password_reset", "success", 0, { email: forgotEmailValue });
      close(); setAuthTab("login");
      $("login-email").value = forgotEmailValue; $("login-password").value = ""; $("login-password").focus();
      toast("Password reset! Sign in with your new password.", "success");
    });
  }

  function setAuthTab(mode) {
    qsa("[data-auth-tab]").forEach((b) => b.classList.toggle("active", b.dataset.authTab === mode));
    $("login-form").classList.toggle("hidden", mode !== "login");
    $("register-form").classList.toggle("hidden", mode !== "register");
  }

  function signInGoogle(fullName, email) {
    const normalized = email.trim().toLowerCase();
    let user = store.users.find((u) => u.email.toLowerCase() === normalized);
    if (!user) {
      user = {
        id: Date.now(), full_name: fullName.trim(), email: normalized, password: btoa(uid("g")),
        role: "user", is_active: true, bio: "Signed in with Google", default_format: "png", default_quality: 92,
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

  function initAuth() {
    initForgotPassword();
    $("nav-focus-login").addEventListener("click", () => $("login-email").focus());
    qsa("[data-auth-tab]").forEach((b) => b.addEventListener("click", () => setAuthTab(b.dataset.authTab)));
    qsa("[data-switch-auth]").forEach((b) => b.addEventListener("click", () => setAuthTab(b.dataset.switchAuth)));
    qsa("[data-toggle-pw]").forEach((btn) => btn.addEventListener("click", () => {
      const inp = $(btn.dataset.togglePw); const hide = inp.type === "password";
      inp.type = hide ? "text" : "password"; btn.textContent = hide ? "Hide" : "Show";
    }));
    $("open-google-btn").addEventListener("click", () => $("google-modal").classList.remove("hidden"));
    $("close-google-modal").addEventListener("click", () => $("google-modal").classList.add("hidden"));
    $("google-modal").addEventListener("click", (e) => { if (e.target === $("google-modal")) $("google-modal").classList.add("hidden"); });
    qsa("[data-g-email]").forEach((btn) => btn.addEventListener("click", () => signInGoogle(btn.dataset.gName, btn.dataset.gEmail)));
    $("google-form").addEventListener("submit", (e) => { e.preventDefault(); signInGoogle($("google-name").value, $("google-email").value); });
    $("fill-admin-btn").addEventListener("click", () => { $("login-email").value = "admin@lumina.local"; $("login-password").value = "Admin@12345"; });

    $("login-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const email = $("login-email").value.trim().toLowerCase();
      const pw = $("login-password").value;
      const user = store.users.find((u) => u.email.toLowerCase() === email && u.password === btoa(pw));
      if (!user) return toast("Invalid email or password.", "error");
      if (!user.is_active) return toast("Account suspended by administrator.", "error");
      saveSession(user); addLog("auth_login"); switchView("editor");
      toast(`Welcome back, ${user.full_name}!`, "success");
    });

    $("register-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const email = $("reg-email").value.trim().toLowerCase();
      if (store.users.some((u) => u.email.toLowerCase() === email)) return toast("Email already registered.", "error");
      const user = {
        id: Date.now(), full_name: $("reg-name").value.trim(), email, password: btoa($("reg-password").value),
        role: "user", is_active: true, bio: "", default_format: "png", default_quality: 92,
        created_at: new Date().toISOString(),
      };
      store.users.push(user); saveSession(user); addLog("auth_register"); switchView("editor");
      toast("Account created!", "success");
    });

    $("logout-btn").addEventListener("click", () => { addLog("auth_logout"); clearSession(); toast("Logged out.", "info"); });
  }

  // ---------- Editor ----------
  function clearLiveCssPreview() {
    ["img-enhanced-split", "img-enhanced-side"].forEach((id) => {
      if ($(id)) { $(id).style.filter = ""; $(id).style.transform = ""; }
    });
  }

  function applyLiveCssPreview(toolKey, val) {
    const els = [$("img-enhanced-split"), $("img-enhanced-side")].filter(Boolean);
    if (toolKey === "rotate") {
      els.forEach((el) => { el.style.transform = `rotate(${val}deg) scale(${1 + Math.abs(val) * 0.008})`; });
      return;
    }
    const f = [];
    if (toolKey === "brightness") f.push(`brightness(${1 + val / 140})`);
    if (toolKey === "contrast") f.push(`contrast(${1 + val / 120})`);
    if (toolKey === "saturation") f.push(`saturate(${1 + val / 90})`);
    if (toolKey === "temperature" && val > 0) f.push(`sepia(${val / 220})`);
    if (toolKey === "temperature" && val < 0) f.push(`hue-rotate(${Math.abs(val) / 6}deg)`);
    if (toolKey === "adaptive_contrast") f.push(`contrast(${1 + val / 240})`);
    if (toolKey === "portrait_light") f.push(`brightness(${1 + val / 260})`);
    if (toolKey === "filter_strength") {
      const fm = FILTERS.find((x) => x.key === state.params.filter_name);
      if (fm && fm.css !== "none") f.push(fm.css);
    }
    els.forEach((el) => { el.style.filter = f.join(" "); });
  }

  function renderCurrentImage() {
    const img = state.currentImage;
    const hasImg = Boolean(img);
    $("upload-dropzone").classList.toggle("hidden", hasImg);
    $("compare-stage").classList.toggle("hidden", !hasImg);
    ["top-save-btn", "download-btn", "reset-image-btn"].forEach((id) => { $(id).disabled = !hasImg; });
    $("change-image-btn").textContent = hasImg ? "Change Image" : "+ Upload Photo";
    $("close-image-btn").classList.toggle("hidden", !hasImg);
    if (!hasImg) return;

    clearLiveCssPreview();
    $("img-original-split").src = img.original_url;
    $("img-enhanced-split").src = img.enhanced_url;
    $("img-original-side").src = img.original_url;
    $("img-enhanced-side").src = img.enhanced_url;
    $("meta-name").textContent = img.original_filename;
    $("meta-dims").textContent = `${img.original_width}×${img.original_height} → ${img.enhanced_width}×${img.enhanced_height} px`;
    $("meta-size").textContent = `${formatBytes(img.original_size)} → ${formatBytes(img.enhanced_size)}`;
    $("meta-time").textContent = img.last_processing_ms ? `Rendered in ${img.last_processing_ms} ms` : "Original preview";
    $("meta-alpha").classList.toggle("hidden", !img.has_alpha);
    renderFilterStrip();
    syncToolBadges();
  }

  function renderAdjustStrip() {
    $("adjust-strip").innerHTML = ADJUST_TOOLS.map((t) => `
      <button type="button" class="gp-tool-tile" data-adjust-key="${t.key}">
        <span class="tile-icon">${t.icon}</span>
        <span class="tile-label">${t.label}</span>
      </button>`).join("");
    qsa("[data-adjust-key]").forEach((btn) => btn.addEventListener("click", () => {
      const meta = ADJUST_TOOLS.find((t) => t.key === btn.dataset.adjustKey);
      if (meta) openScrubber(meta);
    }));
  }

  function renderFilterStrip() {
    const thumbSrc = state.currentImage ? state.currentImage.original_url : "static/showcase/slide-3.jpg";
    $("filter-strip").innerHTML = FILTERS.map((f) => `
      <button type="button" class="filter-tile${state.params.filter_name === f.key ? " active" : ""}" data-filter-key="${f.key}">
        <div class="filter-thumb"><img src="${thumbSrc}" style="filter:${f.css};" alt="${f.label}" loading="lazy" /></div>
        <span>${f.label}</span>
      </button>`).join("");
    qsa("[data-filter-key]").forEach((btn) => btn.addEventListener("click", async () => {
      const key = btn.dataset.filterKey;
      state.params.filter_name = key;
      if (key !== "none" && state.params.filter_strength === 0) state.params.filter_strength = 100;
      qsa("[data-filter-key]").forEach((b) => b.classList.toggle("active", b === btn));
      if (!state.currentImage) return toast("Upload or load a sample photo first.", "info");
      if (key === "none") { closeScrubber(); await commitProcessing("Removing filter..."); }
      else { await commitProcessing(`Applying ${key} filter...`); openScrubber(EXTRA_TOOLS.filter_strength); }
    }));
  }

  function syncToolBadges() {
    qsa("[data-adjust-key]").forEach((btn) => {
      const k = btn.dataset.adjustKey;
      btn.classList.toggle("has-value", Math.abs(Number(state.params[k] || 0)) > 0.01);
      btn.classList.toggle("active", state.activeTool && state.activeTool.key === k);
    });
    qsa("[data-upscale-btn]").forEach((b) => b.classList.toggle("active", Number(b.dataset.upscaleBtn) === state.params.upscale_factor));
    $("action-ai-toggle").classList.toggle("active", Boolean(state.params.ai_enhance));
    $("action-bg-toggle").classList.toggle("active", Boolean(state.params.remove_bg));
    $("crop-flip-h-btn").classList.toggle("active", Boolean(state.params.flip_h));
    $("crop-flip-v-btn").classList.toggle("active", Boolean(state.params.flip_v));
  }

  function updateRulerFill(val, min, max) {
    const fill = $("ruler-fill"), span = max - min;
    if (min < 0 && max > 0) {
      const pct = ((val - min) / span) * 100, center = ((0 - min) / span) * 100;
      fill.style.left = `${Math.min(pct, center)}%`; fill.style.width = `${Math.abs(pct - center)}%`;
    } else {
      fill.style.left = "0%"; fill.style.width = `${((val - min) / span) * 100}%`;
    }
  }

  function openScrubber(tool) {
    if (!state.currentImage) return toast("Upload a photo or click Try Sample first.", "info");
    state.activeTool = tool;
    const range = $("scrubber-range");
    range.min = String(tool.min); range.max = String(tool.max);
    const val = Number(state.params[tool.key] ?? 0);
    range.value = String(val);
    $("scrubber-tool-name").textContent = tool.label;
    $("scrubber-tool-icon").textContent = tool.icon;
    $("scrubber-tool-value").textContent = `${val}${tool.suffix}`;
    updateRulerFill(val, tool.min, tool.max);
    $("gp-scrubber").classList.remove("hidden");
    $("crop-grid").classList.toggle("hidden", tool.key !== "rotate");
    syncToolBadges();
  }

  function closeScrubber() {
    state.activeTool = null;
    $("gp-scrubber").classList.add("hidden");
    $("crop-grid").classList.add("hidden");
    clearLiveCssPreview();
    syncToolBadges();
  }

  async function commitProcessing(label = "Rendering adjustments...") {
    if (!state.currentImage || !state.sourceCanvas) return;
    setLoading(true, label);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const { canvas, duration_ms, has_alpha } = renderCanvasPipeline(state.sourceCanvas, state.params);
      const outUrl = canvas.toDataURL(has_alpha ? "image/png" : "image/webp", 0.92);
      state.currentImage.enhanced_url = outUrl;
      state.currentImage.enhanced_width = canvas.width;
      state.currentImage.enhanced_height = canvas.height;
      state.currentImage.enhanced_size = dataUrlBytes(outUrl);
      state.currentImage.has_alpha = has_alpha;
      state.currentImage.last_processing_ms = duration_ms;
      state.currentImage.enhanced_count = (state.currentImage.enhanced_count || 0) + 1;
      state.currentImage.operations = { ...state.params };
      state.currentImage.updated_at = new Date().toISOString();
      state.currentImage.thumb_url = makeThumbUrl(canvas, 300);

      // Persist lightweight entry in History
      const idx = store.history.findIndex((h) => h.id === state.currentImage.id);
      const entry = {
        ...state.currentImage,
        original_url: state.currentImage.thumb_orig || state.currentImage.thumb_url,
        enhanced_url: state.currentImage.thumb_url,
      };
      if (idx >= 0) store.history[idx] = entry;
      else store.history.unshift(entry);
      if (store.history.length > 24) store.history.length = 24;
      addLog("image_enhance", "success", duration_ms, { filter: state.params.filter_name, upscale: state.params.upscale_factor, bg_removed: state.params.remove_bg });

      if (has_alpha && $("export-format").value === "jpg") $("export-format").value = "png";
      renderCurrentImage();
      toast(`Updated in ${duration_ms} ms`, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function openImageFromDataUrl(filename, dataUrl, sourceType = "single") {
    const imgEl = await loadImageEl(dataUrl);
    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = imgEl.naturalWidth; srcCanvas.height = imgEl.naturalHeight;
    srcCanvas.getContext("2d").drawImage(imgEl, 0, 0);
    const thumb = makeThumbUrl(srcCanvas, 300);
    state.sourceCanvas = srcCanvas;
    state.params = defaultParams();
    state.currentImage = {
      id: uid("img"), user_id: state.user.id,
      original_filename: filename, original_url: dataUrl, enhanced_url: dataUrl,
      thumb_url: thumb, thumb_orig: thumb,
      original_width: imgEl.naturalWidth, original_height: imgEl.naturalHeight,
      enhanced_width: imgEl.naturalWidth, enhanced_height: imgEl.naturalHeight,
      original_size: dataUrlBytes(dataUrl), enhanced_size: dataUrlBytes(dataUrl),
      has_alpha: false, operations: {}, enhanced_count: 0, last_processing_ms: 0,
      source_type: sourceType, updated_at: new Date().toISOString(),
    };
    closeScrubber();
    renderCurrentImage();
  }

  function uploadSingleFile(file) {
    if (!file) return;
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!store.settings.allowed_formats.includes(ext)) return toast(`Unsupported format .${ext}`, "error");
    if (file.size > store.settings.max_upload_size_mb * 1024 * 1024) return toast(`Max upload size is ${store.settings.max_upload_size_mb} MB`, "error");
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await openImageFromDataUrl(file.name, reader.result, "single");
        addLog("image_upload", "success", 0, { filename: file.name });
        toast(`Loaded ${file.name}`, "success");
      } catch (err) { toast(err.message, "error"); }
    };
    reader.readAsDataURL(file);
  }

  async function loadSampleImage() {
    setLoading(true, "Generating sample studio photo...");
    try {
      const url = makeSampleDataUrl();
      await openImageFromDataUrl("studio_lens_sample.png", url, "sample");
      addLog("image_sample_load");
      toast("Sample loaded — tap any tool below to edit live!", "success");
    } finally { setLoading(false); }
  }

  function computeAspectCrop(ratioKey) {
    if (!state.currentImage || ratioKey === "full") return { x: 0, y: 0, w: 1, h: 1 };
    if (ratioKey === "center") return { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
    const [rw, rh] = ratioKey.split(":").map(Number);
    const target = rw / rh, cur = state.currentImage.original_width / state.currentImage.original_height;
    if (cur > target) { const w = target / cur; return { x: (1 - w) / 2, y: 0, w, h: 1 }; }
    const h = cur / target; return { x: 0, y: (1 - h) / 2, w: 1, h };
  }

  function setGpCategory(cat) {
    qsa(".gp-cat-btn").forEach((b) => b.classList.toggle("active", b.dataset.gpcat === cat));
    qsa(".gp-subpanel").forEach((p) => p.classList.toggle("active", p.dataset.gppane === cat));
    $("crop-grid").classList.toggle("hidden", cat !== "crop");
    if (cat !== "adjust" && cat !== "filters" && !(cat === "crop" && state.activeTool && state.activeTool.key === "rotate")) {
      $("gp-scrubber").classList.add("hidden");
    }
  }

  function setCompareMode(mode) {
    state.compareMode = mode;
    qsa("[data-compare-mode]").forEach((b) => b.classList.toggle("active", b.dataset.compareMode === mode));
    $("split-wrapper").classList.toggle("hidden", mode !== "slider");
    $("side-wrapper").classList.toggle("hidden", mode !== "side");
  }

  function updateSplitPosition(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct)));
    $("split-range").value = String(clamped);
    $("split-overlay").style.clipPath = `inset(0 ${100 - clamped}% 0 0)`;
    $("split-handle").style.left = `${clamped}%`;
  }

  async function downloadCurrent(fmt = $("export-format").value, quality = Number($("export-quality").value)) {
    if (!state.currentImage) return;
    const imgEl = await loadImageEl(state.currentImage.enhanced_url);
    const c = document.createElement("canvas");
    c.width = imgEl.naturalWidth; c.height = imgEl.naturalHeight;
    const ctx = c.getContext("2d");
    if (fmt === "jpg" || fmt === "jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(imgEl, 0, 0);
    const mime = fmt === "jpg" || fmt === "jpeg" ? "image/jpeg" : fmt === "webp" ? "image/webp" : "image/png";
    c.toBlob((blob) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${state.currentImage.original_filename.replace(/\.[^.]+$/, "")}_enhanced.${fmt}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      addLog("image_download", "success", 0, { format: fmt, quality });
      toast(`Downloaded ${fmt.toUpperCase()}!`, "success");
    }, mime, quality / 100);
  }

  function initEditor() {
    renderAdjustStrip();
    renderFilterStrip();

    const clearCurrentImage = () => {
      state.currentImage = null; state.sourceCanvas = null; state.params = defaultParams();
      closeScrubber(); renderCurrentImage();
      toast("Image removed. Upload or drop a new photo anytime.", "info");
    };
    $("single-file-input").addEventListener("change", (e) => { uploadSingleFile(e.target.files[0]); e.target.value = ""; });
    $("change-image-btn").addEventListener("click", () => $("single-file-input").click());
    $("meta-change-btn").addEventListener("click", () => $("single-file-input").click());
    $("meta-batch-btn").addEventListener("click", () => switchView("batch"));
    $("close-image-btn").addEventListener("click", clearCurrentImage);
    $("stage-remove-x").addEventListener("click", clearCurrentImage);
    $("dropzone-browse-btn").addEventListener("click", () => $("single-file-input").click());
    $("load-sample-btn").addEventListener("click", loadSampleImage);
    $("dropzone-sample-btn").addEventListener("click", loadSampleImage);

    [$("upload-dropzone"), $("compare-stage")].forEach((target) => {
      ["dragenter", "dragover"].forEach((ev) => target.addEventListener(ev, (e) => { e.preventDefault(); target.classList.add("dragover"); }));
      ["dragleave", "drop"].forEach((ev) => target.addEventListener(ev, (e) => { e.preventDefault(); target.classList.remove("dragover"); }));
      target.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) uploadSingleFile(f); });
    });

    qsa(".gp-cat-btn").forEach((btn) => btn.addEventListener("click", () => setGpCategory(btn.dataset.gpcat)));
    qsa("[data-compare-mode]").forEach((b) => b.addEventListener("click", () => setCompareMode(b.dataset.compareMode)));
    $("split-range").addEventListener("input", (e) => updateSplitPosition(e.target.value));
    updateSplitPosition(50);

    $("scrubber-range").addEventListener("input", (e) => {
      if (!state.activeTool) return;
      const val = Number(e.target.value);
      state.params[state.activeTool.key] = val;
      $("scrubber-tool-value").textContent = `${val}${state.activeTool.suffix}`;
      updateRulerFill(val, state.activeTool.min, state.activeTool.max);
      applyLiveCssPreview(state.activeTool.key, val);
    });
    $("scrubber-reset-btn").addEventListener("click", async () => {
      if (!state.activeTool) return;
      const k = state.activeTool.key, def = defaultParams()[k];
      state.params[k] = def; $("scrubber-range").value = String(def);
      $("scrubber-tool-value").textContent = `${def}${state.activeTool.suffix}`;
      updateRulerFill(def, state.activeTool.min, state.activeTool.max);
      clearLiveCssPreview(); syncToolBadges();
      await commitProcessing(`Reset ${state.activeTool.label}...`);
    });
    $("scrubber-done-btn").addEventListener("click", async () => { await commitProcessing(); closeScrubber(); });

    $("action-auto-enhance").addEventListener("click", async () => { state.params.ai_enhance = true; await commitProcessing("Running AI Auto-Enhance..."); });
    $("action-auto-denoise-light").addEventListener("click", async () => { state.params.denoise = 30; await commitProcessing("Applying Light Noise Reduction..."); });
    $("action-auto-denoise-strong").addEventListener("click", async () => { state.params.denoise = 78; await commitProcessing("Applying Strong Noise Reduction..."); });
    $("action-auto-portrait").addEventListener("click", async () => { state.params.portrait_light = 55; await commitProcessing("Applying Portrait Light..."); });
    $("action-auto-upscale").addEventListener("click", async () => { state.params.upscale_factor = 2; await commitProcessing("Upscaling 2× HD..."); });
    $("action-auto-bg").addEventListener("click", async () => { state.params.remove_bg = true; $("export-format").value = "png"; await commitProcessing("Removing background..."); });

    qsa("[data-action-tool]").forEach((btn) => btn.addEventListener("click", () => {
      const key = btn.dataset.actionTool;
      const meta = ADJUST_TOOLS.find((t) => t.key === key) || EXTRA_TOOLS[key];
      if (meta) openScrubber(meta);
    }));
    $("action-ai-toggle").addEventListener("click", async () => { state.params.ai_enhance = !state.params.ai_enhance; await commitProcessing(); });
    $("action-bg-toggle").addEventListener("click", async () => { state.params.remove_bg = !state.params.remove_bg; if (state.params.remove_bg) $("export-format").value = "png"; await commitProcessing(); });
    qsa("[data-upscale-btn]").forEach((btn) => btn.addEventListener("click", async () => { state.params.upscale_factor = Number(btn.dataset.upscaleBtn); await commitProcessing(`Scaling ${state.params.upscale_factor}×...`); }));

    qsa("[data-crop]").forEach((btn) => btn.addEventListener("click", async () => {
      qsa("[data-crop]").forEach((b) => b.classList.toggle("active", b === btn));
      const c = computeAspectCrop(btn.dataset.crop);
      Object.assign(state.params, { crop_x: c.x, crop_y: c.y, crop_w: c.w, crop_h: c.h });
      if (state.currentImage) await commitProcessing("Cropping photo...");
    }));
    $("crop-straighten-btn").addEventListener("click", () => openScrubber(EXTRA_TOOLS.rotate));
    qsa("[data-rot-step]").forEach((btn) => btn.addEventListener("click", async () => { state.params.rotate = (state.params.rotate + Number(btn.dataset.rotStep)) % 360; if (state.currentImage) await commitProcessing("Rotating..."); }));
    $("crop-flip-h-btn").addEventListener("click", async () => { state.params.flip_h = !state.params.flip_h; if (state.currentImage) await commitProcessing("Flipping..."); });
    $("crop-flip-v-btn").addEventListener("click", async () => { state.params.flip_v = !state.params.flip_v; if (state.currentImage) await commitProcessing("Flipping..."); });
    $("apply-resize-btn").addEventListener("click", async () => {
      state.params.resize_width = $("ctrl-resize-w").value ? Number($("ctrl-resize-w").value) : null;
      state.params.resize_height = $("ctrl-resize-h").value ? Number($("ctrl-resize-h").value) : null;
      if (state.currentImage) await commitProcessing("Resizing...");
    });

    $("export-quality").addEventListener("input", (e) => { $("export-quality-val").textContent = `${e.target.value}%`; });
    $("download-btn").addEventListener("click", () => downloadCurrent());
    $("top-save-btn").addEventListener("click", () => downloadCurrent());

    $("reset-image-btn").addEventListener("click", () => {
      if (!state.currentImage) return;
      state.params = defaultParams();
      state.currentImage.enhanced_url = state.currentImage.original_url;
      state.currentImage.enhanced_width = state.currentImage.original_width;
      state.currentImage.enhanced_height = state.currentImage.original_height;
      state.currentImage.enhanced_size = state.currentImage.original_size;
      state.currentImage.has_alpha = false;
      state.currentImage.last_processing_ms = 0;
      closeScrubber(); renderCurrentImage();
      toast("Restored original photo.", "info");
    });
  }

  // ---------- Batch Processing (Client-Side) ----------
  function initBatch() {
    $("batch-denoise").addEventListener("input", (e) => { $("val-batch-denoise").textContent = e.target.value; });
    $("batch-sharpen").addEventListener("input", (e) => { $("val-batch-sharpen").textContent = e.target.value; });
    $("batch-files-input").addEventListener("change", (e) => {
      const c = e.target.files.length;
      $("batch-files-summary").textContent = c ? `${c} image(s) selected` : "No files selected yet";
    });
    $("refresh-batches-btn").addEventListener("click", loadBatches);

    $("batch-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const files = Array.from($("batch-files-input").files || []);
      if (!files.length) return toast("Select at least one image.", "error");
      if (files.length > store.settings.max_batch_size) return toast(`Max batch size is ${store.settings.max_batch_size}.`, "error");
      const fmt = $("batch-format").value;
      const quality = Number($("batch-quality").value) / 100;
      const mime = fmt === "jpg" || fmt === "jpeg" ? "image/jpeg" : fmt === "webp" ? "image/webp" : "image/png";
      const recipe = {
        ...defaultParams(),
        ai_enhance: $("batch-ai").checked, remove_bg: $("batch-bg").checked,
        upscale_factor: Number($("batch-upscale").value), filter_name: $("batch-filter").value,
        denoise: Number($("batch-denoise").value), sharpen: Number($("batch-sharpen").value),
      };

      setLoading(true, `Processing ${files.length} image(s)...`);
      const t0 = performance.now();
      let done = 0;
      for (const file of files) {
        try {
          const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
          const el = await loadImageEl(url);
          const sc = document.createElement("canvas"); sc.width = el.naturalWidth; sc.height = el.naturalHeight;
          sc.getContext("2d").drawImage(el, 0, 0);
          const { canvas } = renderCanvasPipeline(sc, recipe);
          await new Promise((res) => canvas.toBlob((blob) => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `${file.name.replace(/\.[^.]+$/, "")}_enhanced.${fmt}`;
            a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
            res();
          }, mime, quality));
          done++;
        } catch {}
      }
      const totalMs = Math.round(performance.now() - t0);
      setLoading(false);
      const batch = {
        id: uid("bat"), name: $("batch-name").value || "Batch Enhancement",
        completed_count: done, total_count: files.length, total_ms: totalMs,
        created_at: new Date().toISOString(),
      };
      store.batches.unshift(batch);
      addLog("batch_process", "success", totalMs, { completed: done, total: files.length });
      $("batch-latest-result").classList.remove("hidden");
      $("batch-latest-result").innerHTML = `<strong>${escapeHtml(batch.name)}</strong> — ${done}/${files.length} downloaded in ${totalMs} ms`;
      $("batch-files-input").value = ""; $("batch-files-summary").textContent = "No files selected yet";
      toast(`Batch finished: ${done} image(s) enhanced & downloaded!`, "success");
      loadBatches();
    });
  }

  function loadBatches() {
    $("batch-list").innerHTML = store.batches.length
      ? store.batches.map((b) => `
        <div class="batch-item">
          <div><strong>${escapeHtml(b.name)}</strong><small>${b.completed_count}/${b.total_count} done · ${b.total_ms} ms · ${new Date(b.created_at).toLocaleString()}</small></div>
          <span class="status-pill status-ok">done</span>
        </div>`).join("")
      : `<div class="empty-state">No batch jobs yet.</div>`;
  }

  // ---------- History ----------
  function initHistory() {
    $("history-refresh-btn").addEventListener("click", loadHistory);
    $("history-filter").addEventListener("change", loadHistory);
    $("history-search").addEventListener("input", loadHistory);
  }

  function loadHistory() {
    const q = $("history-search").value.trim().toLowerCase();
    const src = $("history-filter").value;
    const items = store.history.filter((i) => i.user_id === state.user.id && (!q || i.original_filename.toLowerCase().includes(q)) && (!src || i.source_type === src));
    const grid = $("history-grid");
    if (!items.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No photos in history yet. Edit a photo to save it automatically.</div>`;
      return;
    }
    grid.innerHTML = items.map((img) => `
      <article class="history-card">
        <div class="history-thumb checkerboard"><img src="${img.thumb_url}" alt="${escapeHtml(img.original_filename)}" /></div>
        <div class="history-body">
          <div class="history-title">${escapeHtml(img.original_filename)}</div>
          <div class="history-meta">${img.enhanced_width}×${img.enhanced_height} · ${formatBytes(img.enhanced_size)} · ${img.source_type}</div>
          <div class="history-meta">Edited ${img.enhanced_count}× · ${new Date(img.updated_at).toLocaleString()}</div>
          <div class="history-actions">
            <button type="button" class="btn btn-primary btn-sm btn-pill" data-open-id="${img.id}">Open</button>
            <a class="btn btn-secondary btn-sm btn-pill" href="${img.enhanced_url}" download="${escapeHtml(img.original_filename)}">Download</a>
            <button type="button" class="btn btn-danger btn-sm btn-pill" data-del-id="${img.id}">Delete</button>
          </div>
        </div>
      </article>`).join("");
    grid.querySelectorAll("[data-open-id]").forEach((btn) => btn.addEventListener("click", async () => {
      const item = items.find((i) => i.id === btn.dataset.openId);
      if (!item) return;
      await openImageFromDataUrl(item.original_filename, item.original_url, item.source_type);
      state.params = { ...defaultParams(), ...(item.operations || {}) };
      switchView("editor");
    }));
    grid.querySelectorAll("[data-del-id]").forEach((btn) => btn.addEventListener("click", () => {
      store.history = store.history.filter((i) => i.id !== btn.dataset.delId);
      saveStore(store); toast("Deleted from history.", "info"); loadHistory();
    }));
  }

  // ---------- Profile ----------
  function initProfile() {
    $("profile-form").addEventListener("submit", (e) => {
      e.preventDefault();
      state.user.full_name = $("prof-name").value.trim();
      state.user.bio = $("prof-bio").value.trim();
      state.user.default_format = $("prof-format").value;
      state.user.default_quality = Number($("prof-quality").value);
      const u = store.users.find((x) => x.id === state.user.id);
      if (u) Object.assign(u, state.user);
      saveStore(store); renderAppChrome(); toast("Profile updated!", "success");
    });
    $("password-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (state.user.password !== btoa($("pw-current").value)) return toast("Current password is incorrect.", "error");
      state.user.password = btoa($("pw-new").value);
      const u = store.users.find((x) => x.id === state.user.id);
      if (u) u.password = state.user.password;
      saveStore(store); $("pw-current").value = ""; $("pw-new").value = "";
      toast("Password updated!", "success");
    });
  }

  function loadProfile() {
    $("prof-name").value = state.user.full_name;
    $("prof-email").value = state.user.email;
    $("prof-bio").value = state.user.bio || "";
    $("prof-format").value = state.user.default_format || "png";
    $("prof-quality").value = state.user.default_quality || 92;
    const myImgs = store.history.filter((h) => h.user_id === state.user.id);
    const edits = myImgs.reduce((a, b) => a + (b.enhanced_count || 0), 0);
    $("profile-stats").innerHTML = `
      <div class="kpi-mini"><strong>${myImgs.length}</strong><span>Images</span></div>
      <div class="kpi-mini"><strong>${edits}</strong><span>Edits</span></div>
      <div class="kpi-mini"><strong>${store.batches.length}</strong><span>Batches</span></div>`;
  }

  // ---------- Admin Dashboard ----------
  function initAdmin() {
    $("admin-refresh-btn").addEventListener("click", loadAdminDashboard);
    $("admin-settings-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const fmts = qsa("input[name='set-fmt']:checked").map((i) => i.value);
      if (!fmts.length) return toast("Keep at least one image format enabled.", "error");
      store.settings = {
        max_upload_size_mb: Number($("set-max-mb").value),
        max_batch_size: Number($("set-max-batch").value),
        max_upscale_factor: Number($("set-max-upscale").value),
        history_retention_days: Number($("set-retention").value),
        allowed_formats: fmts,
        ai_enhance_enabled: $("set-ai-enabled").checked,
        upscaling_enabled: $("set-upscale-enabled").checked,
        bg_removal_enabled: $("set-bg-enabled").checked,
      };
      saveStore(store); toast("Settings saved!", "success");
    });
  }

  function loadAdminDashboard() {
    if (!state.user || state.user.role !== "admin") return;
    const totalEdits = store.history.reduce((a, b) => a + (b.enhanced_count || 0), 0);
    const avgMs = totalEdits ? Math.round(store.history.reduce((a, b) => a + (b.last_processing_ms || 0), 0) / Math.max(1, store.history.length)) : 0;
    $("admin-kpi-grid").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Total Users</div><div class="kpi-value">${store.users.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">Active Users</div><div class="kpi-value">${store.users.filter((u) => u.is_active).length}</div></div>
      <div class="kpi-card"><div class="kpi-label">Stored Images</div><div class="kpi-value">${store.history.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Edits</div><div class="kpi-value">${totalEdits}</div></div>
      <div class="kpi-card"><div class="kpi-label">Avg Render</div><div class="kpi-value">${avgMs} ms</div></div>
      <div class="kpi-card"><div class="kpi-label">Storage Mode</div><div class="kpi-value" style="font-size:1.05rem;">Browser Local</div></div>`;
    $("admin-users-tbody").innerHTML = store.users.map((u) => `
      <tr>
        <td><strong>${escapeHtml(u.full_name)}</strong><br/><small style="color:var(--text-muted)">${escapeHtml(u.email)}</small></td>
        <td><span class="status-pill status-role">${u.role}</span></td>
        <td>${store.history.filter((h) => h.user_id === u.id).length}</td>
        <td><span class="status-pill ${u.is_active ? "status-ok" : "status-bad"}">${u.is_active ? "active" : "suspended"}</span></td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-ghost btn-sm btn-pill" data-toggle-role="${u.id}">${u.role === "admin" ? "Set User" : "Set Admin"}</button>
          ${u.id !== state.user.id ? `<button type="button" class="btn btn-danger btn-sm btn-pill" data-toggle-active="${u.id}">${u.is_active ? "Suspend" : "Activate"}</button>` : ""}
        </td>
      </tr>`).join("");
    qsa("[data-toggle-role]").forEach((btn) => btn.addEventListener("click", () => {
      const u = store.users.find((x) => x.id === Number(btn.dataset.toggleRole));
      if (u) { u.role = u.role === "admin" ? "user" : "admin"; saveStore(store); loadAdminDashboard(); }
    }));
    qsa("[data-toggle-active]").forEach((btn) => btn.addEventListener("click", () => {
      const u = store.users.find((x) => x.id === Number(btn.dataset.toggleActive));
      if (u) { u.is_active = !u.is_active; saveStore(store); loadAdminDashboard(); }
    }));
    const s = store.settings;
    $("set-max-mb").value = s.max_upload_size_mb; $("set-max-batch").value = s.max_batch_size;
    $("set-max-upscale").value = String(s.max_upscale_factor); $("set-retention").value = s.history_retention_days;
    $("set-ai-enabled").checked = s.ai_enhance_enabled; $("set-upscale-enabled").checked = s.upscaling_enabled;
    $("set-bg-enabled").checked = s.bg_removal_enabled;
    qsa("input[name='set-fmt']").forEach((cb) => { cb.checked = s.allowed_formats.includes(cb.value); });
    $("admin-logs-tbody").innerHTML = store.logs.slice(0, 30).map((l) => `
      <tr>
        <td>${new Date(l.created_at).toLocaleTimeString()}</td>
        <td>${escapeHtml(l.user_email)}</td>
        <td><code>${escapeHtml(l.action)}</code></td>
        <td><span class="status-pill ${l.status === "failed" ? "status-bad" : "status-ok"}">${escapeHtml(l.status)}</span></td>
        <td>${l.duration_ms ? `${l.duration_ms} ms` : "—"}</td>
        <td>${escapeHtml(JSON.stringify(l.details))}</td>
      </tr>`).join("");
  }

  function bootstrap() {
    qsa(".nav-link").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
    $("mobile-menu-btn").addEventListener("click", () => $("main-nav").classList.toggle("open"));
    initSlideshow();
    initAuth();
    initEditor();
    initBatch();
    initHistory();
    initProfile();
    initAdmin();
    if (state.user) renderAppChrome();
  }

  bootstrap();
})();
