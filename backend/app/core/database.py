"""
MongoDB connection and index management.

This module is responsible for:
1. Establishing an asynchronous MongoDB connection.
2. Selecting the application database.
3. Creating indexes for efficient and reliable queries.
4. Providing database access to other modules.
5. Closing the connection safely during shutdown.

Collections currently used:
- users
- refresh_sessions
- images
"""

from pymongo import AsyncMongoClient

from app.core.config import settings


# Shared references initialized during application startup.
mongo_client = None
database = None



async def connect_to_mongodb():
    """Connect to MongoDB and verify database availability."""
    global mongo_client, database

    client = AsyncMongoClient(settings.MONGODB_URL)

    try:
        await client.admin.command("ping")

        mongo_client = client
        database = mongo_client[settings.DATABASE_NAME]

        print(f"Connected to MongoDB: {settings.DATABASE_NAME}")

    except Exception:
        await client.close()
        raise



async def create_database_indexes():
    """
    Create indexes required by the application's collections.

    Unique indexes protect against duplicate records.
    Compound indexes improve common user-specific queries.
    """

    db = get_database()

    # ----------------------------------------------------------
    # USERS COLLECTION
    # ----------------------------------------------------------

    users = db["users"]

    await users.create_index(
        [("email", 1)],
        unique=True,
        name="unique_user_email",
    )

    await users.create_index(
        [("google_id", 1)],
        unique=True,
        partialFilterExpression={
            "google_id": {"$type": "string"}
        },
        name="unique_google_id",
    )

    # ----------------------------------------------------------
    # REFRESH SESSIONS COLLECTION
    # ----------------------------------------------------------

    sessions = db["refresh_sessions"]

    await sessions.create_index(
        [("token_id", 1)],
        unique=True,
        name="unique_session_token_id",
    )

    await sessions.create_index(
        [("user_id", 1)],
        name="session_user_lookup",
    )

    await sessions.create_index(
        [("expires_at", 1)],
        name="session_expiration_lookup",
    )

    # ----------------------------------------------------------
    # IMAGES COLLECTION
    # ----------------------------------------------------------

    images = db["images"]

    # Every generated image ID must be unique.
    await images.create_index(
        [("image_id", 1)],
        unique=True,
        name="unique_image_id",
    )

    # This index supports retrieving images belonging to one user.
    await images.create_index(
        [("owner_id", 1)],
        name="image_owner_lookup",
    )

    # This compound index supports user history sorted newest first.
    await images.create_index(
        [
            ("owner_id", 1),
            ("created_at", -1),
        ],
        name="user_image_history",
    )

    print("MongoDB indexes created successfully.")


    # ----------------------------------------------------------
    # BATCHES COLLECTION
    # ----------------------------------------------------------

    batches = db["batches"]

    # Every batch receives a unique identifier.
    await batches.create_index(
        [("batch_id", 1)],
        unique=True,
        name="unique_batch_id",
    )

    # Efficiently retrieve only batches belonging to one user.
    await batches.create_index(
        [("owner_id", 1), ("created_at", -1)],
        name="user_batch_history",
    )



def get_database():
    """
    Return the active MongoDB database instance.

    Raises:
        RuntimeError: If the database has not been initialized.
    """

    if database is None:
        raise RuntimeError(
            "Database connection is not available. "
            "Make sure the application has started successfully."
        )

    return database


async def close_mongodb_connection():
    """
    Close the MongoDB connection during application shutdown.

    This releases the client's database connections and resets
    the shared references.
    """

    global mongo_client, database

    if mongo_client is not None:
        await mongo_client.close()

        mongo_client = None
        database = None

        print("MongoDB connection closed.")