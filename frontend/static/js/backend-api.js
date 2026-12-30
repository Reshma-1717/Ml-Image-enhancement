
 /*
  * backend-api.js — Authenticated communication with Lumina's backend.
  *
  * Responsibilities:
  * 1. Send image uploads to the FastAPI image-processing service.
  * 2. Include the user's access token in protected requests.
  * 3. Retrieve saved image history and metadata.
  * 4. Download enhanced and original image files.
  * 5. Delete saved images.
  *
  * Browser-side Canvas processing remains available for live previews.
  * The backend is used when a user explicitly saves an enhanced image.
  */

(function () {
    "use strict";

    const Lumina = window.Lumina;

    if (!Lumina) {
        console.error(
            "Lumina must be initialized before backend-api.js."
        );
        return;
    }

    const API_BASE = "/api/v1/images";

    const ACCESS_TOKEN_KEY = "lumina_access_token";

    /**
     * Read the current access token from the authenticated session.
     */
    function getAccessToken() {
        return sessionStorage.getItem(ACCESS_TOKEN_KEY);
    }

    /**
     * Make an authenticated request to the image API.
     *
     * FormData requests are allowed to set their own Content-Type
     * headers so the browser can generate the multipart boundary.
     */
    async function request(endpoint, options = {}) {
        const token = getAccessToken();

        if (!token) {
            throw new Error(
                "Your session has expired. Please sign in again."
            );
        }

        const headers = new Headers(options.headers || {});

        headers.set("Authorization", `Bearer ${token}`);

        const response = await fetch(
            `${API_BASE}${endpoint}`,
            {
                ...options,
                headers,
            }
        );

        if (response.status === 401) {
            throw new Error(
                "Authentication expired. Please sign in again."
            );
        }

        if (!response.ok) {
            let message = "The image request failed.";

            try {
                const data = await response.json();
                message = data.detail || data.message || message;
            } catch {
                // Keep the default error when the response is not JSON.
            }

            throw new Error(message);
        }

        return response;
    }

    /**
     * Convert a Canvas into a PNG Blob.
     *
     * PNG is used for the upload because it preserves the source
     * pixels and supports transparency.
     */
    function canvasToBlob(canvas) {
        return new Promise((resolve, reject) => {
            canvas.toBlob(
                (blob) => {
                    if (!blob) {
                        reject(
                            new Error(
                                "Could not prepare the image for upload."
                            )
                        );
                        return;
                    }

                    resolve(blob);
                },
                "image/png"
            );
        });
    }

    /**
     * Upload the original image and process it on the backend.
     *
     * The original source canvas is used rather than the already
     * enhanced preview canvas. This prevents repeatedly applying
     * enhancement operations to previously processed pixels.
     */
    async function enhanceImage({
        sourceCanvas,
        filename = "lumina_image.png",
        params = {},
        outputFormat = "webp",
        quality = 92,
    }) {
        if (!(sourceCanvas instanceof HTMLCanvasElement)) {
            throw new Error("A valid source image is required.");
        }

        const imageBlob = await canvasToBlob(sourceCanvas);

        const formData = new FormData();

        formData.append(
            "file",
            imageBlob,
            filename
        );

        formData.append(
            "params_json",
            JSON.stringify(params)
        );

        formData.append(
            "output_format",
            outputFormat
        );

        formData.append(
            "quality",
            String(quality)
        );

        const response = await request("/enhance", {
            method: "POST",
            body: formData,
        });

        return response.json();
    }

    /**
     * Retrieve paginated image history from the backend.
     */
    async function getHistory(page = 1, limit = 20) {
        const query = new URLSearchParams({
            page: String(page),
            limit: String(limit),
        });

        const response = await request(`/?${query.toString()}`);

        return response.json();
    }

    /**
     * Retrieve metadata for one saved image.
     */
    async function getImage(imageId) {
        const response = await request(
            `/${encodeURIComponent(imageId)}`
        );

        return response.json();
    }

    /**
     * Retrieve an authenticated image file as a Blob.
     *
     * Protected image URLs cannot safely be assigned directly to
     * ordinary image or download elements because they need a token.
     */
    async function downloadImage(imageId, type = "download") {
        const allowedTypes = new Set([
            "download",
            "original",
            "thumbnail",
        ]);

        if (!allowedTypes.has(type)) {
            throw new Error("Unsupported image download type.");
        }

        const response = await request(
            `/${encodeURIComponent(imageId)}/${type}`
        );

        return response.blob();
    }

    /**
     * Delete an image from backend history and storage.
     */
    async function deleteImage(imageId) {
        const response = await request(
            `/${encodeURIComponent(imageId)}`,
            {
                method: "DELETE",
            }
        );

        return response.json();
    }

    // Expose one organized API interface to the other frontend modules.
    Lumina.backendApi = {
        enhanceImage,
        getHistory,
        getImage,
        downloadImage,
        deleteImage,
    };

})();
