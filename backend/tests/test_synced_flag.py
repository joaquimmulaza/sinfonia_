"""Regression: `synced` / `has_timestamps` follow line stamps, not word timing."""
from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import LyricLine
from app.services import cache_coordinator, cache_store, redis_cache
from app.services.track_key import make_track_key

client = TestClient(app)

TRACK_KEY = make_track_key("Pharrell Williams", "Happy", 233)
VIDEO_ID = "ZbZSe6N_BXs"
LRCLIB_ID = 18_061_431
TIMED_LINES = [
    LyricLine(time="0:02.02", text="It might seem crazy what I'm 'bout to say", words=[]),
    LyricLine(time="0:07.60", text="Sunshine, she's here, you can take a break", words=[]),
]
PLAIN_LINES = [
    LyricLine(time="", text="It might seem crazy what I'm 'bout to say"),
    LyricLine(time="", text="Sunshine, she's here, you can take a break"),
]
LRCLIB_TRACK = {
    "id": LRCLIB_ID,
    "trackName": "Happy",
    "artistName": "Pharrell Williams",
    "duration": 233,
    "syncedLyrics": "[00:02.02] It might seem crazy what I'm 'bout to say\n[00:07.60] Sunshine, she's here, you can take a break",
    "plainLyrics": "It might seem crazy what I'm 'bout to say\nSunshine, she's here, you can take a break",
}


def _cached_row(*, lines, video_id=None, synced_lyrics="", plain_lyrics=""):
    return {
        "track_key": TRACK_KEY,
        "title": "Happy",
        "artist": "Pharrell Williams",
        "lines": [line.model_dump() for line in lines],
        "has_word_timing": False,
        "source": "lrclib",
        "lrclib_id": LRCLIB_ID,
        "video_id": video_id,
        "synced_lyrics": synced_lyrics or None,
        "plain_lyrics": plain_lyrics or None,
    }


