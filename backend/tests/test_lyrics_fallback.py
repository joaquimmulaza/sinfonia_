"""Sequential alternative lyric sources: order, kill switch, timeout, 429, duration."""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from app import lyrics_resolver
from app.services import lrclib
from app.services.track_key import make_track_key

SYNCED_OK = "[00:01.00] Bohemian Rhapsody opening line\n[00:12.00] Another valid synced line here"
SYNCED_TOO_LATE = "[00:01.00] Opening line with enough text\n[09:40.00] This stamp is past the song"
PLAIN = "Bohemian Rhapsody plain opening line\nSecond line with enough lyrics text"
EMPTY_TRACK = {
    "id": 42,
    "trackName": "Bohemian Rhapsody",
    "artistName": "Queen",
    "duration": 354,
    "syncedLyrics": "",
    "plainLyrics": "",
}


@pytest.fixture(autouse=True)
def reset_source_state(monkeypatch):
    lyrics_resolver._SOURCE_COOLDOWN_UNTIL.clear()
    monkeypatch.setenv("SYNCEDLYRICS_ENABLED", "true")
    monkeypatch.setenv("LYRICS_SOURCE_MUSIXMATCH", "on")
    monkeypatch.setenv("LYRICS_SOURCE_YTMUSIC", "on")
    monkeypatch.setenv("LYRICS_SOURCE_NETEASE", "on")
    monkeypatch.setenv("LYRICS_SOURCE_MEGALOBIZ", "on")
    monkeypatch.setenv("LYRICS_SOURCE_LRCMUX", "on")
    monkeypatch.setenv("LYRICS_SOURCE_GENIUS", "off")
    monkeypatch.delenv("LYRICS_SOURCE_ORDER", raising=False)
    monkeypatch.setenv("LYRICS_SOURCE_TIMEOUT_SECONDS", "4")
    monkeypatch.delenv("LYRICA_API_URL", raising=False)
    yield
    lyrics_resolver._SOURCE_COOLDOWN_UNTIL.clear()


def test_duration_validation_rejects_mismatched_lyrics():
    lines = lrclib.parse_synced(SYNCED_TOO_LATE)
    assert lyrics_resolver.duration_timestamps_plausible(lines, 180) is False
    assert lyrics_resolver.is_valid_synced_result(lines, synced=True, duration=180) is False
    ok = lrclib.parse_synced(SYNCED_OK)
    assert lyrics_resolver.is_valid_synced_result(ok, synced=True, duration=354) is True


@pytest.mark.asyncio
async def test_fallback_order_and_stop_at_first_valid(monkeypatch):
    calls = []

    def fake_one(source, artist, title, duration=None):
        calls.append(source)
        if source == "musixmatch":
            return None, "no_lyrics", None
        if source == "ytmusic":
            return None, "no_lyrics", None
        if source == "netease":
            return SYNCED_OK, "found", None
        raise AssertionError(f"{source} should not run after NetEase found lyrics")

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=True
        )
    assert calls == ["musixmatch", "ytmusic", "netease"]
    assert report.lyrics is not None
    assert report.lyrics.source == "netease"
    assert report.lyrics.has_timestamps is True


@pytest.mark.asyncio
async def test_kill_switch_off_skips_source(monkeypatch):
    monkeypatch.setenv("LYRICS_SOURCE_MUSIXMATCH", "off")
    calls = []

    def fake_one(source, artist, title, duration=None):
        calls.append(source)
        return SYNCED_OK, "found", None

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=True
        )
    assert "musixmatch" not in calls
    assert calls[0] == "ytmusic"
    assert report.lyrics.source == "ytmusic"
    skipped = [a for a in report.attempts if a.source == "musixmatch"]
    assert skipped and skipped[0].outcome == lyrics_resolver.OUTCOME_SKIPPED


@pytest.mark.asyncio
async def test_timeout_goes_to_next_source_and_is_not_a_miss():
    calls = []

    async def fake_wait(awaitable, timeout):
        # Time out Musixmatch only; later sources run normally.
        if not calls:
            calls.append("musixmatch")
            if asyncio.iscoroutine(awaitable):
                awaitable.close()
            raise asyncio.TimeoutError()
        return await awaitable

    def fake_one(source, artist, title, duration=None):
        calls.append(source)
        if source == "netease":
            return SYNCED_OK, "found", None
        return None, "no_lyrics", None

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one), \
         patch("asyncio.wait_for", side_effect=fake_wait):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=True
        )
    assert report.lyrics is not None
    assert report.lyrics.source == "netease"
    assert report.attempts[0].outcome == lyrics_resolver.OUTCOME_TIMEOUT
    assert report.cache_negative is False


