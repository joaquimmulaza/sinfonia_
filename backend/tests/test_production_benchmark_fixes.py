"""Regression tests for production benchmark fixes (L1 lrclib, analyze budget, rate limit order)."""
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import LyricLine, Meaning, MeaningResponse, TranslationResponse
from app.services import cache_coordinator, cache_store, redis_cache
from app.services import gemini_service as svc
from app.services.track_key import make_track_key

client = TestClient(app)

TRACK_KEY = make_track_key("Queen", "Bohemian Rhapsody", 354)
LINES = [
    LyricLine(time="0:05.00", text="Is this the real life?"),
    LyricLine(time="0:09.00", text="Is this just fantasy?"),
]
MEANING = Meaning(sentiment="Dramatic", emoji="🎭", summary="s", context="c", metaphors=[])
TRACK = {
    "id": 42,
    "trackName": "Bohemian Rhapsody",
    "artistName": "Queen",
    "duration": 354,
    "syncedLyrics": "[00:05.00] Is this the real life?\n[00:09.00] Is this just fantasy?",
}


@pytest.mark.asyncio
async def test_lyrics_lookup_hits_l1_by_lrclib_id_without_supabase():
    l1_payload = {
        "title": "Bohemian Rhapsody",
        "artist": "Queen",
        "synced": True,
        "lines": [line.model_dump() for line in LINES],
        "source": "lrclib",
        "lrclib_id": 42,
        "video_id": None,
    }

    async def fake_get_json(key: str):
        if key == redis_cache.lyrics_key(TRACK_KEY):
            return l1_payload
        return None

    with patch.object(redis_cache, "get_string", AsyncMock(return_value=TRACK_KEY)), \
         patch.object(redis_cache, "get_json", side_effect=fake_get_json), \
         patch.object(cache_store, "get_lyrics_by_lrclib_id", AsyncMock()) as l2:
        hit = await cache_coordinator.lyrics_lookup(lrclib_id=42)

    assert hit is not None
    assert hit.track_key == TRACK_KEY
    assert hit.lines[0].text == "Is this the real life?"
    l2.assert_not_awaited()


@pytest.mark.parametrize(
    "code,canonical",
    [
        ("pt", "Portuguese"),
        ("pt-br", "Portuguese"),
        ("en", "English"),
        ("es", "Spanish"),
        ("ja", "Japanese"),
    ],
)
def test_normalize_language_accepts_iso_codes(code, canonical):
    assert svc.normalize_language(code) == canonical


def test_invalid_analyze_language_does_not_consume_rate_limit():
    with patch.object(redis_cache, "check_rate_limit", AsyncMock()) as rl:
        response = client.post(
            "/api/lyrics/analyze",
            json={"track_id": 42, "target_language": "xx"},
        )
    assert response.status_code == 422
    rl.assert_not_awaited()


def test_invalid_translation_language_does_not_consume_rate_limit():
    with patch.object(redis_cache, "check_rate_limit", AsyncMock()) as rl:
        response = client.get("/api/lyrics/42/translation", params={"lang": "xx"})
    assert response.status_code == 422
    rl.assert_not_awaited()


def test_analyze_uses_cached_meaning_and_returns_504_when_translation_exceeds_budget():
    from app.services.gemini_service import GEMINI_SLOW_DETAIL, GeminiAPIFailure

    meaning_resp = MeaningResponse(
        meaning=MEANING,
        expressions=[],
        same_language=False,
    )

    with patch.object(redis_cache, "get_json", AsyncMock(return_value=None)), \
         patch.object(redis_cache, "set_json", AsyncMock()), \
         patch.object(redis_cache, "is_negative", AsyncMock(return_value=False)), \
         patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(True, 0))), \
         patch("app.services.cache_coordinator.read_full_analysis", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.read_meaning", AsyncMock(return_value=meaning_resp)), \
         patch("app.services.cache_coordinator.read_translation", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.write_meaning", AsyncMock()) as write_meaning, \
         patch("app.services.cache_coordinator.write_translation", AsyncMock()) as write_tr, \
         patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()):
        with patch.object(
            __import__("app.services", fromlist=["lrclib"]).lrclib,
            "get_track_cached",
            AsyncMock(return_value=TRACK),
        ), patch(
            "app.main.translate_lines",
            side_effect=GeminiAPIFailure(504, GEMINI_SLOW_DETAIL),
        ) as translate:
            response = client.post(
                "/api/lyrics/analyze",
                json={"track_id": 42, "target_language": "English"},
            )

    assert response.status_code == 504
    assert response.json()["detail"] == GEMINI_SLOW_DETAIL
    translate.assert_called_once()
    write_meaning.assert_not_awaited()
    write_tr.assert_not_awaited()