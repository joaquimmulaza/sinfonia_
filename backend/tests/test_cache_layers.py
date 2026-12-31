"""Two-tier cache (Upstash L1 + Supabase L2) and Gemini rate limiting."""
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import ExpressionNote, LyricLine, Meaning, TranslationResponse, MeaningResponse
from app.services import cache_store, redis_cache
from app.services.track_key import make_track_key

client = TestClient(app)

TRACK = {
    "id": 42,
    "trackName": "Bohemian Rhapsody",
    "artistName": "Queen",
    "duration": 354,
    "syncedLyrics": "[00:05.00] Is this the real life?\n[00:09.00] Is this just fantasy?",
}
MEANING = Meaning(sentiment="Dramatic", emoji="🎭", summary="s", context="c", metaphors=[])
LINES = [LyricLine(time="0:05.00", text="Is this the real life?"), LyricLine(time="0:09.00", text="Is this just fantasy?")]
TRACK_KEY = make_track_key("Queen", "Bohemian Rhapsody", 354)


@pytest.fixture(autouse=True)
def unset_remote_cache_env(monkeypatch):
    monkeypatch.delenv("UPSTASH_REDIS_REST_URL", raising=False)
    monkeypatch.delenv("UPSTASH_REDIS_REST_TOKEN", raising=False)
    monkeypatch.delenv("KV_REST_API_URL", raising=False)
    monkeypatch.delenv("KV_REST_API_TOKEN", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)


# --- track_key ---


def test_track_key_is_stable_and_duration_buckets():
    a = make_track_key("Queen", "Bohemian Rhapsody", 354)
    b = make_track_key("queen", "  bohemian   rhapsody ", 360)
    assert a == b
    assert make_track_key("A", "B", None) != make_track_key("A", "B", 30)


# --- redis graceful degradation ---


@pytest.mark.asyncio
async def test_redis_allows_traffic_when_unconfigured():
    allowed, retry = await redis_cache.check_rate_limit("203.0.113.1")
    assert allowed is True
    assert retry == 0


@pytest.mark.asyncio
async def test_redis_get_set_noop_when_unconfigured():
    await redis_cache.set_json("k", {"a": 1}, 60)
    assert await redis_cache.get_json("k") is None


@pytest.mark.asyncio
async def test_redis_configured_with_vercel_kv_env_only(monkeypatch):
    monkeypatch.setenv("KV_REST_API_URL", "https://kv-only.upstash.io")
    monkeypatch.setenv("KV_REST_API_TOKEN", "kv-token")
    assert redis_cache.configured() is True

    captured: dict[str, object] = {}

    async def capture_post(url, *, headers, json):
        captured["url"] = url
        captured["headers"] = headers
        captured["json"] = json

        class Resp:
            def raise_for_status(self):
                pass

            def json(self):
                return {"result": 1}

        return Resp()

    with patch("app.services.redis_cache.httpx.AsyncClient") as client_cls:
        client_cls.return_value.__aenter__.return_value.post = capture_post
        allowed, retry = await redis_cache.check_rate_limit("1.2.3.4")

    assert allowed is True
    assert retry == 0
    assert captured["url"] == "https://kv-only.upstash.io"
    assert captured["headers"] == {"Authorization": "Bearer kv-token"}


@pytest.mark.asyncio
async def test_redis_upstash_precedence_over_vercel_kv(monkeypatch):
    monkeypatch.setenv("UPSTASH_REDIS_REST_URL", "https://upstash-first.upstash.io")
    monkeypatch.setenv("UPSTASH_REDIS_REST_TOKEN", "upstash-token")
    monkeypatch.setenv("KV_REST_API_URL", "https://kv-second.upstash.io")
    monkeypatch.setenv("KV_REST_API_TOKEN", "kv-token")

    captured: dict[str, object] = {}

    async def capture_post(url, *, headers, json):
        captured["url"] = url
        captured["headers"] = headers

        class Resp:
            def raise_for_status(self):
                pass

            def json(self):
                return {"result": 1}

        return Resp()

    with patch("app.services.redis_cache.httpx.AsyncClient") as client_cls:
        client_cls.return_value.__aenter__.return_value.post = capture_post
        await redis_cache.check_rate_limit("1.2.3.4")

    assert captured["url"] == "https://upstash-first.upstash.io"
    assert captured["headers"] == {"Authorization": "Bearer upstash-token"}


