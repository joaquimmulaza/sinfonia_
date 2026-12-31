"""Unit tests for the multi-provider lyrics resolver (no real network)."""
import asyncio
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app import lyrics_resolver
from app.main import app
from app.models import LyricLine
from app.services import lrclib
from app.services.track_key import make_track_key

client = TestClient(app)

TRACK = {
    "id": 42,
    "trackName": "Bohemian Rhapsody",
    "artistName": "Queen",
    "duration": 354,
    "syncedLyrics": "[00:05.00] Is this the real life?\n[00:09.00] Is this just fantasy?",
}
LRC_PLAIN = "Line one here\nLine two with enough text to pass validation checks"
LYRICA_JSON = {"lyrics": "[00:01.00] Bohemian Rhapsody chorus line one\n[00:02.00] Second line of lyrics here"}
SYNCED_TEXT = "[00:01.00] Bohemian Rhapsody opening\n[00:02.00] Another valid synced line"


@pytest.fixture(autouse=True)
def clear_memory_caches():
    from app.services import cache_store

    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    yield


# --- parsing & validation ---


def test_parse_lyrics_blob_synced_vs_plain():
    lines, synced, s, p = lyrics_resolver.parse_lyrics_blob(SYNCED_TEXT)
    assert synced is True
    assert lines[0].time.startswith("0:")
    assert s.strip()

    lines2, synced2, _, plain = lyrics_resolver.parse_lyrics_blob(LRC_PLAIN)
    assert synced2 is False
    assert len(lines2) >= 2
    assert plain


def test_rejects_placeholder_and_short_lyrics():
    assert lyrics_resolver.is_placeholder_text("lyrics not found")
    assert lyrics_resolver.is_placeholder_text("x")
    assert not lyrics_resolver.is_placeholder_text(LRC_PLAIN)


def test_metadata_validation_rejects_wrong_song():
    lines = lrclib.parse_plain("Completely unrelated lyrics " * 4)
    assert not lyrics_resolver.validate_candidate(
        lines,
        expected_artist="Queen",
        expected_title="Bohemian Rhapsody",
        provider_artist="Adele",
        provider_title="Hello",
    )


# --- Lyrica ---


@pytest.mark.asyncio
async def test_lyrica_success(monkeypatch):
    monkeypatch.setenv("LYRICA_API_URL", "https://lyrica.test")

    class FakeResp:
        status_code = 200

        def json(self):
            return {"lyrics": SYNCED_TEXT, "artist": "Queen", "title": "Bohemian Rhapsody"}

    with patch("httpx.AsyncClient.get", AsyncMock(return_value=FakeResp())):
        hit = await lyrics_resolver._try_lyrica("Queen", "Bohemian Rhapsody", 354)
    assert hit is not None
    assert hit.source == "lyrica"
    assert hit.synced is True


@pytest.mark.asyncio
async def test_lyrica_skipped_without_url(monkeypatch):
    monkeypatch.delenv("LYRICA_API_URL", raising=False)
    assert await lyrics_resolver._try_lyrica("Queen", "Bohemian Rhapsody", 354) is None


@pytest.mark.asyncio
async def test_lyrica_timeout_is_ignored(monkeypatch):
    monkeypatch.setenv("LYRICA_API_URL", "https://lyrica.test")

    async def slow(*args, **kwargs):
        raise httpx.ReadTimeout("slow")

    with patch("httpx.AsyncClient.get", slow):
        assert await lyrics_resolver._try_lyrica("Queen", "Bohemian Rhapsody", None) is None


# --- syncedlyrics ---


@pytest.mark.asyncio
async def test_syncedlyrics_parses_lrc(monkeypatch):
    monkeypatch.setenv("SYNCEDLYRICS_ENABLED", "true")
    monkeypatch.setenv("LYRICS_SOURCE_MUSIXMATCH", "on")
    monkeypatch.setenv("LYRICS_SOURCE_YTMUSIC", "off")
    monkeypatch.setenv("LYRICS_SOURCE_NETEASE", "off")
    monkeypatch.setenv("LYRICS_SOURCE_MEGALOBIZ", "off")
    monkeypatch.setenv("LYRICS_SOURCE_LRCMUX", "off")

    with patch.object(lyrics_resolver, "_syncedlyrics_search_one", return_value=(SYNCED_TEXT, "found", None)):
        hit = await lyrics_resolver._try_syncedlyrics("Queen", "Bohemian Rhapsody", 354)
    assert hit is not None
    assert hit.source == "musixmatch"
    assert hit.has_timestamps is True


