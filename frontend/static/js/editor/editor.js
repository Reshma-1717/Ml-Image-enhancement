/* ==========================================================
   editor/editor.js — Editor Orchestrator & Commit Pipeline
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const {
    $, state, store, toast, setLoading, addLog,
    renderCanvasPipeline, makeThumbUrl, dataUrlBytes,
  } = Lumina;

  Lumina.commitProcessing = async function (label = "Rendering adjustments...") {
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

      const idx = store.history.findIndex((h) => h.id === state.currentImage.id);
      const entry = {
        ...state.currentImage,
        original_url: state.currentImage.thumb_orig || state.currentImage.thumb_url,
        enhanced_url: state.currentImage.thumb_url,
      };
      if (idx >= 0) store.history[idx] = entry;
      else store.history.unshift(entry);
      if (store.history.length > 24) store.history.length = 24;

      addLog("image_enhance", "success", duration_ms, {
        filter: state.params.filter_name,
        upscale: state.params.upscale_factor,
        bg_removed: state.params.remove_bg,
      });

      if (has_alpha && $("export-format").value === "jpg") $("export-format").value = "png";
      Lumina.renderCurrentImage();
      toast(`Updated in ${duration_ms} ms`, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  Lumina.initEditor = function () {
    Lumina.initImagePreview();
    Lumina.initImageUpload();
    Lumina.initImageControls();
  };
})();