# --- L2 memory: lyrics + analysis ---


@pytest.mark.asyncio
async def test_l2_lyrics_hit_by_lrclib_id():
    await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="Bohemian Rhapsody",
        artist="Queen",
        lines=LINES,
        synced=True,
        source="lrclib",
        lrclib_id=42,
        synced_lyrics=TRACK["syncedLyrics"],
    )
    hit = await cache_store.get_lyrics_by_lrclib_id(42)
    assert hit is not None
    assert hit.lines[0].text == "Is this the real life?"
    assert hit.synced is True
    assert hit.has_word_timing is False


@pytest.mark.asyncio
async def test_l2_analysis_translation_round_trip():
    payload = [LyricLine(time="0:05.00", text="É esta a vida real?")]
    await cache_store.save_translation(TRACK_KEY, "Portuguese", payload, False)
    cached = await cache_store.get_translation(TRACK_KEY, "Portuguese")
    assert cached is not None
    assert cached.translation[0].text.startswith("É esta")


# --- Route: L2 hit skips Gemini ---


def test_translation_uses_l2_cache_without_gemini():
    with patch.object(cache_store, "get_lyrics_by_lrclib_id", AsyncMock(return_value=None)), \
         patch.object(redis_cache, "get_json", AsyncMock(return_value=None)), \
         patch.object(redis_cache, "set_json", AsyncMock()), \
         patch.object(redis_cache, "is_negative", AsyncMock(return_value=False)), \
         patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(True, 0))), \
         patch("app.services.cache_coordinator.read_translation", AsyncMock(return_value=TranslationResponse(
             translation=[LyricLine(time="0:05.00", text="Cache")], same_language=False,
         ))), \
         patch.object(cache_store, "get_translation", AsyncMock()), \
         patch("app.main.translate_lines") as translate, \
         patch.object(cache_store, "save_lyrics", AsyncMock()), \
         patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()), \
         patch.object(cache_store, "persist_lrclib_track", AsyncMock(return_value=TRACK_KEY)):
        with patch.object(
            __import__("app.services", fromlist=["lrclib"]).lrclib,
            "get_track_cached",
            AsyncMock(return_value=TRACK),
        ):
            response = client.get("/api/lyrics/42/translation", params={"lang": "Portuguese"})
    assert response.status_code == 200
    assert response.json()["translation"][0]["text"] == "Cache"
    translate.assert_not_called()


@pytest.mark.asyncio
async def test_translation_l1_backfill_from_l2():
    tr = TranslationResponse(translation=[LyricLine(time="0:05.00", text="L2")], same_language=False)
    await cache_store.save_translation(TRACK_KEY, "Portuguese", tr.translation, False)

    l1_reads: list[str] = []

    async def fake_get_json(key):
        l1_reads.append(key)
        return None

    with patch.object(redis_cache, "get_json", side_effect=fake_get_json), \
         patch.object(redis_cache, "set_json", AsyncMock()) as l1_set, \
         patch.object(redis_cache, "is_negative", AsyncMock(return_value=False)), \
         patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(True, 0))), \
         patch("app.main.translate_lines") as translate, \
         patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()):
        from app.services import lrclib

        with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=TRACK)):
            r1 = client.get("/api/lyrics/42/translation", params={"lang": "Portuguese"})
            r2 = client.get("/api/lyrics/42/translation", params={"lang": "Portuguese"})
    assert r1.status_code == 200
    assert r2.status_code == 200
    translate.assert_not_called()
    assert l1_set.await_count >= 1