@pytest.mark.asyncio
async def test_syncedlyrics_plain_lyrics_are_not_taken_as_synced(monkeypatch):
    monkeypatch.setenv("SYNCEDLYRICS_ENABLED", "true")
    plain = "Bohemian Rhapsody plain opening line\nSecond line with enough lyrics text"

    monkeypatch.setenv("LYRICS_SOURCE_YTMUSIC", "off")
    monkeypatch.setenv("LYRICS_SOURCE_LRCMUX", "off")
    with patch.object(lyrics_resolver, "_syncedlyrics_search_one", return_value=(plain, "found", None)):
        hit = await lyrics_resolver._try_syncedlyrics("Queen", "Bohemian Rhapsody", None)
    assert hit is None


@pytest.mark.asyncio
async def test_syncedlyrics_timeout(monkeypatch):
    monkeypatch.setenv("SYNCEDLYRICS_ENABLED", "true")

    async def boom(awaitable, timeout):
        if asyncio.iscoroutine(awaitable):
            awaitable.close()
        raise asyncio.TimeoutError()

    with patch("asyncio.wait_for", side_effect=boom):
        assert await lyrics_resolver._try_syncedlyrics("Queen", "Bohemian Rhapsody", None) is None


def test_syncedlyrics_default_providers_exclude_genius(monkeypatch):
    monkeypatch.delenv("SYNCEDLYRICS_PROVIDERS", raising=False)
    monkeypatch.setenv("LYRICS_SOURCE_MUSIXMATCH", "on")
    monkeypatch.setenv("LYRICS_SOURCE_NETEASE", "on")
    monkeypatch.setenv("LYRICS_SOURCE_MEGALOBIZ", "on")
    monkeypatch.delenv("LYRICS_SOURCE_GENIUS", raising=False)
    providers = lyrics_resolver.syncedlyrics_providers()
    assert "Genius" not in providers
    assert providers == ["Musixmatch", "NetEase", "Megalobiz"]


def test_syncedlyrics_searches_one_source_at_a_time(monkeypatch):
    monkeypatch.setenv("SYNCEDLYRICS_ENABLED", "true")
    calls = []

    def fake_one(source, artist, title, duration=None):
        calls.append(source)
        return None, "no_lyrics", None

    monkeypatch.setenv("LYRICS_SOURCE_GENIUS", "off")
    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        assert lyrics_resolver._syncedlyrics_search("Queen", "Bohemian Rhapsody") is None
    assert calls == ["musixmatch", "ytmusic", "netease", "megalobiz", "lrcmux"]


def test_syncedlyrics_cache_uses_tmp_not_home(monkeypatch, tmp_path):
    cache_root = tmp_path / "cache"
    monkeypatch.setenv("SYNCEDLYRICS_CACHE_DIR", str(cache_root))
    import syncedlyrics.providers.musixmatch as musixmatch_mod
    import syncedlyrics.utils as sl_utils

    lyrics_resolver._configure_syncedlyrics_cache()
    home_cache = sl_utils.Path.home() / ".cache" / "syncedlyrics"

    for get_cache_path in (sl_utils.get_cache_path, musixmatch_mod.get_cache_path):
        token_dir = get_cache_path("syncedlyrics", auto_create=True)
        assert token_dir == cache_root / "syncedlyrics"
        assert str(home_cache) not in str(token_dir)

    assert musixmatch_mod.get_cache_path is sl_utils.get_cache_path

    token_path = musixmatch_mod.get_cache_path("syncedlyrics", auto_create=True) / "musixmatch_token.json"
    token_path.write_text('{"token": "cached-token", "expiration_time": 9999999999}', encoding="utf-8")

    provider = musixmatch_mod.Musixmatch()
    provider._get_token()
    assert provider.token == "cached-token"


@pytest.mark.asyncio
async def test_lrclib_metadata_retries_with_primary_artist():
    full = []
    primary = []

    async def fake_search(query: str):
        if query.startswith("JAZZWRLD,"):
            return []
        if query.startswith("JAZZWRLD Ningikhonzele"):
            candidate = lrclib.TrackCandidate(
                id=37881637, title="Ningikhonzele", artist="JAZZWRLD", synced=True, duration=200
            )
            primary.append(query)
            text = "[00:01.00] Line one with enough lyrics\n[00:02.00] Line two here for validation"
            return [(candidate, text)]
        full.append(query)
        return []

    with patch.object(lrclib, "search_with_text", side_effect=fake_search):
        hit = await lyrics_resolver._search_lrclib_metadata(
            "JAZZWRLD, Thatohatsi & Thukuthela",
            "Ningikhonzele",
            200,
        )
    assert hit is not None
    assert hit.lrclib_id == 37881637
    assert primary and not full


# --- cascade ---


@pytest.mark.asyncio
async def test_resolve_lrclib_id_uses_cache_first():
    from app.services import cache_store

    key = make_track_key("Queen", "Bohemian Rhapsody", 354)
    lines = [LyricLine(time="0:05.00", text="Cached line with enough length")]
    await cache_store.save_lyrics(
        track_key=key,
        title="Bohemian Rhapsody",
        artist="Queen",
        lines=lines,
        synced=True,
        source="lrclib",
        lrclib_id=42,
    )
    with patch.object(lrclib, "get_track_cached", AsyncMock()) as get_track:
        resolved = await lyrics_resolver.resolve_for_lrclib_id(42)
    get_track.assert_not_awaited()
    assert resolved is not None
    assert resolved.lines[0].text.startswith("Cached")