@pytest.mark.asyncio
async def test_timeout_on_every_source_is_transient_not_cached():
    async def boom(awaitable, timeout):
        if asyncio.iscoroutine(awaitable):
            awaitable.close()
        raise asyncio.TimeoutError()

    with patch("asyncio.wait_for", side_effect=boom):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=True
        )
    assert report.lyrics is None
    assert report.transient_failure is True
    assert report.cache_negative is False
    timed_out = [a for a in report.attempts if a.source != "genius"]
    assert timed_out
    assert all(a.outcome == lyrics_resolver.OUTCOME_TIMEOUT for a in timed_out)
    genius = [a for a in report.attempts if a.source == "genius"]
    assert genius and genius[0].outcome == lyrics_resolver.OUTCOME_SKIPPED


@pytest.mark.asyncio
async def test_429_is_honoured_and_next_source_runs():
    calls = []

    def fake_one(source, artist, title, duration=None):
        calls.append(source)
        if source == "musixmatch":
            lyrics_resolver._mark_rate_limited("musixmatch", 30)
            return None, "rate_limited", 30.0
        return SYNCED_OK, "found", None

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=True
        )
    assert calls == ["musixmatch", "ytmusic"]
    assert report.attempts[0].outcome == lyrics_resolver.OUTCOME_RATE_LIMITED
    assert report.attempts[0].retry_after == 30.0
    assert report.lyrics.source == "ytmusic"
    assert lyrics_resolver._source_cooling_down("musixmatch") is not None


@pytest.mark.asyncio
async def test_duration_mismatch_from_source_is_rejected_and_next_runs():
    def fake_one(source, artist, title, duration=None):
        if source == "musixmatch":
            return SYNCED_TOO_LATE, "found", None
        if source == "ytmusic":
            return SYNCED_OK, "found", None
        return None, "no_lyrics", None

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 180, require_synced=True
        )
    assert report.lyrics is not None
    assert report.lyrics.source == "ytmusic"


@pytest.mark.asyncio
async def test_lrclib_synced_never_calls_fallbacks():
    track = {
        **EMPTY_TRACK,
        "syncedLyrics": SYNCED_OK,
        "plainLyrics": "plain",
    }
    with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=track)), \
         patch.object(lyrics_resolver, "_alternate_providers", AsyncMock()) as alt, \
         patch.object(lyrics_resolver, "persist_resolved", AsyncMock()):
        resolved = await lyrics_resolver.resolve_for_lrclib_id(42)
    alt.assert_not_awaited()
    assert resolved.source == "lrclib"
    assert resolved.synced is True


@pytest.mark.asyncio
async def test_resolve_falls_back_when_lrclib_has_no_lyrics():
    hit = lyrics_resolver.ResolvedLyrics(
        lines=lrclib.parse_synced(SYNCED_OK),
        synced=True,
        title="Bohemian Rhapsody",
        artist="Queen",
        source="musixmatch",
        track_key=make_track_key("Queen", "Bohemian Rhapsody", 354),
    )
    report = lyrics_resolver.ResolveReport(lyrics=hit, cache_negative=False)
    with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=EMPTY_TRACK)), \
         patch.object(lyrics_resolver, "_alternate_providers", AsyncMock(return_value=report)), \
         patch.object(lyrics_resolver, "persist_resolved", AsyncMock()) as persist:
        resolved = await lyrics_resolver.resolve_for_lrclib_id(42)
    assert resolved.source == "musixmatch"
    persist.assert_awaited()


@pytest.mark.asyncio
async def test_resolve_transient_failure_raises_instead_of_not_found():
    report = lyrics_resolver.ResolveReport(transient_failure=True, cache_negative=False)
    with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=EMPTY_TRACK)), \
         patch.object(lyrics_resolver, "_alternate_providers", AsyncMock(return_value=report)):
        with pytest.raises(lyrics_resolver.LyricsTransientError):
            await lyrics_resolver.resolve_for_lrclib_id(42)