def _mock_l2(monkeypatch, row):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "secret")

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        return httpx.Response(200, json=[row])

    monkeypatch.setattr(
        cache_store,
        "make_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )


@pytest.fixture(autouse=True)
def clear_lyrics_memory():
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    yield
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()


def test_cached_row_with_line_times_and_no_word_timing_is_synced():
    cached = cache_store._row_to_cached(_cached_row(lines=TIMED_LINES, synced_lyrics="[00:02.02] timed"))
    assert cached is not None
    assert cached.synced is True
    assert cached.has_word_timing is False
    assert cached.lines[0].time == "0:02.02"
    assert cached.lines[0].words == []


def test_cached_plain_row_without_times_is_not_synced():
    cached = cache_store._row_to_cached(
        _cached_row(lines=PLAIN_LINES, plain_lyrics="It might seem crazy what I'm 'bout to say")
    )
    assert cached is not None
    assert cached.synced is False
    assert cached.has_word_timing is False
    assert cached.lines[0].time == ""


@pytest.mark.asyncio
async def test_l2_read_paths_treat_line_times_as_synced(monkeypatch):
    row = _cached_row(lines=TIMED_LINES, video_id=VIDEO_ID, synced_lyrics="[00:02.02] timed")
    _mock_l2(monkeypatch, row)

    by_key = await cache_store.get_lyrics_by_track_key(TRACK_KEY)
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    by_lrclib = await cache_store.get_lyrics_by_lrclib_id(LRCLIB_ID)
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    by_video = await cache_store.get_lyrics_by_video_id(VIDEO_ID)

    for hit in (by_key, by_lrclib, by_video):
        assert hit is not None
        assert hit.synced is True
        assert hit.has_word_timing is False
        assert hit.lines[0].time == "0:02.02"


@pytest.mark.asyncio
async def test_l2_read_paths_keep_plain_lyrics_unsynced(monkeypatch):
    row = _cached_row(
        lines=PLAIN_LINES,
        video_id=VIDEO_ID,
        plain_lyrics="It might seem crazy what I'm 'bout to say",
    )
    _mock_l2(monkeypatch, row)

    by_key = await cache_store.get_lyrics_by_track_key(TRACK_KEY)
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    by_lrclib = await cache_store.get_lyrics_by_lrclib_id(LRCLIB_ID)
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    by_video = await cache_store.get_lyrics_by_video_id(VIDEO_ID)

    for hit in (by_key, by_lrclib, by_video):
        assert hit is not None
        assert hit.synced is False
        assert hit.lines[0].time == ""


@pytest.mark.asyncio
async def test_l1_stale_synced_false_is_corrected_from_line_times():
    stale = {
        "title": "Happy",
        "artist": "Pharrell Williams",
        "synced": False,
        "lines": [line.model_dump() for line in TIMED_LINES],
        "source": "lrclib",
        "lrclib_id": LRCLIB_ID,
        "video_id": None,
    }
    written: dict[str, object] = {}

    async def fake_set_json(key, value, ttl):
        written[key] = value

    with (
        patch.object(redis_cache, "get_json", AsyncMock(return_value=stale)),
        patch.object(redis_cache, "set_json", side_effect=fake_set_json),
        patch.object(redis_cache, "set_string", AsyncMock()),
    ):
        hit = await cache_coordinator.read_lyrics_l1(TRACK_KEY)

    assert hit is not None
    assert hit.synced is True
    payload = written[redis_cache.lyrics_key(TRACK_KEY)]
    assert payload["synced"] is True


@pytest.mark.asyncio
async def test_plain_write_still_cannot_downgrade_synced_cache():
    assert await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="Happy",
        artist="Pharrell Williams",
        lines=TIMED_LINES,
        synced=True,
        source="lrclib",
        lrclib_id=LRCLIB_ID,
        synced_lyrics=LRCLIB_TRACK["syncedLyrics"],
        duration=233,
    )
    skipped = await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="Happy",
        artist="Pharrell Williams",
        lines=PLAIN_LINES,
        synced=False,
        source="lrclib",
        lrclib_id=99,
        plain_lyrics=LRCLIB_TRACK["plainLyrics"],
        duration=233,
    )
    assert skipped is False
    hit = await cache_store.get_lyrics_by_track_key(TRACK_KEY)
    assert hit is not None
    assert hit.synced is True
    assert hit.lrclib_id == LRCLIB_ID
    assert hit.lines[0].time == "0:02.02"


def test_fresh_lrclib_fetch_returns_synced_timestamps():
    with (
        patch.object(cache_coordinator, "lyrics_lookup", AsyncMock(return_value=None)),
        patch("app.lyrics_resolver.lrclib.get_track_cached", AsyncMock(return_value=LRCLIB_TRACK)),
        patch.object(cache_coordinator, "store_lyrics_layers", AsyncMock()) as store,
        patch.object(redis_cache, "is_negative", AsyncMock(return_value=False)),
    ):
        response = client.get(f"/api/lyrics/{LRCLIB_ID}")
    body = response.json()
    assert response.status_code == 200
    assert body["source"] == "lrclib"
    assert body["synced"] is True
    assert body["has_timestamps"] is True
    assert body["lyrics"][0]["time"] == "0:02.02"
    assert body["lyrics"][0]["words"] == []
    store.assert_awaited()
    assert store.await_args.kwargs["synced"] is True


def test_lyrics_endpoint_cached_lrclib_row_returns_synced_timestamps():
    cached = cache_store._row_to_cached(_cached_row(lines=TIMED_LINES, synced_lyrics="[00:02.02] timed"))
    with (
        patch.object(cache_coordinator, "lyrics_lookup", AsyncMock(return_value=cached)),
        patch.object(redis_cache, "is_negative", AsyncMock(return_value=False)),
        patch("app.lyrics_resolver.lrclib.get_track_cached", AsyncMock()) as get_track,
    ):
        response = client.get(f"/api/lyrics/{LRCLIB_ID}")
    body = response.json()
    assert response.status_code == 200
    assert body["synced"] is True
    assert body["has_timestamps"] is True
    get_track.assert_not_awaited()
