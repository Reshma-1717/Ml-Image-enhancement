
"""
images.py — Authenticated image-processing API routes.

Responsibilities:
1. Accept and validate image uploads.
2. Enforce upload-size and output-format restrictions.
3. Verify the authenticated user's ownership.
4. Run image processing without blocking FastAPI's event loop.
5. Save original, enhanced and thumbnail files.
6. Store image metadata in MongoDB.
7. Provide paginated history, downloads and deletion.

The actual image-processing algorithms remain in services/image_ops.py.
Filesystem operations remain in services/storage.py.
"""

from datetime import datetime, timezone
import json
import logging
import re
from pathlib import Path

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_database
from app.services.image_ops import (
    EnhancementParams,
    encode_image,
    make_thumbnail,
    process_image,
    validate_and_open_image,
)
from app.services.storage import (
    new_id,
    remove_file_if_exists,
    save_enhanced,
    save_original,
    save_thumbnail,
)


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/v1/images",
    tags=["Images"],
)


# -------------------------------------------------------------
# Supported image formats
# -------------------------------------------------------------

IMAGE_ID_PATTERN = re.compile(r"^img_[A-Za-z0-9_-]{1,40}$")

FORMAT_EXTENSIONS = {
    "JPEG": "jpg",
    "JPG": "jpg",
    "PNG": "png",
    "WEBP": "webp",
}

FORMAT_MEDIA_TYPES = {
    "jpeg": "image/jpeg",
    "jpg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
}


# -------------------------------------------------------------
# Configuration and validation helpers
# -------------------------------------------------------------

def _allowed_formats() -> list[str]:
    """Return configured input formats in normalized form."""

    return [
        item.strip().lower()
        for item in settings.ALLOWED_IMAGE_FORMATS.split(",")
        if item.strip()
    ]


def _processing_settings() -> dict:
    """Pass configured processing limits to the image engine."""

    return {
        "max_output_pixels": settings.MAX_OUTPUT_PIXELS,
        "max_upscale_factor": settings.MAX_UPSCALE_FACTOR,
        "ai_enhance_enabled": settings.AI_ENHANCE_ENABLED,
        "upscaling_enabled": settings.UPSCALING_ENABLED,
        "bg_removal_enabled": settings.BG_REMOVAL_ENABLED,
    }


def _validate_image_id(image_id: str) -> None:
    """Reject malformed IDs before querying the database."""

    if not IMAGE_ID_PATTERN.fullmatch(image_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image ID.",
        )


async def _read_upload_with_limit(
    file: UploadFile,
    max_bytes: int,
) -> bytes:
    """
    Read an uploaded file in chunks while enforcing its size limit.

    Reading max_bytes + 1 allows us to detect oversized uploads
    without loading an arbitrarily large file into memory.
    """

    chunks: list[bytes] = []
    total_size = 0
    chunk_size = 1024 * 1024  # Read at most 1 MB per iteration.

    while True:
        remaining = max_bytes + 1 - total_size

        if remaining <= 0:
            break

        chunk = await file.read(min(chunk_size, remaining))

        if not chunk:
            break

        chunks.append(chunk)
        total_size += len(chunk)

        if total_size > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=(
                    f"Image size must not exceed "
                    f"{settings.MAX_UPLOAD_SIZE_MB} MB."
                ),
            )

    if total_size == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded file is empty.",
        )

    return b"".join(chunks)


async def _get_owned_image(
    image_id: str,
    current_user: dict,
) -> dict:
    """
    Retrieve an image belonging to the authenticated user only.

    Missing images and images owned by another account return
    the same response to prevent ownership information leakage.
    """

    _validate_image_id(image_id)

    document = await get_database()["images"].find_one({
        "image_id": image_id,
        "owner_id": str(current_user["_id"]),
    })

    if not document:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image not found.",
        )

    return document


def _image_response(document: dict) -> dict:
    """
    Convert an image document into a frontend-safe response.

    Internal filesystem paths and ownership identifiers are
    deliberately excluded from the response.
    """

    image_id = document["image_id"]

    return {
        "image_id": image_id,
        "original_filename": document.get(
            "original_filename",
            "uploaded_image",
        ),
        "original_format": document.get("original_format", ""),
        "output_format": document.get("output_format", ""),
        "width": document.get("width", 0),
        "height": document.get("height", 0),
        "has_alpha": document.get("has_alpha", False),
        "processing_time_ms": document.get(
            "processing_time_ms",
            0,
        ),
        "file_size_bytes": document.get("file_size_bytes", 0),
        "created_at": document.get("created_at"),
        "download_url": (
            f"/api/v1/images/{image_id}/download"
        ),
        "original_url": (
            f"/api/v1/images/{image_id}/original"
        ),
        "thumbnail_url": (
            f"/api/v1/images/{image_id}/thumbnail"
        ),
    }


def _safe_stored_path(
    stored_path: str | None,
    label: str,
) -> Path:
    """
    Resolve a database-stored file path and verify that it exists.

    Paths are created by the storage service, not supplied by clients.
    Missing files are reported without exposing server filesystem paths.
    """

    if not stored_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{label} file not found.",
        )

    path = Path(stored_path).expanduser()

    if not path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{label} file not found.",
        )

    return path


