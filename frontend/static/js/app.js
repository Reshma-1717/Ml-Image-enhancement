
/*
 * app.js — Batch, History, Profile & App Bootstrap
 *
 * Responsibilities:
 * 1. Process multiple images through the authenticated FastAPI backend.
 * 2. Save and retrieve persistent batch history from MongoDB.
 * 3. Retrieve and manage persistent image history.
 * 4. Update user profiles and passwords through authenticated APIs.
 * 5. Initialize application modules and navigation.
 *
 * Architecture:
 * - Browser Canvas prepares source images for backend processing.
 * - FastAPI processes images and saves their files and metadata.
 * - MongoDB stores image records and persistent batch summaries.
 * - Backend ownership checks isolate each user's records.
 * - No admin dashboard or admin user-management functionality.
 */

(function () {
  "use strict";

  const Lumina = window.Lumina;

  const {
    $, qsa, state, store, addLog, toast, setLoading,
    formatBytes, escapeHtml, defaultParams,
    loadImageEl, renderAppChrome, switchView,
  } = Lumina;

  // ==========================================================
  // Shared Helpers
  // ==========================================================

  /**
   * Send an authenticated JSON request to the authentication API.
   */
  async function authRequest(endpoint, options = {}) {
    const token = sessionStorage.getItem("lumina_access_token");

    if (!token) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${token}`);

    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`/api/v1/auth${endpoint}`, {
      ...options,
      headers,
    });

    let data = {};

    try {
      data = await response.json();
    } catch {
      // Preserve a useful fallback if the response is not JSON.
    }

    if (!response.ok) {
      throw new Error(
        data.detail || data.message || "The account request failed."
      );
    }

    return data;
  }

  /**
   * Support both current backend and legacy frontend name fields.
   */
  function getUserName(user) {
    return user?.name || user?.full_name || user?.email || "User";
  }

  /**
   * Return the currently authenticated user's ID.
   */
  function getCurrentUserId() {
    return state.user?.id ? String(state.user.id) : null;
  }

  // ==========================================================
  // Persistent Batch History
  // ==========================================================

  // This array contains records retrieved from MongoDB.
  // It is not used as a localStorage persistence mechanism.
  let backendBatchItems = [];

  /**
   * Return batch records retrieved for the authenticated user.
   * The backend performs the actual ownership filtering.
   */
  function getCurrentUserBatches() {
    return backendBatchItems;
  }

  /**
   * Retrieve and display persistent batch history from MongoDB.
   */
  async function loadBatches() {
    const container = $("batch-list");

    container.innerHTML = `
      <div class="empty-state">Loading batch history...</div>
    `;

    try {
      const response = await Lumina.backendApi.getBatches(1, 100);

      backendBatchItems = response.batches || [];

      container.innerHTML = backendBatchItems.length
        ? backendBatchItems.map((batch) => `
            <div class="batch-item">
              <div>
                <strong>
                  ${escapeHtml(batch.name || "Batch Enhancement")}
                </strong>
                <small>
                  ${Number(batch.completed_count) || 0}/${Number(batch.total_count) || 0} done
                  · ${Number(batch.total_ms) || 0} ms
                  · ${new Date(batch.created_at).toLocaleString()}
                </small>
              </div>

              <span class="status-pill status-ok">
                ${Number(batch.failed_count) > 0 ? "partial" : "done"}
              </span>
            </div>
          `).join("")
        : `<div class="empty-state">No batch jobs yet.</div>`;

    } catch (error) {
      console.error("Batch history loading failed:", error);

      backendBatchItems = [];

      container.innerHTML = `
        <div class="empty-state">
          Could not load batch history.
          Please refresh or sign in again.
        </div>
      `;
    }
  }

  // ==========================================================
  // Batch Processing
  // ==========================================================

  /**
   * Register batch controls and process selected images through
   * the authenticated FastAPI backend.
   *
   * Each successful image is saved as an individual image record.
   * Once processing finishes, the batch summary is saved separately
   * through the persistent batch-history API.
   */
  function initBatch() {
    $("batch-denoise").addEventListener("input", (event) => {
      $("val-batch-denoise").textContent = event.target.value;
    });

    $("batch-sharpen").addEventListener("input", (event) => {
      $("val-batch-sharpen").textContent = event.target.value;
    });

    $("batch-files-input").addEventListener("change", (event) => {
      const count = event.target.files.length;

      $("batch-files-summary").textContent = count
        ? `${count} image(s) selected`
        : "No files selected yet";
    });

    $("refresh-batches-btn").addEventListener("click", loadBatches);

    $("batch-form").addEventListener("submit", async (event) => {
      event.preventDefault();

      // Only authenticated users can process and save images.
      if (!getCurrentUserId()) {
        return toast(
          "Please sign in before processing a batch.",
          "error"
        );
      }

      const files = Array.from(
        $("batch-files-input").files || []
      );

      if (!files.length) {
        return toast("Select at least one image.", "error");
      }

      if (files.length > store.settings.max_batch_size) {
        return toast(
          `Maximum batch size is ${store.settings.max_batch_size}.`,
          "error"
        );
      }

      // Validate every selected file before starting processing.
      const allowedFormats = store.settings.allowed_formats;
      const maxBytes =
        store.settings.max_upload_size_mb * 1024 * 1024;

      for (const file of files) {
        const extension = (
          file.name.split(".").pop() || ""
        ).toLowerCase();

        if (!allowedFormats.includes(extension)) {
          return toast(
            `${file.name}: unsupported image format.`,
            "error"
          );
        }

        if (file.size > maxBytes) {
          return toast(
            `${file.name}: exceeds the ${store.settings.max_upload_size_mb} MB limit.`,
            "error"
          );
        }
      }

      const format = $("batch-format").value.toLowerCase();

      const quality = Math.max(
        10,
        Math.min(100, Number($("batch-quality").value) || 92)
      );

      // Build the flat processing-parameter object expected by FastAPI.
      const recipe = {
        ...defaultParams(),
        ai_enhance: $("batch-ai").checked,
        remove_bg: $("batch-bg").checked,
        upscale_factor: Number($("batch-upscale").value),
        filter_name: $("batch-filter").value,
        denoise: Number($("batch-denoise").value),
        sharpen: Number($("batch-sharpen").value),
      };

      const startTime = performance.now();

      let completed = 0;
      let failed = 0;

      setLoading(
        true,
        `Preparing batch of ${files.length} images...`
      );

      try {
        // Process images sequentially to avoid excessive concurrent
        // uploads and unnecessary memory usage in the browser.
        for (let index = 0; index < files.length; index++) {
          const file = files[index];

          setLoading(
            true,
            `Processing image ${index + 1} of ${files.length}: ${file.name}`
          );

          try {
            // Read the original selected file.
            const dataUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();

              reader.onload = () => resolve(reader.result);

              reader.onerror = () => {
                reject(new Error(`Could not read ${file.name}.`));
              };

              reader.readAsDataURL(file);
            });

            const image = await loadImageEl(dataUrl);

            // Prepare an untouched source canvas for backend processing.
            const sourceCanvas = document.createElement("canvas");

            sourceCanvas.width = image.naturalWidth;
            sourceCanvas.height = image.naturalHeight;

            const context = sourceCanvas.getContext("2d");

            if (!context) {
              throw new Error("Canvas processing is unavailable.");
            }

            context.drawImage(image, 0, 0);

            // Upload the source and processing recipe to FastAPI.
            const result = await Lumina.backendApi.enhanceImage({
              sourceCanvas,
              filename: file.name,
              params: recipe,
              outputFormat: format,
              quality,
            });

            if (!result || !result.image_id) {
              throw new Error(
                "The backend did not return a saved image ID."
              );
            }

            // Download the actual backend-generated enhanced image.
            const blob = await Lumina.backendApi.downloadImage(
              result.image_id,
              "download"
            );

            const objectUrl = URL.createObjectURL(blob);

            try {
              const link = document.createElement("a");

              link.href = objectUrl;
              link.download =
                `${file.name.replace(/\.[^.]+$/, "")}_enhanced.${format}`;

              document.body.appendChild(link);
              link.click();
              link.remove();

            } finally {
              // Release the temporary URL after download begins.
              window.setTimeout(() => {
                URL.revokeObjectURL(objectUrl);
              }, 1500);
            }

            completed++;

          } catch (error) {
            failed++;

            console.error(
              `Backend batch processing failed for ${file.name}:`,
              error
            );
          }
        }

      } finally {
        setLoading(false);
      }

      // Calculate total duration, including individual image processing.
      const totalMs = Math.round(performance.now() - startTime);

      // Prepare the batch summary for the MongoDB API.
      const batchData = {
        name: $("batch-name").value.trim() || "Batch Enhancement",
        completed_count: completed,
        failed_count: failed,
        total_count: files.length,
        total_ms: totalMs,
      };

      let batchSaved = false;

      try {
        // The backend generates the batch ID and assigns user ownership.
        await Lumina.backendApi.createBatch(batchData);

        batchSaved = true;

      } catch (error) {
        console.error("Could not save batch history:", error);
      }

      addLog(
        "batch_process",
        failed ? "partial" : "success",
        totalMs,
        {
          completed,
          failed,
          total: files.length,
        }
      );

      $("batch-latest-result").classList.remove("hidden");

      $("batch-latest-result").innerHTML = `
        <strong>${escapeHtml(batchData.name)}</strong>
        — ${completed}/${files.length} successfully processed
        in ${totalMs} ms
        ${failed ? `(${failed} failed)` : ""}
        ${batchSaved ? " · Batch history saved" : " · Batch history could not be saved"}
      `;

      $("batch-files-input").value = "";
      $("batch-files-summary").textContent = "No files selected yet";

      if (batchSaved) {
        toast(
          `Batch finished: ${completed} successful, ${failed} failed.`,
          failed ? "info" : "success"
        );
      } else {
        toast(
          "Images were processed, but batch history could not be saved.",
          "error"
        );
      }

      // Refresh both persistent image and batch history.
      if (typeof Lumina.loadHistory === "function") {
        await Lumina.loadHistory();
      }

      await loadBatches();
      loadProfile();
    });
  }

  // ==========================================================
  // Image History — Backend / MongoDB
  // ==========================================================

  let backendHistoryItems = [];

  // Cache temporary browser URLs for downloaded thumbnails.
  const historyThumbnailUrls = new Map();

  /**
   * Release cached thumbnail URLs before refreshing image history.
   */
  function clearHistoryThumbnailUrls() {
    for (const url of historyThumbnailUrls.values()) {
      URL.revokeObjectURL(url);
    }

    historyThumbnailUrls.clear();
  }

  /**
   * Retrieve an authenticated thumbnail as a browser object URL.
   */
  async function getHistoryThumbnail(imageId) {
    if (historyThumbnailUrls.has(imageId)) {
      return historyThumbnailUrls.get(imageId);
    }

    const blob = await Lumina.backendApi.downloadImage(
      imageId,
      "thumbnail"
    );

    const url = URL.createObjectURL(blob);

    historyThumbnailUrls.set(imageId, url);

    return url;
  }

  /**
   * Download a Blob through a temporary browser URL.
   */
  function downloadHistoryBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  /**
   * Retrieve and display the authenticated user's saved images.
   */
  async function loadHistory() {
    const grid = $("history-grid");

    if (!Lumina.backendApi) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          Image history service is unavailable.
        </div>
      `;
      return;
    }

    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;">
        Loading your saved images...
      </div>
    `;

    try {
      const response = await Lumina.backendApi.getHistory(1, 100);

      backendHistoryItems = response.images || [];

      clearHistoryThumbnailUrls();

      const query = $("history-search").value
        .trim()
        .toLowerCase();

      const items = backendHistoryItems.filter((image) => {
        const filename = image.original_filename || "";

        return !query || filename.toLowerCase().includes(query);
      });

      if (!items.length) {
        grid.innerHTML = `
          <div class="empty-state" style="grid-column:1/-1;">
            No saved images found. Export an enhanced image to add it here.
          </div>
        `;
        return;
      }

      const cards = await Promise.all(
        items.map(async (image) => {
          let thumbnailUrl = "";

          try {
            thumbnailUrl = await getHistoryThumbnail(image.image_id);

          } catch (error) {
            console.warn(
              "Could not load history thumbnail:",
              image.image_id,
              error
            );
          }

          const filename =
            image.original_filename || "Untitled image";

          const date = image.created_at
            ? new Date(image.created_at).toLocaleString()
            : "Date unavailable";

          return `
            <article class="history-card">
              <div class="history-thumb checkerboard">
                ${
                  thumbnailUrl
                    ? `
                      <img
                        src="${thumbnailUrl}"
                        alt="${escapeHtml(filename)}"
                        loading="lazy"
                      />
                    `
                    : `<div class="empty-state">Preview unavailable</div>`
                }
              </div>

              <div class="history-body">
                <div class="history-title">
                  ${escapeHtml(filename)}
                </div>

                <div class="history-meta">
                  ${image.width || 0} × ${image.height || 0}
                  · ${formatBytes(image.file_size_bytes || 0)}
                  · ${escapeHtml(
                    (image.output_format || "image").toUpperCase()
                  )}
                </div>

                <div class="history-meta">
                  Saved ${escapeHtml(date)}
                  · ${image.processing_time_ms || 0} ms
                </div>

                <div class="history-actions">
                  <button
                    type="button"
                    class="btn btn-primary btn-sm btn-pill"
                    data-open-id="${escapeHtml(image.image_id)}"
                  >
                    Open
                  </button>

                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-pill"
                    data-download-id="${escapeHtml(image.image_id)}"
                  >
                    Download
                  </button>

                  <button
                    type="button"
                    class="btn btn-danger btn-sm btn-pill"
                    data-del-id="${escapeHtml(image.image_id)}"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          `;
        })
      );

      grid.innerHTML = cards.join("");

      // Open both original and enhanced versions in the editor.
      grid.querySelectorAll("[data-open-id]").forEach((button) => {
        button.addEventListener("click", async () => {
          const image = backendHistoryItems.find(
            (item) => item.image_id === button.dataset.openId
          );

          if (!image) return;

          try {
            setLoading(true, "Opening saved image...");

            const [originalBlob, enhancedBlob] = await Promise.all([
              Lumina.backendApi.downloadImage(
                image.image_id,
                "original"
              ),
              Lumina.backendApi.downloadImage(
                image.image_id,
                "download"
              ),
            ]);

            // Convert backend files into data URLs for the editor.
            const blobToDataUrl = (blob) =>
              new Promise((resolve, reject) => {
                const reader = new FileReader();

                reader.onload = () => resolve(reader.result);

                reader.onerror = () => {
                  reject(
                    new Error("Could not load saved image data.")
                  );
                };

                reader.readAsDataURL(blob);
              });

            const [originalDataUrl, enhancedDataUrl] = await Promise.all([
              blobToDataUrl(originalBlob),
              blobToDataUrl(enhancedBlob),
            ]);

            await Lumina.openImageFromDataUrl(
              image.original_filename || "saved_image",
              originalDataUrl,
              "single"
            );

            // Restore the backend-generated enhanced preview.
            state.currentImage.enhanced_url = enhancedDataUrl;
            state.currentImage.backend_image_id = image.image_id;
            state.currentImage.enhanced_width = image.width;
            state.currentImage.enhanced_height = image.height;
            state.currentImage.enhanced_size = enhancedBlob.size;

            Lumina.renderCurrentImage();
            switchView("editor");

          } catch (error) {
            console.error("History image opening failed:", error);

            toast(
              error.message || "Could not open this image.",
              "error"
            );

          } finally {
            setLoading(false);
          }
        });
      });

      // Download the enhanced version from backend storage.
      grid.querySelectorAll("[data-download-id]").forEach((button) => {
        button.addEventListener("click", async () => {
          const image = backendHistoryItems.find(
            (item) => item.image_id === button.dataset.downloadId
          );

          if (!image) return;

          try {
            const blob = await Lumina.backendApi.downloadImage(
              image.image_id,
              "download"
            );

            const baseName = (
              image.original_filename || "lumina_image"
            ).replace(/\.[^/.]+$/, "");

            const extension = (
              image.output_format || "webp"
            ).toLowerCase().replace("jpeg", "jpg");

            downloadHistoryBlob(
              blob,
              `${baseName}_enhanced.${extension}`
            );

          } catch (error) {
            toast(
              error.message || "Could not download this image.",
              "error"
            );
          }
        });
      });

      // Delete the selected image from backend history and storage.
      grid.querySelectorAll("[data-del-id]").forEach((button) => {
        button.addEventListener("click", async () => {
          const imageId = button.dataset.delId;

          if (!confirm("Delete this saved image permanently?")) {
            return;
          }

          try {
            await Lumina.backendApi.deleteImage(imageId);

            const thumbnailUrl = historyThumbnailUrls.get(imageId);

            if (thumbnailUrl) {
              URL.revokeObjectURL(thumbnailUrl);
              historyThumbnailUrls.delete(imageId);
            }

            backendHistoryItems = backendHistoryItems.filter(
              (item) => item.image_id !== imageId
            );

            toast("Image deleted successfully.", "success");

            await loadHistory();

          } catch (error) {
            toast(
              error.message || "Could not delete this image.",
              "error"
            );
          }
        });
      });

    } catch (error) {
      console.error("History loading failed:", error);

      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          Could not load saved images.
          Please check your connection and sign in again if needed.
        </div>
      `;

      toast(
        error.message || "Could not load image history.",
        "error"
      );
    }
  }

  /**
   * Register History search and refresh controls.
   */
  function initHistory() {
    $("history-refresh-btn").addEventListener("click", loadHistory);
    $("history-filter").addEventListener("change", loadHistory);
    $("history-search").addEventListener("input", loadHistory);
  }

  // ==========================================================
  // Profile Management
  // ==========================================================

  /**
   * Populate the profile form and statistics.
   */
  function loadProfile() {
    if (!state.user) return;

    $("prof-name").value = getUserName(state.user);
    $("prof-email").value = state.user.email || "";
    $("prof-bio").value = state.user.bio || "";
    $("prof-format").value = state.user.default_format || "png";
    $("prof-quality").value = state.user.default_quality || 92;

    const userBatches = getCurrentUserBatches();

    $("profile-stats").innerHTML = `
      <div class="kpi-mini">
        <strong>${backendHistoryItems.length}</strong>
        <span>Images loaded</span>
      </div>

      <div class="kpi-mini">
        <strong>—</strong>
        <span>Edit count unavailable</span>
      </div>

      <div class="kpi-mini">
        <strong>${userBatches.length}</strong>
        <span>Saved batches</span>
      </div>
    `;
  }

  /**
   * Save profile name through the authenticated backend.
   *
   * Bio and export preferences remain local session properties
   * because the current backend profile endpoint supports the name.
   */
  function initProfile() {
    $("profile-form").addEventListener("submit", async (event) => {
      event.preventDefault();

      if (!state.user) {
        return toast("Please sign in first.", "error");
      }

      const name = $("prof-name").value.trim();

      if (!name) {
        return toast("Please enter your name.", "error");
      }

      if (name.length > 100) {
        return toast("Name cannot exceed 100 characters.", "error");
      }

      try {
        setLoading(true, "Updating profile...");

        const result = await authRequest("/me", {
          method: "PATCH",
          body: JSON.stringify({ name }),
        });

        if (result.user) {
          state.user = {
            ...state.user,
            ...result.user,
          };
        }

        // Preserve profile preferences not currently stored by the API.
        state.user.bio = $("prof-bio").value.trim();
        state.user.default_format = $("prof-format").value;
        state.user.default_quality = Number($("prof-quality").value);

        renderAppChrome();

        toast("Profile updated successfully.", "success");

      } catch (error) {
        console.error("Profile update failed:", error);

        toast(
          error.message || "Could not update your profile.",
          "error"
        );

      } finally {
        setLoading(false);
      }
    });

    // --------------------------------------------------------
    // Password Change
    // --------------------------------------------------------

    $("password-form").addEventListener("submit", async (event) => {
      event.preventDefault();

      const currentPassword = $("pw-current").value;
      const newPassword = $("pw-new").value;

      if (!currentPassword || !newPassword) {
        return toast("Enter both password fields.", "error");
      }

      if (newPassword.length < 8) {
        return toast(
          "Your new password must contain at least 8 characters.",
          "error"
        );
      }

      try {
        setLoading(true, "Updating password...");

        await authRequest("/change-password", {
          method: "POST",
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
          }),
        });

        $("pw-current").value = "";
        $("pw-new").value = "";

        toast("Password updated successfully.", "success");

      } catch (error) {
        console.error("Password update failed:", error);

        toast(
          error.message || "Could not update your password.",
          "error"
        );

      } finally {
        setLoading(false);
      }
    });
  }

  // ==========================================================
  // Expose Loaders
  // ==========================================================

  Object.assign(Lumina, {
    loadBatches,
    loadHistory,
    loadProfile,
  });

  // ==========================================================
  // Application Bootstrap
  // ==========================================================

  /**
   * Initialize application modules after their scripts load.
   */
  function bootstrap() {
    qsa(".nav-link").forEach((button) => {
      button.addEventListener("click", () => {
        switchView(button.dataset.view);
      });
    });

    $("mobile-menu-btn").addEventListener("click", () => {
      $("main-nav").classList.toggle("open");
    });

    Lumina.initAuthUI();
    Lumina.initLogin();
    Lumina.initRegister();
    Lumina.initGoogleAuth();
    Lumina.initForgotPassword();

    Lumina.initEditor();

    initBatch();
    initHistory();
    initProfile();

    if (state.user) {
      renderAppChrome();

      // Both history sections retrieve their records from the backend.
      loadBatches();
      loadHistory();
      loadProfile();
    }
  }

  bootstrap();

})();
