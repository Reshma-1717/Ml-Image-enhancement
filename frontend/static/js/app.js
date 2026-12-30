
/*
 * app.js — Batch, History, Profile & App Bootstrap
 *
 * Responsibilities:
 * 1. Manage browser-based batch image processing.
 * 2. Retrieve and manage persistent image history through FastAPI.
 * 3. Update user profiles and passwords through authenticated APIs.
 * 4. Initialize application modules and navigation.
 *
 * Architecture:
 * - Browser Canvas handles live image editing and batch previews.
 * - FastAPI and MongoDB handle persistent single-image history.
 * - Authentication and account changes use backend endpoints.
 * - Batch metadata is stored locally and associated with its owner.
 * - No admin dashboard or admin user-management functionality.
 */

(function () {
  "use strict";

  const Lumina = window.Lumina;

  const {
    $, qsa, state, store, saveStore, addLog, toast, setLoading,
    formatBytes, escapeHtml, uid, defaultParams,
    loadImageEl, renderCanvasPipeline, renderAppChrome, switchView,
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

  /**
   * Return only batch records owned by the current user.
   * Records without an owner are deliberately excluded.
   */
  function getCurrentUserBatches() {
    const userId = getCurrentUserId();

    if (!userId) {
      return [];
    }

    return store.batches.filter(
      (batch) => String(batch.user_id || "") === userId
    );
  }

  // ==========================================================
  // Batch Processing
  // ==========================================================

  /**
   * Display only batch jobs belonging to the signed-in user.
   *
   * Batch processing currently runs in the browser.
   * Its metadata is stored locally, not through a backend API.
   */
  function loadBatches() {
    const userBatches = getCurrentUserBatches();

    $("batch-list").innerHTML = userBatches.length
      ? userBatches.map((batch) => `
          <div class="batch-item">
            <div>
              <strong>${escapeHtml(batch.name || "Batch Enhancement")}</strong>
              <small>
                ${Number(batch.completed_count) || 0}/${Number(batch.total_count) || 0} done
                · ${Number(batch.total_ms) || 0} ms
                · ${new Date(batch.created_at).toLocaleString()}
              </small>
            </div>
            <span class="status-pill status-ok">done</span>
          </div>
        `).join("")
      : `<div class="empty-state">No batch jobs yet.</div>`;
  }

  /**
   * Register batch controls and process selected images.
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

      // Every new batch must belong to an authenticated user.
      const userId = getCurrentUserId();

      if (!userId) {
        return toast("Please sign in before processing a batch.", "error");
      }

      const files = Array.from($("batch-files-input").files || []);

      if (!files.length) {
        return toast("Select at least one image.", "error");
      }

      if (files.length > store.settings.max_batch_size) {
        return toast(
          `Max batch size is ${store.settings.max_batch_size}.`,
          "error"
        );
      }

      const format = $("batch-format").value;
      const quality = Number($("batch-quality").value) / 100;

      const mime = ["jpg", "jpeg"].includes(format)
        ? "image/jpeg"
        : format === "webp"
          ? "image/webp"
          : "image/png";

      const recipe = {
        ...defaultParams(),
        ai_enhance: $("batch-ai").checked,
        remove_bg: $("batch-bg").checked,
        upscale_factor: Number($("batch-upscale").value),
        filter_name: $("batch-filter").value,
        denoise: Number($("batch-denoise").value),
        sharpen: Number($("batch-sharpen").value),
      };

      setLoading(true, `Processing ${files.length} image(s)...`);

      const startTime = performance.now();
      let completed = 0;
      let failed = 0;

      try {
        for (const file of files) {
          let objectUrl = null;

          try {
            const dataUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();

              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(
                new Error(`Could not read ${file.name}.`)
              );

              reader.readAsDataURL(file);
            });

            const image = await loadImageEl(dataUrl);

            const sourceCanvas = document.createElement("canvas");
            sourceCanvas.width = image.naturalWidth;
            sourceCanvas.height = image.naturalHeight;

            const context = sourceCanvas.getContext("2d");

            if (!context) {
              throw new Error("Canvas processing is unavailable.");
            }

            context.drawImage(image, 0, 0);

            const { canvas } = renderCanvasPipeline(
              sourceCanvas,
              recipe
            );

            const blob = await new Promise((resolve, reject) => {
              canvas.toBlob(
                (result) => {
                  if (!result) {
                    reject(new Error("Could not export processed image."));
                    return;
                  }

                  resolve(result);
                },
                mime,
                quality
              );
            });

            objectUrl = URL.createObjectURL(blob);

            const link = document.createElement("a");
            link.href = objectUrl;
            link.download =
              `${file.name.replace(/\.[^.]+$/, "")}_enhanced.${format}`;

            document.body.appendChild(link);
            link.click();
            link.remove();

            completed++;

          } catch (error) {
            failed++;

            console.error(
              `Batch processing failed for ${file.name}:`,
              error
            );

          } finally {
            // Allow the browser to begin downloading before cleanup.
            if (objectUrl) {
              window.setTimeout(() => {
                URL.revokeObjectURL(objectUrl);
              }, 1500);
            }
          }
        }
      } finally {
        setLoading(false);
      }

      const totalMs = Math.round(performance.now() - startTime);

      // Save the current user's ID with the batch metadata.
      const batch = {
        id: uid("bat"),
        user_id: userId,
        name: $("batch-name").value.trim() || "Batch Enhancement",
        completed_count: completed,
        failed_count: failed,
        total_count: files.length,
        total_ms: totalMs,
        created_at: new Date().toISOString(),
      };

      store.batches.unshift(batch);
      saveStore();

      addLog("batch_process", failed ? "partial" : "success", totalMs, {
        completed,
        failed,
        total: files.length,
      });

      $("batch-latest-result").classList.remove("hidden");

      $("batch-latest-result").innerHTML = `
        <strong>${escapeHtml(batch.name)}</strong>
        — ${completed}/${files.length} downloaded in ${totalMs} ms
        ${failed ? `(${failed} failed)` : ""}
      `;

      $("batch-files-input").value = "";
      $("batch-files-summary").textContent = "No files selected yet";

      toast(
        `Batch finished: ${completed} successful, ${failed} failed.`,
        failed ? "info" : "success"
      );

      loadBatches();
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
   * Release thumbnail object URLs before refreshing history.
   */
  function clearHistoryThumbnailUrls() {
    for (const url of historyThumbnailUrls.values()) {
      URL.revokeObjectURL(url);
    }

    historyThumbnailUrls.clear();
  }

  /**
   * Retrieve a thumbnail using the authenticated backend API.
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
   * Trigger a download using an authenticated backend response.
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
   * Retrieve and display the user's saved images.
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

          const filename = image.original_filename || "Untitled image";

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

      // Restore both the original and enhanced versions of a saved image.
      grid.querySelectorAll("[data-open-id]").forEach((button) => {
        button.addEventListener("click", async () => {
          const image = backendHistoryItems.find(
            (item) => item.image_id === button.dataset.openId
          );

          if (!image) return;

          try {
            setLoading(true, "Opening saved image...");

            // Retrieve both versions from authenticated backend storage.
            const [originalBlob, enhancedBlob] = await Promise.all([
              Lumina.backendApi.downloadImage(image.image_id, "original"),
              Lumina.backendApi.downloadImage(image.image_id, "download"),
            ]);

            // Convert downloaded files into data URLs for the editor.
            const blobToDataUrl = (blob) =>
              new Promise((resolve, reject) => {
                const reader = new FileReader();

                reader.onload = () => resolve(reader.result);
                reader.onerror = () =>
                  reject(new Error("Could not load saved image data."));

                reader.readAsDataURL(blob);
              });

            const [originalDataUrl, enhancedDataUrl] = await Promise.all([
              blobToDataUrl(originalBlob),
              blobToDataUrl(enhancedBlob),
            ]);

            // Load the original image as the editor's source.
            await Lumina.openImageFromDataUrl(
              image.original_filename || "saved_image",
              originalDataUrl,
              "single"
            );

            // Restore the saved enhanced file for the After preview.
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

      // Download the enhanced image from backend storage.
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

      // Delete the image from the backend.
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
   * Populate the profile form with available account information.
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
        <span>Local batches</span>
      </div>
    `;
  }

  /**
   * Save profile name through the authenticated backend.
   *
   * The current backend PATCH /me route supports the name field.
   * Bio and export preferences are currently local-only.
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

        // Keep unsupported profile preferences in the browser session.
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
      loadBatches();
    }
  }

  bootstrap();

})();
