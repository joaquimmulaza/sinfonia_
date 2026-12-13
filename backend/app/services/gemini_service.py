import logging
import os
from functools import lru_cache

import google.genai as genai
from dotenv import load_dotenv
from google.genai import types

from app.models import AnalysisResponse

load_dotenv()

logger = logging.getLogger(__name__)

# Model can be switched per environment (e.g. GEMINI_MODEL=gemini-3.8-flash) without a code change.
DEFAULT_MODEL_ID = "gemini-3-flash-preview"

# Upper bound for each HTTP call to the Gemini API, so a stuck call can't hang the request forever.
DEFAULT_TIMEOUT_SECONDS = 120

# Languages the frontend offers. Anything else is rejected before it reaches the prompt.
SUPPORTED_LANGUAGES = (
    "English",
    "Portuguese",
    "Spanish",
    "French",
    "German",
    "Italian",
    "Japanese",
)
_LANGUAGE_LOOKUP = {name.lower(): name for name in SUPPORTED_LANGUAGES}


class UnsupportedLanguageError(ValueError):
    """Raised when the requested target language is not in SUPPORTED_LANGUAGES."""


def normalize_language(value: str) -> str:
    """Return the canonical language name, or raise UnsupportedLanguageError."""
    canonical = _LANGUAGE_LOOKUP.get((value or "").strip().lower())
    if canonical is None:
        raise UnsupportedLanguageError(f"Unsupported target language: {value!r}")
    return canonical


def get_model_id() -> str:
    return os.getenv("GEMINI_MODEL", DEFAULT_MODEL_ID)


def get_timeout_seconds() -> float:
    raw = os.getenv("GEMINI_TIMEOUT_SECONDS")
    if not raw:
        return DEFAULT_TIMEOUT_SECONDS
    try:
        value = float(raw)
    except ValueError:
        logger.warning("Invalid GEMINI_TIMEOUT_SECONDS=%r, using default", raw)
        return DEFAULT_TIMEOUT_SECONDS
    return value if value > 0 else DEFAULT_TIMEOUT_SECONDS


@lru_cache(maxsize=1)
def get_client() -> genai.Client:
    """Create the Gemini client on first use, so importing the app never needs the key."""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY not found in environment variables")
    timeout_ms = int(get_timeout_seconds() * 1000)
    return genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=timeout_ms))


def build_prompt(target_language: str) -> str:
    return f"""
        You are an expert musicologist and linguist.

        Please listen to the attached audio file carefully. Use your "Thinking" capabilities to perform a deep multimodal analysis.

        1. **Listen**: Identify the "vibe", the predominant emotions, the rhythmic pace, and prominent instrumentation.
        2. **Transcribe**: Extract the exact original lyrics of the song synchronized with the audio timeline.
           CRITICAL: For every line, provide the overall line `time` AND a detailed list of `words` with exact `start_time` and `end_time` for word-level karaoke synchronization (e.g. "0:15.2" to "0:15.8").
        3. **Translate**: Translate the lyrics into {target_language}. Also provide the translated line string `text` and the start `time`. (Word-level timestamps for translations are optional but great if possible).
        4. **Analyze**: detailed meaning, metaphors, and the emotional connection between the music and the lyrics.

        Provide the output strictly as a JSON object matching the requested schema. Pay meticulous attention to timestamps.
        """


def analyze_audio(file_path: str, target_language: str) -> AnalysisResponse:
    """Blocking call: upload the audio to Gemini, analyze it, then delete the upload.

    Call it from a worker thread when used inside async code.
    """
    language = normalize_language(target_language)
    client = get_client()
    file_ref = None
    try:
        file_ref = client.files.upload(file=file_path)
        logger.info("Uploaded audio to Gemini as %s", file_ref.name)

        response = client.models.generate_content(
            model=get_model_id(),
            contents=[file_ref, build_prompt(language)],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=AnalysisResponse,
            ),
        )

        if response.parsed:
            return response.parsed
        return AnalysisResponse.model_validate_json(response.text)

    finally:
        # Always delete the uploaded file from the Gemini API, even when analysis failed.
        if file_ref is not None:
            try:
                client.files.delete(name=file_ref.name)
            except Exception:
                logger.warning("Failed to delete %s from the Gemini API", file_ref.name, exc_info=True)
