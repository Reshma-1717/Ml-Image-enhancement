
"""
batches.py — Persistent batch-history API.

Responsibilities:
1. Save completed batch summaries in MongoDB.
2. Retrieve batch history for the authenticated user.
3. Prevent users from accessing another user's batch records.
4. Validate batch statistics before saving them.

Individual image files are stored through the image API.
This module stores only the summary of each batch.
"""

import logging
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.core.database import get_database
from app.services.storage import new_id


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/v1/batches",
    tags=["Batch History"],
)


class BatchCreateRequest(BaseModel):
    """Validated information submitted after batch processing."""

    name: str = Field(default="Batch Enhancement", min_length=1, max_length=100)
    completed_count: int = Field(ge=0, le=1000)
    failed_count: int = Field(ge=0, le=1000)
    total_count: int = Field(ge=1, le=1000)
    total_ms: int = Field(ge=0, le=86_400_000)


def serialize_batch(document: dict) -> dict:
    """Convert a MongoDB batch document into a frontend-safe response."""

    created_at = document.get("created_at")

    return {
        "batch_id": document["batch_id"],
        "name": document.get("name", "Batch Enhancement"),
        "completed_count": document.get("completed_count", 0),
        "failed_count": document.get("failed_count", 0),
        "total_count": document.get("total_count", 0),
        "total_ms": document.get("total_ms", 0),
        "created_at": (
            created_at.isoformat()
            if isinstance(created_at, datetime)
            else created_at
        ),
    }


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_batch(
    batch: BatchCreateRequest,
    current_user: dict = Depends(get_current_user),
):
    """
    Save a completed batch summary for the authenticated user.

    The server calculates ownership and creates the batch ID.
    Clients cannot assign a batch to another user.
    """

    if batch.completed_count + batch.failed_count != batch.total_count:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Completed and failed counts must equal the total count.",
        )

    document = {
        "batch_id": new_id("bat_"),
        "owner_id": str(current_user["_id"]),
        "name": batch.name.strip() or "Batch Enhancement",
        "completed_count": batch.completed_count,
        "failed_count": batch.failed_count,
        "total_count": batch.total_count,
        "total_ms": batch.total_ms,
        "created_at": datetime.now(timezone.utc),
    }

    try:
        await get_database()["batches"].insert_one(document)
    except Exception as error:
        logger.exception(
            "Could not save batch history for user %s",
            str(current_user["_id"]),
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save batch history.",
        ) from error

    return {
        "message": "Batch history saved successfully.",
        "batch": serialize_batch(document),
    }


@router.get("/")
async def get_batch_history(
    page: int = 1,
    limit: int = 20,
    current_user: dict = Depends(get_current_user),
):
    """Retrieve paginated batch history belonging to the current user."""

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

    collection = get_database()["batches"]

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
        "message": "Batch history retrieved successfully.",
        "page": page,
        "limit": limit,
        "total": total,
        "total_pages": (total + limit - 1) // limit,
        "batches": [
            serialize_batch(document)
            for document in documents
        ],
    }
