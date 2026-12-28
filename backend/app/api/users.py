
"""
User API routes.

This module contains endpoints that require authentication.

It demonstrates:
1. Retrieving the currently authenticated user's profile.
2. Restricting administrative endpoints to administrators.

Authentication checks are handled by dependencies.py.
"""

from fastapi import APIRouter, Depends

from app.api.dependencies import (
    get_current_user,
    get_current_admin,
)

from app.services.auth_service import format_user_response


router = APIRouter(
    prefix="/api/v1/users",
    tags=["Users"],
)


@router.get("/me")
async def get_my_profile(
    current_user: dict = Depends(get_current_user),
):
    """
    Return the profile of the currently authenticated user.

    The access token identifies the user. The backend retrieves
    the actual account from MongoDB before returning its details.

    No user ID needs to be supplied by the frontend.
    """

    return {
        "message": "User profile retrieved successfully.",
        "user": format_user_response(current_user),
    }


@router.get("/admin-check")
async def admin_access_check(
    admin_user: dict = Depends(get_current_admin),
):
    """
    Example endpoint accessible only to administrators.

    This endpoint helps us test role-based authorization before
    building the complete admin dashboard.
    """

    return {
        "message": "Administrator access verified successfully.",
        "admin": format_user_response(admin_user),
    }