# -------------------------------------------------------------
# Image enhancement endpoint
# -------------------------------------------------------------

@router.post(
    "/enhance",
    status_code=status.HTTP_201_CREATED,
)
async def enhance_image(
    file: UploadFile = File(...),
    params_json: str = Form(default="{}"),
    output_format: str = Form(default="webp"),
    quality: int = Form(default=92),
    current_user: dict = Depends(get_current_user),
):
    """
    Upload and enhance an image for the authenticated user.

    The request contains:
    - file: Original image upload.
    - params_json: Enhancement parameters encoded as JSON.
    - output_format: JPEG, PNG or WEBP.
    - quality: Output quality between 10 and 100.

    The operation creates original, enhanced and thumbnail files,
    then stores their metadata in the user's MongoDB image history.
    """

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    # Track every created file so partial failures can be cleaned up.
    saved_paths: list[Path] = []

    try:
        # -----------------------------------------------------
        # 1. Read and validate the uploaded file
        # -----------------------------------------------------

        raw_bytes = await _read_upload_with_limit(
            file,
            max_bytes,
        )

        # -----------------------------------------------------
        # 2. Parse processing parameters
        # -----------------------------------------------------

        try:
            raw_params = json.loads(params_json)

            if not isinstance(raw_params, dict):
                raise ValueError(
                    "Enhancement settings must be a JSON object."
                )

            params = EnhancementParams.from_dict(raw_params)

        except (json.JSONDecodeError, TypeError, ValueError) as error:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid enhancement settings: {error}",
            ) from error

        # -----------------------------------------------------
        # 3. Validate output format and quality
        # -----------------------------------------------------

        output_format = output_format.strip().lower()

        if output_format == "jpg":
            output_format = "jpeg"

        if output_format not in {"jpeg", "png", "webp"}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Output format must be JPEG, PNG, or WEBP.",
            )

        if not 10 <= quality <= 100:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Quality must be between 10 and 100.",
            )

        # -----------------------------------------------------
        # 4. Validate the actual image content
        # -----------------------------------------------------

        # Pillow operations are synchronous, so move validation
        # into a worker thread instead of blocking the event loop.
        source_image, detected_format = await run_in_threadpool(
            validate_and_open_image,
            raw_bytes,
            _allowed_formats(),
        )

        original_ext = FORMAT_EXTENSIONS.get(
            detected_format.upper()
        )

        if not original_ext:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="This image format is not supported.",
            )

        # -----------------------------------------------------
        # 5. Process the image
        # -----------------------------------------------------

        enhanced_image, duration_ms, has_alpha = (
            await run_in_threadpool(
                process_image,
                source_image,
                params,
                _processing_settings(),
            )
        )

        # JPEG cannot represent transparent pixels.
        if has_alpha and output_format == "jpeg":
            output_format = "png"

        # -----------------------------------------------------
        # 6. Encode the output and generate its thumbnail
        # -----------------------------------------------------

        encoded_image = await run_in_threadpool(
            encode_image,
            enhanced_image,
            output_format,
            quality=quality,
            strip_exif=True,
        )

        thumbnail_bytes = await run_in_threadpool(
            make_thumbnail,
            enhanced_image,
        )

        output_ext = FORMAT_EXTENSIONS[output_format.upper()]

        # -----------------------------------------------------
        # 7. Save generated files
        # -----------------------------------------------------

        image_id = new_id("img_")

        original_path = save_original(
            image_id,
            raw_bytes,
            original_ext,
        )
        saved_paths.append(original_path)

        enhanced_path = save_enhanced(
            image_id,
            encoded_image,
            output_ext,
        )
        saved_paths.append(enhanced_path)

        thumbnail_path = save_thumbnail(
            image_id,
            thumbnail_bytes,
            is_alpha=has_alpha,
        )
        saved_paths.append(thumbnail_path)

        # -----------------------------------------------------
        # 8. Prepare MongoDB metadata
        # -----------------------------------------------------

        # Remove directory components from the supplied filename.
        original_filename = (
            (file.filename or "uploaded_image")
            .replace("\\", "/")
            .split("/")[-1]
        )

        image_document = {
            "image_id": image_id,
            "owner_id": str(current_user["_id"]),
            "original_filename": original_filename,
            "original_format": detected_format.lower(),
            "output_format": output_format,
            "width": enhanced_image.width,
            "height": enhanced_image.height,
            "has_alpha": has_alpha,
            "processing_time_ms": duration_ms,
            "file_size_bytes": len(encoded_image),
            "original_path": str(original_path),
            "enhanced_path": str(enhanced_path),
            "thumbnail_path": str(thumbnail_path),
            "processing_parameters": raw_params,
            "created_at": datetime.now(timezone.utc),
        }

        # -----------------------------------------------------
        # 9. Persist the image record
        # -----------------------------------------------------

        await get_database()["images"].insert_one(
            image_document
        )

        logger.info(
            "Image %s processed successfully for user %s",
            image_id,
            str(current_user["_id"]),
        )

        return {
            "message": "Image enhanced successfully.",
            **_image_response(image_document),
        }

    except HTTPException:
        # Preserve intentional API errors and clean partial files.
        for path in saved_paths:
            remove_file_if_exists(str(path))
        raise

    except Exception as error:
        # A database failure must not leave partially saved files.
        for path in saved_paths:
            remove_file_if_exists(str(path))

        logger.exception(
            "Image processing failed for user %s",
            str(current_user["_id"]),
        )

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Image processing failed. Please try again.",
        ) from error

    finally:
        await file.close()


