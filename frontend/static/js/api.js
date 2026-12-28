/* ==========================================================
   api.js — Standalone localStorage Store & Canvas Pixel Engine
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;

  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  Lumina.loadStore = function () {
    try {
      const raw = localStorage.getItem(Lumina.STORE_KEY);
      if (raw) return { ...Lumina.defaultStore(), ...JSON.parse(raw) };
    } catch {}
    const fresh = Lumina.defaultStore();
    Lumina.saveStore(fresh);
    return fresh;
  };

  Lumina.saveStore = function (data = Lumina.store) {
    try {
      localStorage.setItem(Lumina.STORE_KEY, JSON.stringify(data));
    } catch {
      if (data.history && data.history.length > 4) {
        data.history = data.history.slice(0, 4);
        try { localStorage.setItem(Lumina.STORE_KEY, JSON.stringify(data)); } catch {}
      }
    }
  };

  Lumina.store = Lumina.loadStore();
  Lumina.state.user = Lumina.store.users.find((u) => u.id === Lumina.store.currentUserId && u.is_active) || null;

  Lumina.addLog = function (action, status = "success", duration_ms = 0, details = {}) {
    Lumina.store.logs.unshift({
      id: Date.now() + Math.random(),
      user_email: Lumina.state.user ? Lumina.state.user.email : "guest",
      action, status, duration_ms, details,
      created_at: new Date().toISOString(),
    });
    if (Lumina.store.logs.length > 60) Lumina.store.logs.length = 60;
    Lumina.saveStore();
  };

  Lumina.saveSession = function (user) {
    Lumina.state.user = user;
    Lumina.store.currentUserId = user.id;
    Lumina.saveStore();
    Lumina.renderAppChrome();
  };

  Lumina.clearSession = function () {
    Lumina.state.user = null;
    Lumina.state.currentImage = null;
    Lumina.state.sourceCanvas = null;
    Lumina.state.params = Lumina.defaultParams();
    Lumina.store.currentUserId = null;
    Lumina.saveStore();
    Lumina.$("app-shell").classList.add("hidden");
    Lumina.$("auth-view").classList.remove("hidden");
    if (Lumina.startSlideshow) Lumina.startSlideshow();
  };

  Lumina.loadImageEl = function (src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load image file."));
      img.src = src;
    });
  };

  Lumina.makeThumbUrl = function (canvas, maxDim = 320) {
    const t = document.createElement("canvas");
    const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
    t.width = Math.max(1, Math.round(canvas.width * scale));
    t.height = Math.max(1, Math.round(canvas.height * scale));
    t.getContext("2d").drawImage(canvas, 0, 0, t.width, t.height);
    return t.toDataURL("image/webp", 0.78);
  };

  Lumina.dataUrlBytes = function (url) {
    return Math.round(((url.split(",")[1] || "").length) * 0.75);
  };

  Lumina.makeSampleDataUrl = function (w = 960, h = 640) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#d9cfc6"); grad.addColorStop(1, "#b8aaa0");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(85, 65, 50, 0.32)";
    ctx.beginPath(); ctx.ellipse(w / 2, h * 0.81, 210, 28, 0, 0, Math.PI * 2); ctx.fill();

    const cx = w / 2, cy = h * 0.48;
    ctx.fillStyle = "#2b1a12"; roundRect(ctx, cx - 185, cy - 145, 370, 295, 42); ctx.fill();
    ctx.fillStyle = "#3c261b"; roundRect(ctx, cx - 172, cy - 132, 344, 269, 36); ctx.fill();
    ctx.fillStyle = "#21120c";
    ctx.beginPath(); ctx.moveTo(cx - 72, cy - 145); ctx.lineTo(cx - 42, cy - 190); ctx.lineTo(cx + 42, cy - 190); ctx.lineTo(cx + 72, cy - 145); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#e07b52"; ctx.beginPath(); ctx.arc(cx + 122, cy - 92, 20, 0, Math.PI * 2); ctx.fill();
    [[118, "#160d09"], [100, "#6d5040"], [88, "#1c120d"], [70, "#2f78a3"], [50, "#194366"], [32, "#120a07"]].forEach(([r, col]) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy + 6, r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = "#a8e6ff"; ctx.beginPath(); ctx.arc(cx - 32, cy - 22, 19, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd79c"; ctx.beginPath(); ctx.arc(cx + 28, cy + 32, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(cx - 14, cy - 10, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e6a74c"; roundRect(ctx, cx - 115, cy + 160, 230, 18, 9); ctx.fill();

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
  };

  Lumina.renderCanvasPipeline = function (sourceImg, p, settings = Lumina.store.settings) {
    const t0 = performance.now();
    const sx = Math.round(sourceImg.width * p.crop_x);
    const sy = Math.round(sourceImg.height * p.crop_y);
    const sw = Math.max(8, Math.round(sourceImg.width * p.crop_w));
    const sh = Math.max(8, Math.round(sourceImg.height * p.crop_h));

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

    // Noise Reduction (edge-preserving 3x3 blend)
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

    // Background Removal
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
        if (minD < thresh) data[i + 3] = 0;
        else if (minD < thresh + 22) data[i + 3] = Math.round(((minD - thresh) / 22) * 255);
      }
    }

    // AI Auto-Enhance stats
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
        if (p.black_point || p.white_point) { r = (r - bp) * bwScale; g = (g - bp) * bwScale; b = (b - bp) * bwScale; }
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

    if (p.sharpen > 0 || (p.ai_enhance && settings.ai_enhance_enabled) || maxUpscale > 1) {
      const amt = (p.sharpen / 100) * 1.15 + (p.ai_enhance ? 0.18 : 0) + (maxUpscale > 1 ? 0.16 : 0);
      const copy = new Uint8ClampedArray(data);
      const step = finalW * 4;
      for (let y = 1; y < finalH - 1; y++) {
        for (let x = 1; x < finalW - 1; x++) {
          const idx = (y * finalW + x) * 4;
          if (copy[idx + 3] === 0) continue;
          for (let c = 0; c < 3; c++) {
            const sharp = copy[idx + c] * 5 - (copy[idx - step + c] + copy[idx + step + c] + copy[idx - 4 + c] + copy[idx + 4 + c]);
            data[idx + c] = clamp(copy[idx + c] * (1 - amt) + sharp * amt);
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return { canvas, duration_ms: Math.round((performance.now() - t0) * 10) / 10, has_alpha: hasAlpha };
  };
})();
