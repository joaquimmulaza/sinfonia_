"""Cache collision guard (synced vs plain) and lyrics observability logs."""
from __future__ import annotations

import logging
from unittest.mock import AsyncMock, patch

import pytest

from app.models import LyricLine
from app.services import cache_coordinator, cache_store, redis_cache
from app.services.track_key import make_track_key

TRACK_KEY = make_track_key("Bonga", "Paxi Ni Ngongo", 234)
SYNCED_LINES = [
    LyricLine(time="0:05.00", text="Linha sincronizada um"),
    LyricLine(time="0:10.00", text="Linha sincronizada dois"),
]
PLAIN_LINES = [
    LyricLine(time="", text="Linha plain um"),
    LyricLine(time="", text="Linha plain dois"),
]


@pytest.fixture(autouse=True)
def clear_lyrics_memory():
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    yield


@pytest.mark.asyncio
async def test_plain_l2_write_does_not_downgrade_synced_same_track_key():
    assert await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="Paxi Ni Ngongo",
        artist="Bonga",
        lines=SYNCED_LINES,
        synced=True,
        source="lrclib",
        lrclib_id=10_580_463,
        synced_lyrics="[00:05.00] Linha sincronizada um",
        duration=234,
    )
    skipped = await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="Paxi Ni Ngongo",
        artist="Bonga",
        lines=PLAIN_LINES,
        synced=False,
        source="lrclib",
        lrclib_id=24_750_800,
        plain_lyrics="Linha plain um\nLinha plain dois",
        duration=234,
    )
    assert skipped is False
    hit = await cache_store.get_lyrics_by_track_key(TRACK_KEY)
    assert hit is not None
    assert hit.synced is True
    assert hit.lrclib_id == 10_580_463
    assert hit.lines[0].time == "0:05.00"


@pytest.mark.asyncio
async def test_synced_write_upgrades_plain_cache():
    assert await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="Paxi Ni Ngongo",
        artist="Bonga",
        lines=PLAIN_LINES,
        synced=False,
        source="lrclib",
        lrclib_id=24_750_800,
        plain_lyrics="Linha plain um",
        duration=234,
    )
    assert await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="Paxi Ni Ngongo",
        artist="Bonga",
        lines=SYNCED_LINES,
        synced=True,
        source="lrclib",
        lrclib_id=10_580_463,
        synced_lyrics="[00:05.00] Linha sincronizada um",
        duration=234,
    )
    hit = await cache_store.get_lyrics_by_track_key(TRACK_KEY)
    assert hit is not None
    assert hit.synced is True
    assert hit.lrclib_id == 10_580_463


@pytest.mark.asyncio
async def test_plain_write_skips_l1_backfill_when_synced_cached():
    l1: dict[str, object] = {}

    async def fake_get_json(key):
        return l1.get(key)

    async def fake_set_json(key, value, ttl):
        l1[key] = value

    async def fake_set_string(key, value, ttl):
        l1[key] = value

    async def fake_get_string(key):
        val = l1.get(key)
        return str(val) if val is not None else None

    with (
        patch.object(redis_cache, "get_json", side_effect=fake_get_json),
        patch.object(redis_cache, "set_json", side_effect=fake_set_json),
        patch.object(redis_cache, "set_string", side_effect=fake_set_string),
        patch.object(redis_cache, "get_string", side_effect=fake_get_string),
    ):
        await cache_coordinator.store_lyrics_layers(
            track_key=TRACK_KEY,
            title="Paxi Ni Ngongo",
            artist="Bonga",
            lines=SYNCED_LINES,
            synced=True,
            source="lrclib",
            lrclib_id=10_580_463,
        )
        synced_payload = l1[redis_cache.lyrics_key(TRACK_KEY)]
        assert synced_payload["synced"] is True

        await cache_coordinator.store_lyrics_layers(
            track_key=TRACK_KEY,
            title="Paxi Ni Ngongo",
            artist="Bonga",
            lines=PLAIN_LINES,
            synced=False,
            source="lrclib",
            lrclib_id=24_750_800,
        )
        assert l1[redis_cache.lyrics_key(TRACK_KEY)] == synced_payload
        assert l1.get(redis_cache.lrclib_track_key(24_750_800)) is None


@pytest.mark.asyncio
async def test_lyrics_lookup_logs_l1_and_l2_hits(caplog):
    caplog.set_level(logging.INFO)

    await cache_store.save_lyrics(
        track_key=TRACK_KEY,
        title="T",
        artist="A",
        lines=SYNCED_LINES,
        synced=True,
        source="lrclib",
        lrclib_id=42,
    )

    with patch.object(redis_cache, "get_json", AsyncMock(return_value=None)), patch.object(
        redis_cache, "set_json", AsyncMock()
    ), patch.object(redis_cache, "set_string", AsyncMock()):
        await cache_coordinator.lyrics_lookup(track_key=TRACK_KEY)
    assert "lyrics_cache outcome=l2_hit" in caplog.text

    l1_body = {
        "title": "T",
        "artist": "A",
        "synced": True,
        "lines": [line.model_dump() for line in SYNCED_LINES],
        "source": "lrclib",
        "lrclib_id": 42,
    }
    caplog.clear()
    with patch.object(redis_cache, "get_json", AsyncMock(return_value=l1_body)), patch.object(
        redis_cache, "set_json", AsyncMock()
    ):
        await cache_coordinator.lyrics_lookup(track_key=TRACK_KEY)
    assert "lyrics_cache outcome=l1_hit" in caplog.text


@pytest.mark.asyncio
async def test_resolve_logs_miss_and_provider(caplog):
    from app import lyrics_resolver

    caplog.set_level(logging.INFO)
    track = {
        "id": 42,
        "trackName": "Paxi Ni Ngongo",
        "artistName": "Bonga",
        "duration": 234,
        "syncedLyrics": "[00:05.00] Linha sincronizada um\n[00:10.00] Linha dois",
        "plainLyrics": "",
    }

    with (
        patch.object(cache_coordinator, "lyrics_lookup", AsyncMock(return_value=None)),
        patch("app.lyrics_resolver.lrclib.get_track_cached", AsyncMock(return_value=track)),
        patch.object(cache_coordinator, "store_lyrics_layers", AsyncMock()),
    ):
        await lyrics_resolver.resolve_for_lrclib_id(42)

    assert "lyrics_cache outcome=miss lrclib_id=42" in caplog.text
    assert "lyrics_resolve source=lrclib" in caplog.text
    assert "has_timestamps=True" in caplog.text