def test_musixmatch_dummy_token_is_error_not_no_lyrics(monkeypatch, tmp_path):
    monkeypatch.setenv("SYNCEDLYRICS_CACHE_DIR", str(tmp_path))

    class DummyProvider:
        token = None
        session = type("S", (), {"headers": {}, "request": None})()

        def _get_token(self):
            self.token = "0" * 56

        def get_lrc(self, search_term):
            raise AssertionError("blocked Musixmatch must not search")

    monkeypatch.setattr(lyrics_resolver, "_make_provider", lambda source: DummyProvider())
    monkeypatch.setattr(lyrics_resolver, "_configure_syncedlyrics_cache", lambda: None)
    text, outcome, retry = lyrics_resolver._syncedlyrics_search_one("musixmatch", "Queen", "Bohemian Rhapsody")
    assert text is None
    assert outcome == lyrics_resolver.OUTCOME_ERROR
    assert retry is None


@pytest.mark.asyncio
async def test_plain_lrclib_kept_when_no_synced_fallback():
    track = {**EMPTY_TRACK, "plainLyrics": PLAIN}
    report = lyrics_resolver.ResolveReport()
    with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=track)), \
         patch.object(lyrics_resolver, "_alternate_providers", AsyncMock(return_value=report)), \
         patch.object(lyrics_resolver, "persist_resolved", AsyncMock()):
        resolved = await lyrics_resolver.resolve_for_lrclib_id(42)
    assert resolved.source == "lrclib"
    assert resolved.synced is False
    assert resolved.lines


def test_default_fallback_order():
    assert lyrics_resolver.FALLBACK_SOURCES == (
        "musixmatch",
        "ytmusic",
        "netease",
        "megalobiz",
        "lrcmux",
        "genius",
    )
    assert lyrics_resolver.fallback_source_order() == lyrics_resolver.FALLBACK_SOURCES


def test_genius_defaults_off_and_other_sources_default_on(monkeypatch):
    monkeypatch.delenv("LYRICS_SOURCE_GENIUS", raising=False)
    monkeypatch.delenv("LYRICS_SOURCE_YTMUSIC", raising=False)
    monkeypatch.delenv("LYRICS_SOURCE_LRCMUX", raising=False)
    assert lyrics_resolver.source_enabled("genius") is False
    assert lyrics_resolver.source_enabled("ytmusic") is True
    assert lyrics_resolver.source_enabled("lrcmux") is True


def test_source_order_can_be_overridden(monkeypatch):
    monkeypatch.setenv("LYRICS_SOURCE_ORDER", "lrcmux, ytmusic, musixmatch")
    assert lyrics_resolver.fallback_source_order() == ("lrcmux", "ytmusic", "musixmatch")


@pytest.mark.asyncio
async def test_genius_is_skipped_while_looking_for_synced_lyrics(monkeypatch):
    monkeypatch.setenv("LYRICS_SOURCE_GENIUS", "on")
    calls = []

    def fake_one(source, artist, title, duration=None):
        calls.append(source)
        return None, "no_lyrics", None

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=True
        )
    assert "genius" not in calls
    skipped = [a for a in report.attempts if a.source == "genius"]
    assert skipped and skipped[0].outcome == lyrics_resolver.OUTCOME_SKIPPED


@pytest.mark.asyncio
async def test_genius_plain_fallback_runs_only_when_enabled(monkeypatch):
    monkeypatch.setenv("LYRICS_SOURCE_GENIUS", "on")
    monkeypatch.setenv("LYRICS_SOURCE_MUSIXMATCH", "off")
    monkeypatch.setenv("LYRICS_SOURCE_YTMUSIC", "off")
    monkeypatch.setenv("LYRICS_SOURCE_NETEASE", "off")
    monkeypatch.setenv("LYRICS_SOURCE_MEGALOBIZ", "off")
    monkeypatch.setenv("LYRICS_SOURCE_LRCMUX", "off")

    def fake_one(source, artist, title, duration=None):
        assert source == "genius"
        return PLAIN, "found", None

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        report = await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=False
        )
    assert report.lyrics is not None
    assert report.lyrics.source == "genius"
    assert report.lyrics.synced is False


