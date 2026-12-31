from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import TrackCandidate
from app.services import lrclib, musicbrainz, search_cache, song_search
from app.services.search_normalize import normalize_query, structured_guesses
from app.services.search_rank import rank_candidates

client = TestClient(app)


def test_normalize_keeps_original_and_does_not_strip_version_words():
    parsed = normalize_query("  Letra de Tití Me Preguntó live  ")
    assert parsed.display == "Letra de Tití Me Preguntó live"
    assert parsed.original.startswith("  Letra")
    assert "live" in parsed.cleaned.casefold()
    assert "letra" not in parsed.cleaned.casefold()
    assert "titi me pregunto live" in parsed.key
    assert "live" in parsed.asked_versions


def test_normalize_strips_emoji_only_on_the_auxiliary_query():
    parsed = normalize_query("🎵 Blinding Lights")
    assert parsed.display == "🎵 Blinding Lights"
    assert parsed.cleaned == "Blinding Lights"


def test_normalize_feat_and_curly_apostrophe():
    parsed = normalize_query("Daft Punk feat. Pharrell — Get Lucky")
    assert "feat" in parsed.cleaned.casefold()
    assert "pharrell" in parsed.cleaned.casefold()
    curled = normalize_query("Don’t Stop")
    assert "don" in curled.key


def test_normalize_japanese_korean_keep_script():
    parsed = normalize_query("아이유 좋은 날")
    assert "아이유" in parsed.cleaned
    assert "좋은" in parsed.key
    alias = normalize_query("IU Good Day")
    assert alias.alias
    assert "아이유" in alias.alias or "좋은" in alias.alias


def test_ranking_prefers_original_over_unasked_remix():
    remix = TrackCandidate(id=1, title="Get Lucky (Daft Punk Remix)", artist="Daft Punk", duration=633, synced=True)
    original = TrackCandidate(id=2, title="Get Lucky", artist="Daft Punk", duration=369, synced=True)
    ranked = rank_candidates([remix, original], "Daft Punk Get Lucky", set())
    assert ranked[0].id == 2


def test_ranking_boosts_live_when_asked():
    studio = TrackCandidate(id=1, title="Come As You Are", artist="Nirvana", duration=219, synced=True)
    live = TrackCandidate(id=2, title="Come As You Are (Live)", artist="Nirvana", duration=220, synced=True)
    ranked = rank_candidates([studio, live], "Nirvana Come As You Are live", {"live"})
    assert ranked[0].id == 2


def test_ranking_prefers_named_artist_over_cover_with_artist_in_title():
    cover = TrackCandidate(id=1, title="First Love - Utada Hikaru", artist="Chút Chít", duration=255, synced=True)
    original = TrackCandidate(id=2, title="First Love", artist="Hikaru Utada", duration=257, synced=True)
    ranked = rank_candidates([cover, original], "Utada Hikaru First Love", set())
    assert ranked[0].id == 2


def test_two_token_title_is_not_split_into_a_fake_artist():
    assert structured_guesses("Blinding Lights") == []
    parsed = normalize_query("letra de Blinding Lights")
    assert parsed.cleaned == "Blinding Lights"
    assert parsed.artist_guess == ""
    assert parsed.display == "letra de Blinding Lights"


def test_versioned_three_token_query_keeps_live_on_the_title():
    guesses = structured_guesses("Johnny Cash Hurt live")
    assert guesses[0] == ("Johnny Cash", "Hurt live")
    assert "live" in guesses[0][1]


def test_ranking_penalizes_channel_names_that_repeat_the_title():
    junk = TrackCandidate(id=1, title="Blinding Lights", artist="Svniivan, Blaikz & Micano - Blinding Lights", duration=200, synced=True)
    original = TrackCandidate(id=2, title="Blinding Lights", artist="The Weeknd", duration=200, synced=True)
    ranked = rank_candidates([junk, original], "The Weeknd Blinding Lights", set())
    assert ranked[0].id == 2


