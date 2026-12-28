/* ==========================================================
   editor/image-upload.js — Upload, Change, Remove & Drag-Drop
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const {
    $, state, store, defaultParams, toast, setLoading, addLog,
    loadImageEl, makeThumbUrl, dataUrlBytes, makeSampleDataUrl, uid, switchView,
  } = Lumina;

  Lumina.openImageFromDataUrl = async function (filename, dataUrl, sourceType = "single") {
    const imgEl = await loadImageEl(dataUrl);
    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = imgEl.naturalWidth;
    srcCanvas.height = imgEl.naturalHeight;
    srcCanvas.getContext("2d").drawImage(imgEl, 0, 0);
    const thumb = makeThumbUrl(srcCanvas, 300);
    state.sourceCanvas = srcCanvas;
    state.params = defaultParams();
    state.currentImage = {
      id: uid("img"),
      user_id: state.user.id,
      original_filename: filename,
      original_url: dataUrl,
      enhanced_url: dataUrl,
      thumb_url: thumb,
      thumb_orig: thumb,
      original_width: imgEl.naturalWidth,
      original_height: imgEl.naturalHeight,
      enhanced_width: imgEl.naturalWidth,
      enhanced_height: imgEl.naturalHeight,
      original_size: dataUrlBytes(dataUrl),
      enhanced_size: dataUrlBytes(dataUrl),
      has_alpha: false,
      operations: {},
      enhanced_count: 0,
      last_processing_ms: 0,
      source_type: sourceType,
      updated_at: new Date().toISOString(),
    };
    if (Lumina.closeScrubber) Lumina.closeScrubber();
    Lumina.renderCurrentImage();
  };

  Lumina.uploadSingleFile = function (file) {
    if (!file) return;
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!store.settings.allowed_formats.includes(ext)) {
      return toast(`Unsupported format .${ext}`, "error");
    }
    if (file.size > store.settings.max_upload_size_mb * 1024 * 1024) {
      return toast(`Max upload size is ${store.settings.max_upload_size_mb} MB`, "error");
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await Lumina.openImageFromDataUrl(file.name, reader.result, "single");
        addLog("image_upload", "success", 0, { filename: file.name });
        toast(`Loaded ${file.name}`, "success");
      } catch (err) {
        toast(err.message, "error");
      }
    };
    reader.readAsDataURL(file);
  };

  Lumina.loadSampleImage = async function () {
    setLoading(true, "Generating sample studio photo...");
    try {
      const url = makeSampleDataUrl();
      await Lumina.openImageFromDataUrl("studio_lens_sample.png", url, "sample");
      addLog("image_sample_load");
      toast("Sample loaded — tap any tool below to edit live!", "success");
    } finally {
      setLoading(false);
    }
  };

  Lumina.clearCurrentImage = function () {
    state.currentImage = null;
    state.sourceCanvas = null;
    state.params = defaultParams();
    if (Lumina.closeScrubber) Lumina.closeScrubber();
    Lumina.renderCurrentImage();
    toast("Image removed. Upload or drop a new photo anytime.", "info");
  };

  Lumina.initImageUpload = function () {
    $("single-file-input").addEventListener("change", (e) => {
      Lumina.uploadSingleFile(e.target.files[0]);
      e.target.value = "";
    });
    $("change-image-btn").addEventListener("click", () => $("single-file-input").click());
    $("meta-change-btn").addEventListener("click", () => $("single-file-input").click());
    $("meta-batch-btn").addEventListener("click", () => switchView("batch"));
    $("close-image-btn").addEventListener("click", Lumina.clearCurrentImage);
    $("stage-remove-x").addEventListener("click", Lumina.clearCurrentImage);
    $("dropzone-browse-btn").addEventListener("click", () => $("single-file-input").click());
    $("load-sample-btn").addEventListener("click", Lumina.loadSampleImage);
    $("dropzone-sample-btn").addEventListener("click", Lumina.loadSampleImage);

    [$("upload-dropzone"), $("compare-stage")].forEach((target) => {
      ["dragenter", "dragover"].forEach((ev) =>
        target.addEventListener(ev, (e) => { e.preventDefault(); target.classList.add("dragover"); })
      );
      ["dragleave", "drop"].forEach((ev) =>
        target.addEventListener(ev, (e) => { e.preventDefault(); target.classList.remove("dragover"); })
      );
      target.addEventListener("drop", (e) => {
        const f = e.dataTransfer.files[0];
        if (f) Lumina.uploadSingleFile(f);
      });
    });
  };
})();
