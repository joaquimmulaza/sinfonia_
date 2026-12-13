from __future__ import annotations
from fastapi import FastAPI, File, UploadFile, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from app.services.gemini_service import analyze_audio, AnalysisResponse
import logging
import shutil
import os
import tempfile

logger = logging.getLogger(__name__)

app = FastAPI(title="Sinfonia Backend")

DEFAULT_ORIGINS = "http://localhost,http://localhost:3000,http://localhost:5173,http://localhost:5175"

ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".webm"}


def parse_origins(value: str) -> list[str]:
    """Parse a comma-separated origin list. Browsers send origins without a trailing slash."""
    return [o.strip().rstrip("/") for o in value.split(",") if o.strip()]


def audio_suffix(filename: str | None) -> str:
    """Keep the upload's extension if it is a known audio type, otherwise fall back to .mp3."""
    ext = os.path.splitext(filename or "")[1].lower()
    return ext if ext in ALLOWED_AUDIO_EXTENSIONS else ".mp3"


# Configure CORS (override with CORS_ORIGINS="https://a.com,https://b.com")
origins = parse_origins(os.getenv("CORS_ORIGINS", DEFAULT_ORIGINS))

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.post("/api/analyze", response_model=AnalysisResponse)
async def analyze_endpoint(
    file: UploadFile = File(...),
    target_language: str = Form(...)
):
    # Validate file size
    # Note: UploadFile.file IS a SpooledTemporaryFile or similar. 
    # file.size might not be available directly depending on implementation, 
    # but we can check Content-Length header or read and check.
    # Reading huge files into memory is bad.
    # Better approach: check file.size attribute (if available via spooled file)
    # or seek/tell.
    
    # Check file size (20MB limit)
    MAX_FILE_SIZE = 20 * 1024 * 1024
    
    # file.file is a SpooledTemporaryFile.
    file.file.seek(0, 2)
    file_size = file.file.tell()
    file.file.seek(0)
    
    if file_size > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="File too large. Maximum size is 20MB.")

    # Save UploadFile to a temporary file
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=audio_suffix(file.filename)) as tmp:
            shutil.copyfileobj(file.file, tmp)
            tmp_path = tmp.name
        
        # Call Gemini Service
        result = analyze_audio(tmp_path, target_language)
        
        return result

    except HTTPException:
        raise
    except Exception:
        logger.exception("Audio analysis failed")
        raise HTTPException(status_code=500, detail="Failed to analyze audio. Please try again.")
    finally:
        # Clean up the temp file
        if 'tmp_path' in locals() and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except:
                pass

@app.get("/")
def read_root():
    return {"message": "Sinfonia API is running"}