def test_ranking_uses_musicbrainz_artist_hint_for_title_only_queries():
    cover = TrackCandidate(id=1, title="Blinding Lights", artist="Teddy Swims", duration=215, synced=True)
    original = TrackCandidate(id=2, title="Blinding Lights", artist="The Weeknd", duration=200, synced=True)
    ranked = rank_candidates([cover, original], "Blinding Lights", set(), artist_hint="The Weeknd", expected_duration=200)
    assert ranked[0].id == 2


def test_ranking_keeps_metadata_only_below_tracks_with_lyrics():
    bare = TrackCandidate(id=1, title="Muxima", artist="Os Kiezos", has_lyrics=False, synced=False)
    lyric = TrackCandidate(id=2, title="Muxima", artist="Os Kiezos", has_lyrics=True, synced=True)
    ranked = rank_candidates([bare, lyric], "Os Kiezos Muxima", set())
    assert ranked[0].id == 2
    assert ranked[1].has_lyrics is False


@pytest.mark.asyncio
async def test_search_catalog_keeps_tracks_without_lyrics(monkeypatch):
    def handler(request):
        return httpx.Response(200, json=[
            {"id": 9, "trackName": "Muxima", "artistName": "Os Kiezos", "instrumental": False,
             "plainLyrics": None, "syncedLyrics": None, "duration": 200},
        ])

    def factory():
        return httpx.AsyncClient(base_url="https://lrclib.test", transport=httpx.MockTransport(handler),
                                 headers={"User-Agent": lrclib.USER_AGENT})

    monkeypatch.setattr(lrclib, "make_client", factory)
    lrclib.reset_catalog_client()
    kept = await lrclib.search_catalog("Muxima")
    hidden = await lrclib.search("Muxima")
    assert [c.id for c in kept] == [9]
    assert kept[0].has_lyrics is False
    assert hidden == []


@pytest.mark.asyncio
async def test_search_songs_does_not_emit_no_lyrics_at_search_time():
    bare = TrackCandidate(id=9, title="Muxima", artist="Os Kiezos", has_lyrics=False)
    with patch.object(lrclib, "search_catalog", AsyncMock(return_value=[bare])):
        outcome = await song_search.search_songs("Os Kiezos Muxima")
    assert outcome.candidates
    assert outcome.status != "no_lyrics"
    assert outcome.message != song_search.MSG_NO_LYRICS


@pytest.mark.asyncio
async def test_provider_error_is_not_cached_as_not_found():
    with patch.object(lrclib, "search_catalog", AsyncMock(side_effect=lrclib.LyricsServiceError("rate limited"))):
        with pytest.raises(lrclib.LyricsServiceError):
            await song_search.search_songs("queen bohemian")
    cached = await search_cache.lookup(normalize_query("queen bohemian").key)
    assert cached is None


@pytest.mark.asyncio
async def test_empty_search_is_not_found_and_short_negative_cache():
    with patch.object(lrclib, "search_catalog", AsyncMock(return_value=[])):
        outcome = await song_search.search_songs("zzzz unknown track xyz")
    assert outcome.status == "not_found"
    assert outcome.message == song_search.MSG_NOT_FOUND
    cached = await search_cache.lookup(normalize_query("zzzz unknown track xyz").key)
    assert cached and cached.get("miss") is True


def test_search_flag_off_uses_legacy_lrclib_search(monkeypatch):
    monkeypatch.setenv("SEARCH_QUALITY_V2", "0")
    candidate = TrackCandidate(id=42, title="Bohemian Rhapsody", artist="Queen", synced=True)
    with patch.object(lrclib, "search", AsyncMock(return_value=[candidate])) as legacy, \
         patch.object(lrclib, "search_catalog", AsyncMock()) as catalog:
        response = client.get("/api/search", params={"q": "queen"})
    assert response.status_code == 200
    assert response.json()["candidates"][0]["id"] == 42
    legacy.assert_awaited()
    catalog.assert_not_awaited()