@pytest.mark.asyncio
async def test_ytmusic_kill_switch_skips_source(monkeypatch):
    monkeypatch.setenv("LYRICS_SOURCE_YTMUSIC", "off")
    calls = []

    def fake_one(source, artist, title, duration=None):
        calls.append(source)
        return None, "no_lyrics", None

    with patch.object(lyrics_resolver, "_fetch_source_one", side_effect=fake_one):
        await lyrics_resolver._try_fallback_sources(
            "Queen", "Bohemian Rhapsody", 354, require_synced=True
        )
    assert "ytmusic" not in calls


def test_lrcmux_json_becomes_line_synced_lrc():
    from app.services.lyrics_extra import lrcmux_json_to_text

    text = lrcmux_json_to_text(
        {
            "meta": {"level": "word"},
            "lines": [
                {"text": "Is this the real life?", "start": 280, "words": [{"text": "Is", "start": 280, "end": 550}]},
                {"text": "Is this just fantasy?", "start": 7330},
            ],
        }
    )
    assert text is not None
    assert text.startswith("[00:00.28]")
    assert "[00:07.33] Is this just fantasy?" in text


def test_lrcmux_429_is_rate_limited(monkeypatch):
    from app.services import lyrics_extra

    class FakeResponse:
        status_code = 429
        headers = {"Retry-After": "7"}

        def json(self):
            return {}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            assert kwargs["headers"]["User-Agent"]

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, url, params=None):
            assert "api.lrcmux.dev" in url
            return FakeResponse()

    monkeypatch.setattr(lyrics_extra.httpx, "Client", FakeClient)
    text, outcome, retry = lyrics_extra.fetch_lrcmux("Queen", "Bohemian Rhapsody")
    assert text is None
    assert outcome == "rate_limited"
    assert retry == 7.0


def test_ytmusic_accepts_unique_title_when_artist_script_differs(monkeypatch):
    from app.services import lyrics_extra

    class Line:
        def __init__(self, text, start_time):
            self.text = text
            self.start_time = start_time

    class FakeYT:
        def search(self, query, filter=None, limit=5):
            return [
                {"videoId": "iu1", "title": "Good day (좋은 날)", "artists": [{"name": "IU"}]},
                {"videoId": "other", "title": "좋은 날 Fine Day", "artists": [{"name": "Jung Joonil"}]},
            ]

        def get_watch_playlist(self, videoId=None):
            assert videoId == "iu1"
            return {"lyrics": "MPLYt_iu"}

        def get_lyrics(self, browseId=None, timestamps=False):
            return {
                "hasTimestamps": True,
                "lyrics": [
                    Line("어쩜 이렇게 하늘은", 16100),
                    Line("오늘따라 왜", 23370),
                ],
            }

    monkeypatch.setattr(lyrics_extra, "_ytmusic_client", lambda: FakeYT())
    text, outcome, retry = lyrics_extra.fetch_ytmusic("아이유", "좋은 날")
    assert outcome == "found"
    assert retry is None
    assert "좋은" in text or "하늘은" in text


def test_ytmusic_timed_lines_become_lrc(monkeypatch):
    from app.services import lyrics_extra

    class Line:
        def __init__(self, text, start_time):
            self.text = text
            self.start_time = start_time

    class FakeYT:
        def search(self, query, filter=None, limit=5):
            return [{"videoId": "abc", "title": "Bohemian Rhapsody", "artists": [{"name": "Queen"}]}]

        def get_watch_playlist(self, videoId=None):
            return {"lyrics": "MPLYt_test"}

        def get_lyrics(self, browseId=None, timestamps=False):
            return {
                "hasTimestamps": True,
                "lyrics": [
                    Line("Is this the real life?", 280),
                    Line("Is this just fantasy?", 7330),
                ],
            }

    monkeypatch.setattr(lyrics_extra, "_ytmusic_client", lambda: FakeYT())
    text, outcome, retry = lyrics_extra.fetch_ytmusic("Queen", "Bohemian Rhapsody")
    assert outcome == "found"
    assert retry is None
    assert "[00:00.28] Is this the real life?" in text
    assert "[00:07.33] Is this just fantasy?" in text
