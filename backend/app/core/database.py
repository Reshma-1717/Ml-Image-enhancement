
"""
MongoDB connection and index management.

This module is responsible for:
1. Establishing an asynchronous MongoDB connection.
2. Selecting the application database.
3. Creating indexes for efficient and reliable queries.
4. Providing database access to other modules.
5. Closing the connection safely during shutdown.
"""

from pymongo import AsyncMongoClient

from app.core.config import settings


# Shared references to the MongoDB client and selected database.
# They are initialized during application startup.
mongo_client = None
database = None


async def connect_to_mongodb():
    """
    Establish an asynchronous connection to MongoDB.

    AsyncMongoClient allows database operations without blocking
    FastAPI's event loop.

    A single client is reused throughout the application's lifetime.
    """

    global mongo_client, database

    # Create the MongoDB client using our environment configuration.
    mongo_client = AsyncMongoClient(settings.MONGODB_URL)

    # Verify that the MongoDB server is reachable.
    await mongo_client.admin.command("ping")

    # Select the database used by our application.
    database = mongo_client[settings.DATABASE_NAME]

    print(f"Connected to MongoDB: {settings.DATABASE_NAME}")


async def create_database_indexes():
    """
    Create indexes required by the application.

    Unique indexes prevent duplicate account identifiers.
    Additional indexes improve the performance of session lookups.

    MongoDB automatically creates the indexes if they do not exist.
    """

    db = get_database()

    # --------------------------------------------------------------
    # USER COLLECTION INDEXES
    # --------------------------------------------------------------

    users = db["users"]

    # Every email address must belong to only one account.
    # This protects against duplicate registrations.
    await users.create_index(
        [("email", 1)],
        unique=True,
        name="unique_user_email",
    )

    # Google IDs are unique when present.
    # The partial filter allows normal email/password accounts
    # to have a missing or None google_id field.
    await users.create_index(
        [("google_id", 1)],
        unique=True,
        partialFilterExpression={
            "google_id": {"$type": "string"}
        },
        name="unique_google_id",
    )

    # --------------------------------------------------------------
    # REFRESH SESSION COLLECTION INDEXES
    # --------------------------------------------------------------

    sessions = db["refresh_sessions"]

    # Every refresh-token session must have a unique identifier.
    await sessions.create_index(
        [("token_id", 1)],
        unique=True,
        name="unique_session_token_id",
    )

    # This index makes it faster to find sessions belonging
    # to a particular user.
    await sessions.create_index(
        [("user_id", 1)],
        name="session_user_lookup",
    )

    # This index helps locate expired sessions efficiently.
    # We are not enabling automatic deletion yet because we may
    # want to retain revoked-session records for auditing.
    await sessions.create_index(
        [("expires_at", 1)],
        name="session_expiration_lookup",
    )

    print("MongoDB indexes created successfully.")


def get_database():
    """
    Return the active MongoDB database instance.

    Other modules use this function to access MongoDB collections.

    Raises:
        RuntimeError: If the database connection is not initialized.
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

    Proper cleanup prevents unused connections from remaining open.
    """

    global mongo_client, database

    if mongo_client is not None:

        # Close the asynchronous MongoDB client.
        await mongo_client.close()

        # Reset shared references after closing the connection.
        mongo_client = None
        database = None

        print("MongoDB connection closed.")
