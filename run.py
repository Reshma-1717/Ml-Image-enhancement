"""One-command launcher for the Image Enhancement Application."""
import uvicorn


if __name__ == "__main__":
    print("\n" + "=" * 60)
    print("  Lumina Studio — Image Enhancement Application")
    print("  Open in browser: http://127.0.0.1:8000")
    print("  API docs:        http://127.0.0.1:8000/docs")
    print("  Demo Account:    demo@lumina.local / Demo@12345")
    print("  Admin Account:   admin@lumina.local / Admin@12345")
    print("=" * 60 + "\n")
    uvicorn.run("backend.app.main:app", host="127.0.0.1", port=8000, reload=False)
