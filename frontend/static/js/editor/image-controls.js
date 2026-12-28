/* ==========================================================
   editor/image-controls.js — Tool Strips, Tick-Dial & Export
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const {
    $, qsa, state, ADJUST_TOOLS, EXTRA_TOOLS, FILTERS, ASSETS_DIR,
    defaultParams, toast, addLog, loadImageEl,
  } = Lumina;

  function updateRulerFill(val, min, max) {
    const fill = $("ruler-fill");
    const span = max - min;
    if (min < 0 && max > 0) {
      const pct = ((val - min) / span) * 100;
      const center = ((0 - min) / span) * 100;
      fill.style.left = `${Math.min(pct, center)}%`;
      fill.style.width = `${Math.abs(pct - center)}%`;
    } else {
      fill.style.left = "0%";
      fill.style.width = `${((val - min) / span) * 100}%`;
    }
  }

  function computeAspectCrop(ratioKey) {
    if (!state.currentImage || ratioKey === "full") return { x: 0, y: 0, w: 1, h: 1 };
    if (ratioKey === "center") return { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
    const [rw, rh] = ratioKey.split(":").map(Number);
    const target = rw / rh;
    const cur = state.currentImage.original_width / state.currentImage.original_height;
    if (cur > target) {
      const w = target / cur;
      return { x: (1 - w) / 2, y: 0, w, h: 1 };
    }
    const h = cur / target;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }

  Lumina.renderAdjustStrip = function () {
    $("adjust-strip").innerHTML = ADJUST_TOOLS.map((t) => `
      <button type="button" class="gp-tool-tile" data-adjust-key="${t.key}">
        <span class="tile-icon">${t.icon}</span>
        <span class="tile-label">${t.label}</span>
      </button>`).join("");
    qsa("[data-adjust-key]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const meta = ADJUST_TOOLS.find((t) => t.key === btn.dataset.adjustKey);
        if (meta) Lumina.openScrubber(meta);
      })
    );
  };

  Lumina.renderFilterStrip = function () {
    const thumbSrc = state.currentImage ? state.currentImage.original_url : `${ASSETS_DIR}slide-3.jpg`;
    $("filter-strip").innerHTML = FILTERS.map((f) => `
      <button type="button" class="filter-tile${state.params.filter_name === f.key ? " active" : ""}" data-filter-key="${f.key}">
        <div class="filter-thumb"><img src="${thumbSrc}" style="filter:${f.css};" alt="${f.label}" loading="lazy" /></div>
        <span>${f.label}</span>
      </button>`).join("");
    qsa("[data-filter-key]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const key = btn.dataset.filterKey;
        state.params.filter_name = key;
        if (key !== "none" && state.params.filter_strength === 0) state.params.filter_strength = 100;
        qsa("[data-filter-key]").forEach((b) => b.classList.toggle("active", b === btn));
        if (!state.currentImage) return toast("Upload or load a sample photo first.", "info");
        if (key === "none") {
          Lumina.closeScrubber();
          await Lumina.commitProcessing("Removing filter...");
        } else {
          await Lumina.commitProcessing(`Applying ${key} filter...`);
          Lumina.openScrubber(EXTRA_TOOLS.filter_strength);
        }
      })
    );
  };

  Lumina.syncToolBadges = function () {
    qsa("[data-adjust-key]").forEach((btn) => {
      const k = btn.dataset.adjustKey;
      btn.classList.toggle("has-value", Math.abs(Number(state.params[k] || 0)) > 0.01);
      btn.classList.toggle("active", state.activeTool && state.activeTool.key === k);
    });
    qsa("[data-upscale-btn]").forEach((b) =>
      b.classList.toggle("active", Number(b.dataset.upscaleBtn) === state.params.upscale_factor)
    );
    $("action-ai-toggle").classList.toggle("active", Boolean(state.params.ai_enhance));
    $("action-bg-toggle").classList.toggle("active", Boolean(state.params.remove_bg));
    $("crop-flip-h-btn").classList.toggle("active", Boolean(state.params.flip_h));
    $("crop-flip-v-btn").classList.toggle("active", Boolean(state.params.flip_v));
  };

  Lumina.openScrubber = function (tool) {
    if (!state.currentImage) return toast("Upload a photo or click Try Sample first.", "info");
    state.activeTool = tool;
    const range = $("scrubber-range");
    range.min = String(tool.min);
    range.max = String(tool.max);
    const val = Number(state.params[tool.key] ?? 0);
    range.value = String(val);
    $("scrubber-tool-name").textContent = tool.label;
    $("scrubber-tool-icon").textContent = tool.icon;
    $("scrubber-tool-value").textContent = `${val}${tool.suffix}`;
    updateRulerFill(val, tool.min, tool.max);
    $("gp-scrubber").classList.remove("hidden");
    $("crop-grid").classList.toggle("hidden", tool.key !== "rotate");
    Lumina.syncToolBadges();
  };

  Lumina.closeScrubber = function () {
    state.activeTool = null;
    $("gp-scrubber").classList.add("hidden");
    $("crop-grid").classList.add("hidden");
    Lumina.clearLiveCssPreview();
    Lumina.syncToolBadges();
  };

  Lumina.setGpCategory = function (cat) {
    qsa(".gp-cat-btn").forEach((b) => b.classList.toggle("active", b.dataset.gpcat === cat));
    qsa(".gp-subpanel").forEach((p) => p.classList.toggle("active", p.dataset.gppane === cat));
    $("crop-grid").classList.toggle("hidden", cat !== "crop");
    if (cat !== "adjust" && cat !== "filters" && !(cat === "crop" && state.activeTool && state.activeTool.key === "rotate")) {
      $("gp-scrubber").classList.add("hidden");
    }
  };

  Lumina.downloadCurrent = async function (fmt = $("export-format").value, quality = Number($("export-quality").value)) {
    if (!state.currentImage) return;
    const imgEl = await loadImageEl(state.currentImage.enhanced_url);
    const c = document.createElement("canvas");
    c.width = imgEl.naturalWidth;
    c.height = imgEl.naturalHeight;
    const ctx = c.getContext("2d");
    if (fmt === "jpg" || fmt === "jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
    }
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
  };

  Lumina.initImageControls = function () {
    Lumina.renderAdjustStrip();
    Lumina.renderFilterStrip();

    qsa(".gp-cat-btn").forEach((btn) => btn.addEventListener("click", () => Lumina.setGpCategory(btn.dataset.gpcat)));

    $("scrubber-range").addEventListener("input", (e) => {
      if (!state.activeTool) return;
      const val = Number(e.target.value);
      state.params[state.activeTool.key] = val;
      $("scrubber-tool-value").textContent = `${val}${state.activeTool.suffix}`;
      updateRulerFill(val, state.activeTool.min, state.activeTool.max);
      Lumina.applyLiveCssPreview(state.activeTool.key, val);
    });
    $("scrubber-reset-btn").addEventListener("click", async () => {
      if (!state.activeTool) return;
      const k = state.activeTool.key;
      const def = defaultParams()[k];
      state.params[k] = def;
      $("scrubber-range").value = String(def);
      $("scrubber-tool-value").textContent = `${def}${state.activeTool.suffix}`;
      updateRulerFill(def, state.activeTool.min, state.activeTool.max);
      Lumina.clearLiveCssPreview();
      Lumina.syncToolBadges();
      await Lumina.commitProcessing(`Reset ${state.activeTool.label}...`);
    });
    $("scrubber-done-btn").addEventListener("click", async () => {
      await Lumina.commitProcessing();
      Lumina.closeScrubber();
    });

    $("action-auto-enhance").addEventListener("click", async () => { state.params.ai_enhance = true; await Lumina.commitProcessing("Running AI Auto-Enhance..."); });
    $("action-auto-denoise-light").addEventListener("click", async () => { state.params.denoise = 30; await Lumina.commitProcessing("Applying Light Noise Reduction..."); });
    $("action-auto-denoise-strong").addEventListener("click", async () => { state.params.denoise = 78; await Lumina.commitProcessing("Applying Strong Noise Reduction..."); });
    $("action-auto-portrait").addEventListener("click", async () => { state.params.portrait_light = 55; await Lumina.commitProcessing("Applying Portrait Light..."); });
    $("action-auto-upscale").addEventListener("click", async () => { state.params.upscale_factor = 2; await Lumina.commitProcessing("Upscaling 2× HD..."); });
    $("action-auto-bg").addEventListener("click", async () => { state.params.remove_bg = true; $("export-format").value = "png"; await Lumina.commitProcessing("Removing background..."); });

    qsa("[data-action-tool]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.actionTool;
        const meta = ADJUST_TOOLS.find((t) => t.key === key) || EXTRA_TOOLS[key];
        if (meta) Lumina.openScrubber(meta);
      })
    );
    $("action-ai-toggle").addEventListener("click", async () => { state.params.ai_enhance = !state.params.ai_enhance; await Lumina.commitProcessing(); });
    $("action-bg-toggle").addEventListener("click", async () => {
      state.params.remove_bg = !state.params.remove_bg;
      if (state.params.remove_bg) $("export-format").value = "png";
      await Lumina.commitProcessing();
    });
    qsa("[data-upscale-btn]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        state.params.upscale_factor = Number(btn.dataset.upscaleBtn);
        await Lumina.commitProcessing(`Scaling ${state.params.upscale_factor}×...`);
      })
    );

    qsa("[data-crop]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        qsa("[data-crop]").forEach((b) => b.classList.toggle("active", b === btn));
        const c = computeAspectCrop(btn.dataset.crop);
        Object.assign(state.params, { crop_x: c.x, crop_y: c.y, crop_w: c.w, crop_h: c.h });
        if (state.currentImage) await Lumina.commitProcessing("Cropping photo...");
      })
    );
    $("crop-straighten-btn").addEventListener("click", () => Lumina.openScrubber(EXTRA_TOOLS.rotate));
    qsa("[data-rot-step]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        state.params.rotate = (state.params.rotate + Number(btn.dataset.rotStep)) % 360;
        if (state.currentImage) await Lumina.commitProcessing("Rotating...");
      })
    );
    $("crop-flip-h-btn").addEventListener("click", async () => {
      state.params.flip_h = !state.params.flip_h;
      if (state.currentImage) await Lumina.commitProcessing("Flipping...");
    });
    $("crop-flip-v-btn").addEventListener("click", async () => {
      state.params.flip_v = !state.params.flip_v;
      if (state.currentImage) await Lumina.commitProcessing("Flipping...");
    });
    $("apply-resize-btn").addEventListener("click", async () => {
      state.params.resize_width = $("ctrl-resize-w").value ? Number($("ctrl-resize-w").value) : null;
      state.params.resize_height = $("ctrl-resize-h").value ? Number($("ctrl-resize-h").value) : null;
      if (state.currentImage) await Lumina.commitProcessing("Resizing...");
    });

    $("export-quality").addEventListener("input", (e) => {
      $("export-quality-val").textContent = `${e.target.value}%`;
    });
    $("download-btn").addEventListener("click", () => Lumina.downloadCurrent());
    $("top-save-btn").addEventListener("click", () => Lumina.downloadCurrent());

    $("reset-image-btn").addEventListener("click", () => {
      if (!state.currentImage) return;
      state.params = defaultParams();
      state.currentImage.enhanced_url = state.currentImage.original_url;
      state.currentImage.enhanced_width = state.currentImage.original_width;
      state.currentImage.enhanced_height = state.currentImage.original_height;
      state.currentImage.enhanced_size = state.currentImage.original_size;
      state.currentImage.has_alpha = false;
      state.currentImage.last_processing_ms = 0;
      Lumina.closeScrubber();
      Lumina.renderCurrentImage();
      toast("Restored original photo.", "info");
    });
  };
})();
