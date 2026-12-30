/*
 * backend-save.js — Backend-powered image export.
 *
 * The editor continues using Canvas for instant previews.
 * When the user exports, this module sends the original image and
 * selected enhancement parameters to FastAPI. The backend processes
 * and stores the enhanced result, then the browser downloads that file.
 */
(function () {
    "use strict";

    const Lumina = window.Lumina;

    if (!Lumina) {
        console.error("Lumina must load before backend-save.js.");
        return;
    }

    let exportInProgress = false;

    /**
     * Read the selected export format and normalize JPG to JPEG.
     */
    function getExportFormat() {
        const selector = document.getElementById("export-format");
        const selected = selector ? selector.value.toLowerCase() : "webp";

        return selected === "jpg" ? "jpeg" : selected;
    }

    /**
     * Read export quality when the quality control is available.
     * The backend expects a value between 10 and 100.
     */
    function getExportQuality() {
        const qualityControl =
            document.getElementById("export-quality") ||
            document.getElementById("export-quality-slider");

        const value = qualityControl
            ? Number(qualityControl.value)
            : 92;

        return Number.isFinite(value)
            ? Math.min(100, Math.max(10, Math.round(value)))
            : 92;
    }

    /**
     * Trigger a browser download from a backend-generated Blob.
     */
    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();

        // Release the temporary browser URL after the download starts.
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    /**
     * Export the current image through the authenticated backend.
     */
    async function downloadThroughBackend() {
        if (exportInProgress) return;

        const { state, backendApi, toast, setLoading } = Lumina;

        if (!state.currentImage || !state.sourceCanvas) {
            toast("Upload an image before exporting.", "error");
            return;
        }

        if (!backendApi || typeof backendApi.enhanceImage !== "function") {
            toast("Backend image service is not available.", "error");
            return;
        }

        exportInProgress = true;
        setLoading(true, "Processing and saving image...");

        try {
            // Send the original canvas and current editor settings.
            const result = await backendApi.enhanceImage({
                sourceCanvas: state.sourceCanvas,
                filename: state.currentImage.filename || "lumina_image.png",
                params: state.params,
                outputFormat: getExportFormat(),
                quality: getExportQuality(),
            });

            // The API response should identify the newly saved image.
            const imageId = result.image_id || result.id;

            if (!imageId) {
                throw new Error(
                    "The backend saved response did not include an image ID."
                );
            }

            // Retrieve the actual enhanced file from backend storage.
            const blob = await backendApi.downloadImage(imageId, "download");

            const extension = getExportFormat() === "jpeg"
                ? "jpg"
                : getExportFormat();

            const baseName = (
                state.currentImage.filename || "lumina_image"
            ).replace(/\.[^/.]+$/, "");

            downloadBlob(blob, `${baseName}_enhanced.${extension}`);

            // Keep the backend image identifier for later history integration.
            state.currentImage.backend_image_id = imageId;

            toast("Enhanced image saved and downloaded.", "success");
        } catch (error) {
            console.error("Backend export failed:", error);
            toast(error.message || "Could not export the image.", "error");
        } finally {
            exportInProgress = false;
            setLoading(false);
        }
    }

    // Replace the existing export handler with the backend-powered version.
    Lumina.downloadCurrent = downloadThroughBackend;
})();