def test_search_cache_key_is_versioned_away_from_stale_hits():
    assert search_cache.cache_key("zzqxq nonexistent song 999").startswith("sinfonia:q:v2:")
    assert musicbrainz._cache_key("zzqxq nonexistent song 999").startswith("sinfonia:mb:v2:")


@pytest.mark.asyncio
async def test_musicbrainz_ignores_a_cached_hit_that_no_longer_matches(monkeypatch):
    monkeypatch.setenv("SEARCH_METADATA_MUSICBRAINZ", "1")
    stale = {"title": "Nonexistent", "artist": "Living Sacrifice", "duration": 285.9, "album": None}

    async def fake_get(key):
        return stale

    class FakeResponse:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {"recordings": []}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def get(self, *args, **kwargs):
            return FakeResponse()

    with patch.object(musicbrainz.redis_cache, "get_json", fake_get), \
         patch.object(musicbrainz.httpx, "AsyncClient", FakeClient):
        meta, used, err = await musicbrainz.lookup("zzqxq nonexistent song 999")
    assert meta is None
    assert used == 1
    assert err is None


def test_musicbrainz_rejects_a_partial_title_overlap():
    assert musicbrainz.recording_matches_query("Os Kiezos Muxima", "Muxima", "Os Kiezos")
    assert musicbrainz.recording_matches_query("Blinding Lights", "Blinding Lights", "The Weeknd")
    assert not musicbrainz.recording_matches_query(
        "zzqxq nonexistent song 999", "Nonexistent", "Living Sacrifice"
    )
    assert not musicbrainz.recording_matches_query("Slow J Carta", "Slow Train", "Magna Carta")
    assert not musicbrainz.recording_matches_query("Dino d Santiago Pensa", "Pensa", "Guilherme & Santiago")


@pytest.mark.asyncio
async def test_musicbrainz_kill_switch(monkeypatch):
    monkeypatch.setenv("SEARCH_METADATA_MUSICBRAINZ", "0")
    assert musicbrainz.enabled() is False
    meta, used, err = await musicbrainz.lookup("Blinding Lights")
    assert meta is None and used == 0 and err is None


@pytest.mark.asyncio
async def test_metadata_provider_failure_is_not_found_when_lrclib_answered(monkeypatch):
    monkeypatch.setenv("SEARCH_METADATA_MUSICBRAINZ", "1")
    with patch.object(lrclib, "search_catalog", AsyncMock(return_value=[])), \
         patch.object(musicbrainz, "lookup", AsyncMock(return_value=(None, 1, "unavailable"))):
        outcome = await song_search.search_songs("Os Kiezos Muxima")
    assert outcome.status == "not_found"
    assert outcome.message == song_search.MSG_NOT_FOUND
    assert outcome.failure_type == "not_found"
    assert outcome.status != "unavailable"
    cached = await search_cache.lookup(normalize_query("Os Kiezos Muxima").key)
    assert cached and cached.get("miss") is True


@pytest.mark.asyncio
async def test_musicbrainz_is_not_called_when_lrclib_returned_candidates(monkeypatch):
    monkeypatch.setenv("SEARCH_METADATA_MUSICBRAINZ", "1")
    hit = TrackCandidate(id=7, title="Blinding Lights", artist="The Weeknd", synced=True)
    lookup = AsyncMock(return_value=(None, 1, "unavailable"))
    with patch.object(lrclib, "search_catalog", AsyncMock(return_value=[hit])), \
         patch.object(musicbrainz, "lookup", lookup):
        outcome = await song_search.search_songs("The Weeknd Blinding Lights")
    assert outcome.candidates
    lookup.assert_not_awaited()


def test_quality_search_stays_off_in_production_until_enabled(monkeypatch):
    monkeypatch.delenv("SEARCH_QUALITY_V2", raising=False)
    monkeypatch.setenv("VERCEL_ENV", "production")
    assert song_search.quality_search_enabled() is False
    monkeypatch.setenv("VERCEL_ENV", "preview")
    assert song_search.quality_search_enabled() is True


