"""
Image processing API routes.

This module connects authenticated users to the image-processing engine.

Responsibilities:
1. Accept and validate image uploads.
2. Verify the user's access token.
3. Process images using the existing enhancement service.
4. Save original, enhanced and thumbnail files.
5. Store image metadata in MongoDB.
6. Restrict image access to the image owner.

The actual image-processing algorithms remain in services/image_ops.py.
This keeps API handling, storage and processing responsibilities separate.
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

from app.api.dependencies import get_current_user
from app.core.config import (
    OUTPUT_DIR,
    THUMB_DIR,
    UPLOAD_DIR,
    settings,
)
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


# All image endpoints now follow the same API version as authentication.
router = APIRouter(
    prefix="/api/v1/images",
    tags=["Images"],
)

logger = logging.getLogger(__name__)

# Only application-generated image IDs are accepted in API URLs.
IMAGE_ID_PATTERN = re.compile(r"^img_[A-Za-z0-9_-]{1,40}$")

# Supported image formats and their safe output extensions.
FORMAT_EXTENSIONS = {
    "JPEG": "jpg",
    "JPG": "jpg",
    "PNG": "png",
    "WEBP": "webp",
}


def _allowed_formats() -> list[str]:
    """Return the configured image formats as a normalized list."""

    return [
        item.strip().lower()
        for item in settings.ALLOWED_IMAGE_FORMATS.split(",")
        if item.strip()
    ]


def _processing_settings() -> dict:
    """
    Pass configured processing limits to the image-processing engine.

    The processing service uses these settings to enforce output
    resolution limits and respect disabled application features.
    """

    return {
        "max_output_pixels": settings.MAX_OUTPUT_PIXELS,
        "max_upscale_factor": settings.MAX_UPSCALE_FACTOR,
        "ai_enhance_enabled": settings.AI_ENHANCE_ENABLED,
        "upscaling_enabled": settings.UPSCALING_ENABLED,
        "bg_removal_enabled": settings.BG_REMOVAL_ENABLED,
    }


def _validate_image_id(image_id: str) -> None:
    """Reject malformed image IDs before accessing the filesystem."""

    if not IMAGE_ID_PATTERN.fullmatch(image_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image ID.",
        )


async def _get_owned_image(
    image_id: str,
    current_user: dict,
) -> dict:
    """
    Retrieve an image only when it belongs to the authenticated user.

    Checking ownership in MongoDB prevents users from accessing another
    person's images simply by guessing or obtaining an image ID.
    """

    _validate_image_id(image_id)

    image_document = await get_database()["images"].find_one({
        "image_id": image_id,
        "owner_id": str(current_user["_id"]),
    })

    if not image_document:
        # Use the same response for missing and non-owned images.
        # This avoids revealing whether another user's image exists.
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image not found.",
        )

    return image_document


def _image_response(document: dict) -> dict:
    """Convert a MongoDB image document into a safe API response."""

    return {
        "image_id": document["image_id"],
        "original_filename": document["original_filename"],
        "original_format": document["original_format"],
        "output_format": document["output_format"],
        "width": document["width"],
        "height": document["height"],
        "has_alpha": document["has_alpha"],
        "processing_time_ms": document["processing_time_ms"],
        "file_size_bytes": document["file_size_bytes"],
        "created_at": document["created_at"],
        "download_url": f"/api/v1/images/{document['image_id']}/download",
        "original_url": f"/api/v1/images/{document['image_id']}/original",
        "thumbnail_url": f"/api/v1/images/{document['image_id']}/thumbnail",
    }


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

    The frontend sends:
    - file: The original image.
    - params_json: EnhancementParams fields encoded as JSON.
    - output_format: Requested output format.
    - quality: Output quality from 10 to 100.

    The backend processes the image, stores the files and creates
    a MongoDB metadata record associated with the current user.
    """

    # Read the uploaded bytes and enforce the configured file-size limit.
    raw_bytes = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded file is empty.",
        )

    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=(
                f"Image size must not exceed "
                f"{settings.MAX_UPLOAD_SIZE_MB} MB."
            ),
        )

    # Parse and validate the processing settings.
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

    # Normalize the requested output format.
    output_format = output_format.strip().lower()

    if output_format == "jpg":
        output_format = "jpeg"

    if output_format not in {"jpeg", "png", "webp"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Output format must be JPEG, PNG, or WEBP.",
        )

    # Enforce a valid output-quality range.
    if not 10 <= quality <= 100:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quality must be between 10 and 100.",
        )

    image_id = new_id("img_")

    # Keep track of saved files so that partial failures can be cleaned up.
    saved_paths: list[Path] = []

    try:
        # Pillow checks the actual file content. We do not rely only on
        # the browser-provided Content-Type header.
        source_image, detected_format = validate_and_open_image(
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

        # Run the existing processing engine before writing files.
        enhanced_image, duration_ms, has_alpha = process_image(
            source_image,
            params,
            _processing_settings(),
        )

        # JPEG cannot preserve transparency. Use PNG when necessary.
        if has_alpha and output_format == "jpeg":
            output_format = "png"

        encoded_image = encode_image(
            enhanced_image,
            output_format,
            quality=quality,
            strip_exif=True,
        )

        output_ext = FORMAT_EXTENSIONS[output_format.upper()]

        # Generate a smaller preview image for the frontend.
        thumbnail_bytes = make_thumbnail(enhanced_image)

        # Save the files only after successful processing.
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

        # Store metadata separately from the image bytes.
        # owner_id is the authenticated user's MongoDB identifier.
        image_document = {
            "image_id": image_id,
            "owner_id": str(current_user["_id"]),
            "original_filename": Path(
                file.filename or "uploaded_image"
            ).name,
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

        # Persist the image record in MongoDB.
        await get_database()["images"].insert_one(image_document)

        return {
            "message": "Image enhanced successfully.",
            **_image_response(image_document),
        }

    except HTTPException:
        # Preserve intentional API validation errors.
        for path in saved_paths:
            remove_file_if_exists(str(path))
        raise

    except Exception as error:
        # If processing or database insertion fails, remove partial files.
        for path in saved_paths:
            remove_file_if_exists(str(path))

        logger.exception(
            "Image processing failed for user %s",
            str(current_user["_id"]),
        )

        # Do not expose internal filesystem or database details.
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Image processing failed. Please try again.",
        ) from error

    finally:
        # Release the uploaded file handle after processing.
        await file.close()


@router.get("/")
async def get_image_history(
    page: int = 1,
    limit: int = 20,
    current_user: dict = Depends(get_current_user),
):
    """
    Retrieve the authenticated user's image-processing history.

    Pagination keeps responses manageable when a user has processed
    many images. MongoDB filtering ensures users only see their own
    image records.
    """

    # Reject invalid pagination values.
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

    # Only retrieve records belonging to the authenticated user.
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


@router.get("/{image_id}")
async def get_image_details(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Return metadata for an image owned by the authenticated user."""

    image_document = await _get_owned_image(
        image_id,
        current_user,
    )

    return {
        "message": "Image details retrieved successfully.",
        "image": _image_response(image_document),
    }


@router.get("/{image_id}/download")
async def download_enhanced_image(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Download the enhanced image after checking ownership."""

    image_document = await _get_owned_image(
        image_id,
        current_user,
    )

    image_path = Path(image_document["enhanced_path"])

    if not image_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Enhanced image file not found.",
        )

    return FileResponse(
        path=image_path,
        filename=image_path.name,
        media_type="application/octet-stream",
    )


@router.get("/{image_id}/thumbnail")
async def get_image_thumbnail(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Return the image thumbnail after checking ownership."""

    image_document = await _get_owned_image(
        image_id,
        current_user,
    )

    thumbnail_path = Path(image_document["thumbnail_path"])

    if not thumbnail_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image thumbnail not found.",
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


@router.get("/{image_id}/original")
async def download_original_image(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Download the original upload after checking ownership."""

    image_document = await _get_owned_image(
        image_id,
        current_user,
    )

    original_path = Path(image_document["original_path"])

    if not original_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original image file not found.",
        )

    return FileResponse(
        path=original_path,
        filename=original_path.name,
        media_type="application/octet-stream",
    )


@router.delete("/{image_id}")
async def delete_image(
    image_id: str,
    current_user: dict = Depends(get_current_user),
):
    """
    Delete an image owned by the authenticated user.

    The MongoDB record is checked and deleted using both image ID
    and owner ID. Associated files are then removed from storage.
    """

    image_document = await _get_owned_image(
        image_id,
        current_user,
    )

    collection = get_database()["images"]

    # Delete the database record using the same ownership conditions.
    result = await collection.delete_one({
        "image_id": image_id,
        "owner_id": str(current_user["_id"]),
    })

    if result.deleted_count != 1:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image not found.",
        )

    # Remove all stored versions of the deleted image.
    stored_paths = [
        image_document.get("original_path"),
        image_document.get("enhanced_path"),
        image_document.get("thumbnail_path"),
    ]

    for stored_path in stored_paths:
        if stored_path:
            remove_file_if_exists(stored_path)

    logger.info(
        "Image %s deleted by user %s",
        image_id,
        str(current_user["_id"]),
    )

    return {
        "message": "Image deleted successfully.",
        "image_id": image_id,
    }
