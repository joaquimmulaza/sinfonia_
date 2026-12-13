from __future__ import annotations

import logging
import os
import shutil
import tempfile

import httpx
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from app.services.gemini_service import (
    SUPPORTED_LANGUAGES,
    AnalysisResponse,
    UnsupportedLanguageError,
    analyze_audio,
    normalize_language,
)

logger = logging.getLogger(__name__)

app = FastAPI(title="Sinfonia Backend")

DEFAULT_ORIGINS = "http://localhost,http://localhost:3000,http://localhost:5173,http://localhost:5175"

ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".webm"}

MAX_FILE_SIZE = 20 * 1024 * 1024  # 20 MB


def parse_origins(value: str) -> list[str]:
    """Parse a comma-separated origin list. Browsers send origins without a trailing slash."""
    return [o.strip().rstrip("/") for o in value.split(",") if o.strip()]


def audio_suffix(filename: str | None) -> str:
    """Keep the upload's extension if it is a known audio type, otherwise fall back to .mp3."""
    ext = os.path.splitext(filename or "")[1].lower()
    return ext if ext in ALLOWED_AUDIO_EXTENSIONS else ".mp3"


# Configure CORS (override with CORS_ORIGINS="https://a.com,https://b.com").
# The API uses no cookies or auth headers, so credentials stay off.
origins = parse_origins(os.getenv("CORS_ORIGINS", DEFAULT_ORIGINS))

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.post("/api/analyze", response_model=AnalysisResponse)
async def analyze_endpoint(
    file: UploadFile = File(...),
    target_language: str = Form(...),
):
    try:
        language = normalize_language(target_language)
    except UnsupportedLanguageError:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported language. Choose one of: {', '.join(SUPPORTED_LANGUAGES)}.",
        )

    # file.file is a SpooledTemporaryFile, so seek/tell gives the size without reading it into memory.
    file.file.seek(0, 2)
    file_size = file.file.tell()
    file.file.seek(0)

    if file_size > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="File too large. Maximum size is 20MB.")

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=audio_suffix(file.filename)) as tmp:
            shutil.copyfileobj(file.file, tmp)
            tmp_path = tmp.name

        # The Gemini SDK call is blocking: run it in a worker thread so other requests keep being served.
        return await run_in_threadpool(analyze_audio, tmp_path, language)

    except HTTPException:
        raise
    except httpx.TimeoutException:
        logger.warning("Gemini call timed out")
        raise HTTPException(status_code=504, detail="The analysis took too long. Please try again.")
    except Exception:
        logger.exception("Audio analysis failed")
        raise HTTPException(status_code=500, detail="Failed to analyze audio. Please try again.")
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                logger.warning("Could not remove temp file %s", tmp_path)


@app.get("/")
def read_root():
    return {"message": "Sinfonia API is running"}