# -------------------------------------------------------------
# Image history endpoint
# -------------------------------------------------------------

@router.get("/")
async def get_image_history(
    page: int = 1,
    limit: int = 20,
    current_user: dict = Depends(get_current_user),
):
    """
    Retrieve the authenticated user's paginated image history.
    """

    if page < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Page must be greater than zero.",
        )

    if not 1 <= limit <= 100:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Limit must be between 1 and 100.",
        )

    collection = get_database()["images"]

    query = {
        "owner_id": str(current_user["_id"]),
    }

    total = await collection.count_documents(query)

    cursor = (
        collection.find(query)
        .sort("created_at", -1)
        .skip((page - 1) * limit)
        .limit(limit)
    )

    documents = await cursor.to_list(length=limit)

    return {
        "message": "Image history retrieved successfully.",
        "page": page,
        "limit": limit,
        "total": total,
        "total_pages": (total + limit - 1) // limit,
        "images": [
            _image_response(document)
            for document in documents
        ],
    }


# -------------------------------------------------------------
# Individual image details
# -------------------------------------------------------------

@router.get("/{image_id}")
async def get_image_details(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Retrieve metadata for an image owned by the current user."""

    document = await _get_owned_image(
        image_id,
        current_user,
    )

    return {
        "message": "Image details retrieved successfully.",
        "image": _image_response(document),
    }


# -------------------------------------------------------------
# Enhanced image download
# -------------------------------------------------------------

@router.get("/{image_id}/download")
async def download_enhanced_image(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Download the enhanced output after verifying ownership."""

    document = await _get_owned_image(
        image_id,
        current_user,
    )

    image_path = _safe_stored_path(
        document.get("enhanced_path"),
        "Enhanced image",
    )

    media_type = FORMAT_MEDIA_TYPES.get(
        document.get("output_format", "").lower(),
        "application/octet-stream",
    )

    return FileResponse(
        path=image_path,
        filename=image_path.name,
        media_type=media_type,
    )


# -------------------------------------------------------------
# Thumbnail retrieval
# -------------------------------------------------------------

@router.get("/{image_id}/thumbnail")
async def get_image_thumbnail(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Retrieve an image thumbnail after verifying ownership."""

    document = await _get_owned_image(
        image_id,
        current_user,
    )

    thumbnail_path = _safe_stored_path(
        document.get("thumbnail_path"),
        "Thumbnail",
    )

    media_type = (
        "image/png"
        if thumbnail_path.suffix.lower() == ".png"
        else "image/webp"
    )

    return FileResponse(
        path=thumbnail_path,
        media_type=media_type,
    )


# -------------------------------------------------------------
# Original image download
# -------------------------------------------------------------

@router.get("/{image_id}/original")
async def download_original_image(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Download the original uploaded image after ownership checks."""

    document = await _get_owned_image(
        image_id,
        current_user,
    )

    original_path = _safe_stored_path(
        document.get("original_path"),
        "Original image",
    )

    media_type = FORMAT_MEDIA_TYPES.get(
        document.get("original_format", "").lower(),
        "application/octet-stream",
    )

    return FileResponse(
        path=original_path,
        filename=original_path.name,
        media_type=media_type,
    )


# -------------------------------------------------------------
# Image deletion
# -------------------------------------------------------------

@router.delete("/{image_id}")
async def delete_image(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """
    Delete an image belonging to the authenticated user.

    The database record is removed first. Associated file cleanup
    follows, with failures logged for later maintenance.
    """

    document = await _get_owned_image(
        image_id,
        current_user,
    )

    collection = get_database()["images"]

    result = await collection.delete_one({
        "image_id": image_id,
        "owner_id": str(current_user["_id"]),
    })

    if result.deleted_count != 1:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image not found.",
        )

    stored_paths = (
        document.get("original_path"),
        document.get("enhanced_path"),
        document.get("thumbnail_path"),
    )

    for stored_path in stored_paths:
        if stored_path:
            try:
                remove_file_if_exists(stored_path)
            except Exception:
                # The database deletion has already succeeded.
                # Log cleanup failures instead of reporting a false
                # deletion failure to the client.
                logger.exception(
                    "File cleanup failed for image %s",
                    image_id,
                )

    logger.info(
        "Image %s deleted by user %s",
        image_id,
        str(current_user["_id"]),
    )

    return {
        "message": "Image deleted successfully.",
        "image_id": image_id,
    }