def test_origin_persists_after_gemini_translation():
    translated = [LyricLine(time="0:05.00", text="Traduzido")]
    with patch.object(redis_cache, "get_json", AsyncMock(return_value=None)), \
         patch.object(redis_cache, "set_json", AsyncMock()), \
         patch.object(redis_cache, "is_negative", AsyncMock(return_value=False)), \
         patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(True, 0))), \
         patch("app.main.translate_lines", return_value=translated), \
         patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()) as store_layers, \
         patch("app.services.cache_coordinator.write_translation", AsyncMock()) as write_tr:
        with patch.object(
            __import__("app.services", fromlist=["lrclib"]).lrclib,
            "get_track_cached",
            AsyncMock(return_value=TRACK),
        ):
            response = client.get("/api/lyrics/42/translation", params={"lang": "Portuguese"})
    assert response.status_code == 200
    store_layers.assert_awaited()
    write_tr.assert_awaited()


def test_rate_limit_returns_429_with_retry_after():
    with patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(False, 42))):
        response = client.get("/api/lyrics/42/translation", params={"lang": "Portuguese"})
    assert response.status_code == 429
    assert response.headers.get("retry-after") == "42"
    assert "Demasiados" in response.json()["detail"]


def test_rate_limit_identify_and_analyze():
    with patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(False, 10))):
        assert client.post("/api/identify", files={"file": ("c.wav", b"x", "audio/wav")}).status_code == 429
        assert client.post("/api/lyrics/analyze", json={"track_id": 42, "target_language": "English"}).status_code == 429
        assert client.post("/api/analyze", data={"target_language": "English", "video_id": "abcdefghijk"}).status_code == 429


@pytest.mark.asyncio
async def test_redis_errors_allow_traffic(monkeypatch):
    monkeypatch.setenv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io")
    monkeypatch.setenv("UPSTASH_REDIS_REST_TOKEN", "token")

    async def boom(*args, **kwargs):
        raise httpx.ConnectError("down")

    with patch("app.services.redis_cache.httpx.AsyncClient") as client_cls:
        client_cls.return_value.__aenter__.return_value.post = boom
        allowed, retry = await redis_cache.check_rate_limit("1.2.3.4")
    assert allowed is True
    assert retry == 0


@pytest.mark.asyncio
async def test_supabase_write_failure_does_not_break(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "key")

    async def boom(*args, **kwargs):
        raise httpx.ConnectError("down")

    async def empty_get(*args, **kwargs):
        class Resp:
            def raise_for_status(self):
                pass

            def json(self):
                return []

        return Resp()

    with patch.object(cache_store, "make_client") as mc:
        mc.return_value.__aenter__.return_value.get = empty_get
        mc.return_value.__aenter__.return_value.post = boom
        await cache_store.save_lyrics(
            track_key=TRACK_KEY,
            title="T",
            artist="A",
            lines=LINES,
            synced=True,
            source="lrclib",
        )
    assert TRACK_KEY in cache_store._MEMORY_LYRICS


def test_meaning_cache_skips_gemini():
    meaning_resp = MeaningResponse(meaning=MEANING, expressions=[], same_language=False)
    with patch.object(redis_cache, "get_json", AsyncMock(return_value=None)), \
         patch.object(redis_cache, "is_negative", AsyncMock(return_value=False)), \
         patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(True, 0))), \
         patch("app.services.cache_coordinator.read_meaning", AsyncMock(return_value=meaning_resp)), \
         patch("app.main.explain_meaning") as explain, \
         patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()):
        with patch.object(
            __import__("app.services", fromlist=["lrclib"]).lrclib,
            "get_track_cached",
            AsyncMock(return_value=TRACK),
        ):
            response = client.get("/api/lyrics/42/meaning", params={"lang": "English"})
    assert response.status_code == 200
    explain.assert_not_called()


def test_negative_cache_avoids_repeated_lrclib_miss():
    with patch.object(redis_cache, "is_negative", AsyncMock(return_value=True)), \
         patch.object(redis_cache, "check_rate_limit", AsyncMock(return_value=(True, 0))), \
         patch.object(
             __import__("app.services", fromlist=["lrclib"]).lrclib,
             "get_track_cached",
             AsyncMock(),
         ) as get_track:
        response = client.get("/api/lyrics/99/translation", params={"lang": "English"})
    assert response.status_code == 404
    get_track.assert_not_awaited()