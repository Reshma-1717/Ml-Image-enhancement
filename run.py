
"""
One-command launcher for the Lumina Studio Image Enhancement Application.

Loads backend environment variables before starting FastAPI and adds
the backend directory to Python's import path.
"""

import sys
from pathlib import Path

import uvicorn
from dotenv import load_dotenv


# Resolve project folders relative to this launcher file.
PROJECT_ROOT = Path(__file__).resolve().parent
BACKEND_DIR = PROJECT_ROOT / "backend"
ENV_FILE = BACKEND_DIR / ".env"

# Make the backend package available for imports.
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Load backend/.env before importing the FastAPI application.
# Existing system environment variables are preserved.
load_dotenv(dotenv_path=ENV_FILE, override=False)


if __name__ == "__main__":
    print("\n" + "=" * 60)
    print("  Lumina Studio - Image Enhancement Application")
    print("  Open in browser: http://127.0.0.1:8000")
    print("  API docs:        http://127.0.0.1:8000/docs")
    print("=" * 60 + "\n")

    # Start the FastAPI application.
    uvicorn.run(
        "app.main:app",
        host="127.0.0.1",
        port=8000,
        reload=False,
    )
