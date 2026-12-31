
/*
 * backend-save.js — Backend-powered image export.
 *
 * Responsibilities:
 * 1. Send the original image and editing parameters to FastAPI.
 * 2. Let the backend perform authoritative image processing.
 * 3. Save the result in backend storage and MongoDB history.
 * 4. Download the enhanced image for the user.
 *
 * The browser continues using Canvas for instant editing previews.
 * Backend processing happens only when the user explicitly exports.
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
     * Get the original filename from the current editor state.
     *
     * The upload module uses original_filename. The filename
     * fallback supports any older image objects still in memory.
     */
    function getOriginalFilename() {
        const image = Lumina.state.currentImage;

        return (
            image.original_filename ||
            image.filename ||
            "lumina_image.png"
        );
    }

    /**
     * Read the selected output format.
     * Normalize JPG to JPEG for the backend API.
     */
    function getExportFormat() {
        const selector = document.getElementById("export-format");

        const selected = selector
            ? selector.value.toLowerCase()
            : "webp";

        return selected === "jpg" ? "jpeg" : selected;
    }

    /**
     * Read and validate the selected export quality.
     * The backend accepts values between 10 and 100.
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
     * Trigger a browser download using a backend-generated Blob.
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

        const {
            state,
            backendApi,
            toast,
            setLoading
        } = Lumina;

        if (!state.currentImage || !state.sourceCanvas) {
            toast("Upload an image before exporting.", "error");
            return;
        }

        if (
            !backendApi ||
            typeof backendApi.enhanceImage !== "function"
        ) {
            toast("Backend image service is not available.", "error");
            return;
        }

        exportInProgress = true;
        setLoading(true, "Processing and saving image...");

        try {
            // Use the correct filename property from image-upload.js.
            const originalFilename = getOriginalFilename();

            // Send the original source canvas and selected settings.
            const result = await backendApi.enhanceImage({
                sourceCanvas: state.sourceCanvas,
                filename: originalFilename,
                params: state.params,
                outputFormat: getExportFormat(),
                quality: getExportQuality()
            });

            // Confirm that the backend returned a persistent image ID.
            const imageId = result.image_id || result.id;

            if (!imageId) {
                throw new Error(
                    "The backend response did not include an image ID."
                );
            }

            // Retrieve the processed image using authenticated access.
            const blob = await backendApi.downloadImage(
                imageId,
                "download"
            );

            const extension = getExportFormat() === "jpeg"
                ? "jpg"
                : getExportFormat();

            // Remove the original extension before adding the suffix.
            const baseName = originalFilename
                .replace(/\.[^/.]+$/, "");

            downloadBlob(
                blob,
                `${baseName}_enhanced.${extension}`
            );

            // Retain the backend record ID for future editor operations.
            state.currentImage.backend_image_id = imageId;

            toast(
                "Enhanced image saved and downloaded.",
                "success"
            );

        } catch (error) {
            console.error("Backend export failed:", error);

            toast(
                error.message || "Could not export the image.",
                "error"
            );

        } finally {
            exportInProgress = false;
            setLoading(false);
        }
    }

    // Replace the browser-only export handler with backend processing.
    Lumina.downloadCurrent = downloadThroughBackend;

})();