def test_musicbrainz_defaults_off_and_uses_a_contact_user_agent(monkeypatch):
    monkeypatch.delenv("SEARCH_METADATA_MUSICBRAINZ", raising=False)
    assert musicbrainz.enabled() is False
    assert musicbrainz.TIMEOUT_SECONDS == 1.5
    assert musicbrainz.USER_AGENT.startswith("Sinfonia/")
    assert "(" in musicbrainz.USER_AGENT and ")" in musicbrainz.USER_AGENT


@pytest.mark.asyncio
async def test_musicbrainz_503_is_not_retried(monkeypatch):
    monkeypatch.setenv("SEARCH_METADATA_MUSICBRAINZ", "1")
    calls = {"n": 0}

    class FakeResponse:
        status_code = 503
        headers = {}

        def raise_for_status(self):
            raise AssertionError("503 must not be raised after a silent retry")

        def json(self):
            return {}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            assert kwargs.get("timeout") == 1.5

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def get(self, *args, **kwargs):
            calls["n"] += 1
            return FakeResponse()

    with patch.object(musicbrainz.httpx, "AsyncClient", FakeClient), \
         patch.object(musicbrainz.redis_cache, "get_json", AsyncMock(return_value=None)):
        meta, used, err = await musicbrainz.lookup("Os Kiezos Muxima")
    assert meta is None
    assert used == 1
    assert err == "unavailable"
    assert calls["n"] == 1


@pytest.mark.asyncio
async def test_title_only_covers_are_ambiguous_not_a_wrong_auto_pick():
    covers = [
        TrackCandidate(id=1, title="Blinding Lights", artist="Teddy Swims", duration=215, synced=True),
        TrackCandidate(id=2, title="Blinding Lights", artist="The Weeknd", duration=261, synced=True),
        TrackCandidate(id=3, title="Blinding Lights", artist="Saint Asonia", duration=183, synced=True),
    ]
    with patch.object(lrclib, "search_catalog", AsyncMock(return_value=covers)):
        outcome = await song_search.search_songs("letra de Blinding Lights")
    assert outcome.status == "ambiguous"
    assert outcome.message == song_search.MSG_AMBIGUOUS
    assert outcome.query == "letra de Blinding Lights"
    assert {c.artist for c in outcome.candidates} >= {"The Weeknd", "Teddy Swims"}


def test_corpus_matcher_accepts_known_aliases():
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "scripts" / "lyrics_corpus" / "measure_search.py"
    spec = importlib.util.spec_from_file_location("measure_search", path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(module)

    iu = {"title": "좋은 날", "artist": "아이유"}
    romanized = {"title": "Good day (좋은 날)", "artist": "IU"}
    assert not module.candidate_matches_legacy(romanized, iu)
    assert module.candidate_matches(romanized, iu)
    assert module.candidate_matches({"title": "Good Day", "artist": "IU"}, {"title": "좋은 날", "artist": "IU"})
    assert module.candidate_matches(
        {"title": "How You Like That", "artist": "블랙핑크 (BLΛƆKPIИK)"},
        {"title": "How You Like That", "artist": "BLACKPINK"},
    )
    jay = {"title": "Empire State of Mind", "artist": "JAY Z"}
    expected_jay = {"title": "Empire State of Mind", "artist": "Jay-Z"}
    assert not module.candidate_matches_legacy(jay, expected_jay)
    assert module.candidate_matches(jay, expected_jay)


@pytest.mark.asyncio
async def test_confirm_pick_caches_explicit_choice():
    await song_search.confirm_pick("queen bohemian", 42, title="Bohemian Rhapsody", artist="Queen", duration=354)
    cached = await search_cache.lookup(normalize_query("queen bohemian").key)
    assert cached and cached.get("track_id") == 42