@pytest.mark.asyncio
async def test_resolve_lrclib_id_falls_through_to_lyrica(monkeypatch):
    monkeypatch.delenv("LYRICA_API_URL", raising=False)
    empty_track = {**TRACK, "syncedLyrics": "", "plainLyrics": ""}
    lyrica_hit = lyrics_resolver.ResolvedLyrics(
        lines=lrclib.parse_synced(SYNCED_TEXT),
        synced=True,
        title="Bohemian Rhapsody",
        artist="Queen",
        source="lyrica",
        track_key=make_track_key("Queen", "Bohemian Rhapsody", 354),
    )
    report = lyrics_resolver.ResolveReport(lyrics=lyrica_hit, cache_negative=False)
    with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=empty_track)), \
         patch.object(lyrics_resolver, "_alternate_providers", AsyncMock(return_value=report)), \
         patch.object(lyrics_resolver, "persist_resolved", AsyncMock()) as persist:
        resolved = await lyrics_resolver.resolve_for_lrclib_id(42)
    assert resolved.source == "lyrica"
    persist.assert_awaited()


@pytest.mark.asyncio
async def test_resolve_metadata_lrclib_search_then_syncedlyrics(monkeypatch):
    monkeypatch.setenv("SYNCEDLYRICS_ENABLED", "true")
    sync_hit = lyrics_resolver.ResolvedLyrics(
        lines=lrclib.parse_synced(SYNCED_TEXT),
        synced=True,
        title="Bohemian Rhapsody",
        artist="Queen",
        source="musixmatch",
        track_key=make_track_key("Queen", "Bohemian Rhapsody", 354),
    )
    report = lyrics_resolver.ResolveReport(lyrics=sync_hit, cache_negative=False)
    with patch.object(lrclib, "search_with_text", AsyncMock(return_value=[])), \
         patch.object(lyrics_resolver, "_alternate_providers", AsyncMock(return_value=report)), \
         patch.object(lyrics_resolver, "persist_resolved", AsyncMock()):
        resolved = await lyrics_resolver.resolve_for_metadata(artist="Queen", title="Bohemian Rhapsody", duration=354)
    assert resolved is not None
    assert resolved.source == "musixmatch"


@pytest.mark.asyncio
async def test_persist_resolved_writes_layers():
    resolved = lyrics_resolver.ResolvedLyrics(
        lines=[LyricLine(time="0:01.00", text="Hello world with enough text")],
        synced=True,
        title="T",
        artist="A",
        source="lyrica",
        track_key=make_track_key("A", "T", None),
    )
    with patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()) as store:
        await lyrics_resolver.persist_resolved(resolved)
    store.assert_awaited_once()
    assert store.await_args.kwargs["source"] == "lyrica"
    assert store.await_args.kwargs["synced"] is True


@pytest.mark.asyncio
async def test_persist_resolved_stores_line_timestamps_as_synced():
    resolved = lyrics_resolver.ResolvedLyrics(
        lines=[
            LyricLine(time="0:01.00", text="Hello world with enough text"),
            LyricLine(time="0:04.00", text="Second timed line with enough text"),
        ],
        synced=False,
        title="T",
        artist="A",
        source="ytmusic",
        track_key=make_track_key("A", "T", None),
    )
    with patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()) as store:
        await lyrics_resolver.persist_resolved(resolved)
    kwargs = store.await_args.kwargs
    assert kwargs["synced"] is True
    assert "[00:01.00]" in kwargs["synced_lyrics"]
    assert kwargs["source"] == "ytmusic"


# --- health ---


def test_health_reports_lyrica_and_syncedlyrics(monkeypatch):
    monkeypatch.setenv("LYRICA_API_URL", "https://lyrica.test")
    monkeypatch.setenv("SYNCEDLYRICS_ENABLED", "true")
    body = client.get("/api/health").json()
    assert body["lyrica_configured"] is True
    assert body["syncedlyrics_available"] is True


def test_health_endpoint_route(monkeypatch):
    monkeypatch.delenv("LYRICA_API_URL", raising=False)
    body = client.get("/api/health").json()
    assert body["lyrica_configured"] is False

def test_a_song_that_says_sorry_is_not_a_placeholder():
    verse = "Hello from the other side\nI must have called a thousand times\nTo tell you I'm sorry for everything that I've done\n"
    assert not lyrics_resolver.is_placeholder_text(verse * 3)
    assert lyrics_resolver.is_placeholder_text("Sorry, we have no lyrics for this song yet. Please come back later.")
