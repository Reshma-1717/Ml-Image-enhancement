
"""
One-command launcher for the Lumina Studio Image Enhancement Application.

Adds the backend directory to Python's import path so that backend modules
can consistently use imports such as `from app.core.config import settings`.
"""

import sys
from pathlib import Path

import uvicorn


# Resolve the backend folder relative to this file.
# This works even when the application is launched from another directory.
PROJECT_ROOT = Path(__file__).resolve().parent
BACKEND_DIR = PROJECT_ROOT / "backend"

# Make the backend's "app" package available to Python.
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


if __name__ == "__main__":
    print("\n" + "=" * 60)
    print("  Lumina Studio — Image Enhancement Application")
    print("  Open in browser: http://127.0.0.1:8000")
    print("  API docs:        http://127.0.0.1:8000/docs")
    print("=" * 60 + "\n")

    # Start FastAPI using the app package inside the backend directory.
    uvicorn.run(
        "app.main:app",
        host="127.0.0.1",
        port=8000,
        reload=False,
    )
