/* ==========================================================
   editor/image-preview.js — Preview, Split Compare & Live CSS
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const { $, qsa, state, FILTERS, formatBytes } = Lumina;

  Lumina.clearLiveCssPreview = function () {
    ["img-enhanced-split", "img-enhanced-side"].forEach((id) => {
      if ($(id)) {
        $(id).style.filter = "";
        $(id).style.transform = "";
      }
    });
  };

  Lumina.applyLiveCssPreview = function (toolKey, val) {
    const els = [$("img-enhanced-split"), $("img-enhanced-side")].filter(Boolean);
    if (toolKey === "rotate") {
      els.forEach((el) => {
        el.style.transform = `rotate(${val}deg) scale(${1 + Math.abs(val) * 0.008})`;
      });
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
    els.forEach((el) => {
      el.style.filter = f.join(" ");
    });
  };

  Lumina.setCompareMode = function (mode) {
    state.compareMode = mode;
    qsa("[data-compare-mode]").forEach((b) => b.classList.toggle("active", b.dataset.compareMode === mode));
    $("split-wrapper").classList.toggle("hidden", mode !== "slider");
    $("side-wrapper").classList.toggle("hidden", mode !== "side");
  };

  Lumina.updateSplitPosition = function (pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct)));
    $("split-range").value = String(clamped);
    $("split-overlay").style.clipPath = `inset(0 ${100 - clamped}% 0 0)`;
    $("split-handle").style.left = `${clamped}%`;
  };

  Lumina.renderCurrentImage = function () {
    const img = state.currentImage;
    const hasImg = Boolean(img);
    $("upload-dropzone").classList.toggle("hidden", hasImg);
    $("compare-stage").classList.toggle("hidden", !hasImg);
    ["top-save-btn", "download-btn", "reset-image-btn"].forEach((id) => {
      $(id).disabled = !hasImg;
    });
    $("change-image-btn").textContent = hasImg ? "Change Image" : "+ Upload Photo";
    $("close-image-btn").classList.toggle("hidden", !hasImg);
    if (!hasImg) return;

    Lumina.clearLiveCssPreview();
    $("img-original-split").src = img.original_url;
    $("img-enhanced-split").src = img.enhanced_url;
    $("img-original-side").src = img.original_url;
    $("img-enhanced-side").src = img.enhanced_url;
    $("meta-name").textContent = img.original_filename;
    $("meta-dims").textContent = `${img.original_width}×${img.original_height} → ${img.enhanced_width}×${img.enhanced_height} px`;
    $("meta-size").textContent = `${formatBytes(img.original_size)} → ${formatBytes(img.enhanced_size)}`;
    $("meta-time").textContent = img.last_processing_ms ? `Rendered in ${img.last_processing_ms} ms` : "Original preview";
    $("meta-alpha").classList.toggle("hidden", !img.has_alpha);

    if (Lumina.renderFilterStrip) Lumina.renderFilterStrip();
    if (Lumina.syncToolBadges) Lumina.syncToolBadges();
  };

  Lumina.initImagePreview = function () {
    qsa("[data-compare-mode]").forEach((b) => b.addEventListener("click", () => Lumina.setCompareMode(b.dataset.compareMode)));
    $("split-range").addEventListener("input", (e) => Lumina.updateSplitPosition(e.target.value));
    Lumina.updateSplitPosition(50);
  };
})();
