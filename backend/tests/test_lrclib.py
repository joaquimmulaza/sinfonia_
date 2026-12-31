import httpx
import pytest

from app.services import lrclib

SYNCED = "[ar:Queen]\n[00:12.30] Is this the real life?\n[00:05.10] Intro line\n[01:02.5][02:10.00] Chorus\n[00:20.00]\n"

TRACK = {
    "id": 42, "trackName": "Bohemian Rhapsody", "artistName": "Queen", "albumName": "A Night at the Opera",
    "duration": 354.0, "instrumental": False, "plainLyrics": "Is this the real life?\nIs this just fantasy?",
    "syncedLyrics": SYNCED,
}


def use_transport(monkeypatch, handler):
    def factory():
        return httpx.AsyncClient(base_url="https://lrclib.test", transport=httpx.MockTransport(handler),
                                 headers={"User-Agent": lrclib.USER_AGENT})
    monkeypatch.setattr(lrclib, "make_client", factory)


def test_parse_synced_sorts_formats_and_skips_metadata():
    lines = lrclib.parse_synced(SYNCED)
    assert [(l.time, l.text) for l in lines] == [
        ("0:05.10", "Intro line"),
        ("0:12.30", "Is this the real life?"),
        ("1:02.50", "Chorus"),
        ("2:10.00", "Chorus"),
    ]


def test_parse_plain_has_no_times():
    lines = lrclib.parse_plain("a\n\n b \n")
    assert [(l.time, l.text) for l in lines] == [("", "a"), ("", "b")]


def test_lines_from_track_prefers_synced():
    lines, synced = lrclib.lines_from_track(TRACK)
    assert synced and lines[0].text == "Intro line"


def test_lines_from_track_falls_back_to_plain():
    lines, synced = lrclib.lines_from_track({**TRACK, "syncedLyrics": None})
    assert not synced and lines[1].text == "Is this just fantasy?"


@pytest.mark.asyncio
async def test_search_maps_filters_and_puts_synced_first(monkeypatch):
    seen = {}

    def handler(request):
        seen["path"] = request.url.path
        seen["q"] = request.url.params["q"]
        seen["ua"] = request.headers["user-agent"]
        return httpx.Response(200, json=[
            {**TRACK, "id": 1, "syncedLyrics": None},
            {**TRACK, "id": 2},
            {**TRACK, "id": 3, "instrumental": True},
            {**TRACK, "id": 4, "syncedLyrics": None, "plainLyrics": None},
        ])

    use_transport(monkeypatch, handler)
    result = await lrclib.search("  queen bohemian ")

    assert seen == {"path": "/api/search", "q": "queen bohemian", "ua": lrclib.USER_AGENT}
    assert [(c.id, c.synced) for c in result] == [(2, True), (1, False)]
    assert result[0].title == "Bohemian Rhapsody" and result[0].artist == "Queen"


@pytest.mark.asyncio
async def test_search_with_text_returns_the_lyrics_text(monkeypatch):
    use_transport(monkeypatch, lambda r: httpx.Response(200, json=[
        {**TRACK, "id": 1, "syncedLyrics": None, "plainLyrics": "Plain words"},
        {**TRACK, "id": 2},
    ]))
    result = await lrclib.search_with_text("queen")
    assert [(c.id, text) for c, text in result] == [(2, TRACK["plainLyrics"]), (1, "Plain words")]


@pytest.mark.asyncio
async def test_search_empty_query_makes_no_request(monkeypatch):
    def handler(request):
        raise AssertionError("no request expected")

    use_transport(monkeypatch, handler)
    assert await lrclib.search("   ") == []


@pytest.mark.asyncio
async def test_search_error_raises_service_error(monkeypatch):
    use_transport(monkeypatch, lambda r: httpx.Response(503))
    with pytest.raises(lrclib.LyricsServiceError):
        await lrclib.search("queen")


@pytest.mark.asyncio
async def test_search_honours_short_retry_after(monkeypatch):
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(429, headers={"Retry-After": "0"})
        return httpx.Response(200, json=[TRACK])

    use_transport(monkeypatch, handler)
    result = await lrclib.search("queen")
    assert calls["n"] == 2
    assert result[0].id == 42


@pytest.mark.asyncio
async def test_get_track_returns_none_on_404(monkeypatch):
    use_transport(monkeypatch, lambda r: httpx.Response(404, json={"name": "TrackNotFound"}))
    assert await lrclib.get_track(9) is None


@pytest.mark.asyncio
async def test_get_track_returns_track(monkeypatch):
    def handler(request):
        assert request.url.path == "/api/get/42"
        return httpx.Response(200, json=TRACK)

    use_transport(monkeypatch, handler)
    assert (await lrclib.get_track(42))["trackName"] == "Bohemian Rhapsody"


def test_parse_synced_strips_word_level_timestamps():
    lines = lrclib.parse_synced("[00:01.00] <00:01.00> Hello <00:01.50> world")
    assert lines[0].text == "Hello world"
