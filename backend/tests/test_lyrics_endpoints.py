from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient

from app.main import app
from app.models import AnalysisResponse, LyricLine, Meaning, SongIdentification, TrackCandidate
from app.services import links, lrclib

client = TestClient(app)

CANDIDATES = [TrackCandidate(id=42, title="Bohemian Rhapsody", artist="Queen", synced=True)]
MEANING = Meaning(sentiment="Dramatic", emoji="🎭", summary="s", context="c", metaphors=[])
TRACK = {"id": 42, "trackName": "Bohemian Rhapsody", "artistName": "Queen",
         "syncedLyrics": "[00:05.00] Is this the real life?\n[00:09.00] Is this just fantasy?"}


# --- /api/search ---

def test_search_returns_candidates_with_cache_header():
    with patch.object(lrclib, "search_catalog", AsyncMock(return_value=CANDIDATES)) as search:
        response = client.get("/api/search", params={"q": " bohemian "})
    assert response.status_code == 200
    assert response.json()["candidates"][0]["id"] == 42
    assert response.json()["query"] == "bohemian"
    assert "s-maxage" in response.headers["cache-control"]
    search.assert_awaited()


def test_search_requires_a_query():
    assert client.get("/api/search", params={"q": "a"}).status_code == 422


def test_search_lyrics_service_down_returns_502():
    with patch.object(lrclib, "search_catalog", AsyncMock(side_effect=lrclib.LyricsServiceError("search failed"))):
        response = client.get("/api/search", params={"q": "queen"})
    assert response.status_code == 502
    assert response.headers.get("x-search-failure") is None


# --- /api/resolve-link ---

def test_resolve_link_searches_the_title():
    with patch.object(links, "fetch_title", AsyncMock(return_value=("Bohemian Rhapsody (Official Video)", "Queen Official"))), \
         patch.object(lrclib, "search", AsyncMock(return_value=CANDIDATES)) as search:
        response = client.post("/api/resolve-link", json={"url": "https://youtu.be/fJ9rUzIMcZQ"})
    assert response.status_code == 200
    assert response.json()["query"] == "Queen Bohemian Rhapsody"
    search.assert_awaited_once_with("Queen Bohemian Rhapsody")


def test_resolve_link_rejects_other_sites():
    with patch.object(links, "fetch_title", AsyncMock()) as fetch:
        response = client.post("/api/resolve-link", json={"url": "https://example.com/song"})
    assert response.status_code == 422
    fetch.assert_not_awaited()


def test_resolve_link_unreadable_link():
    with patch.object(links, "fetch_title", AsyncMock(side_effect=links.LinkLookupError())):
        response = client.post("/api/resolve-link", json={"url": "https://youtu.be/fJ9rUzIMcZQ"})
    assert response.status_code == 422


# --- /api/identify ---

QUEEN_TEXT = "Is this the real life? Is this just fantasy? Caught in a landslide, no escape from reality"
HEARD = "is this the real life is this just fantasy"
WITH_TEXT = [(CANDIDATES[0], QUEEN_TEXT)]


def recognised(title="Bohemian Rhapsody", artist="Queen", heard=HEARD):
    return SongIdentification(heard_lyrics=heard, recognized=True, title=title, artist=artist)


def test_identify_recognized_song_searches_lyrics():
    with patch("app.main.identify_song", return_value=recognised()), \
         patch.object(lrclib, "search_with_text", AsyncMock(return_value=WITH_TEXT)) as search:
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    body = response.json()
    assert response.status_code == 200
    assert body["recognized"] is True
    assert body["identified_title"] == "Bohemian Rhapsody"
    assert body["candidates"][0]["id"] == 42
    search.assert_awaited_once_with("Queen Bohemian Rhapsody")


def test_identify_retries_with_title_only():
    with patch("app.main.identify_song", return_value=recognised(title="Song", artist="Someone")), \
         patch.object(lrclib, "search_with_text", AsyncMock(side_effect=[[], WITH_TEXT])) as search:
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    assert response.json()["candidates"][0]["id"] == 42
    assert search.await_args_list[1].args == ("Song",)


def test_identify_unrecognized_returns_empty():
    with patch("app.main.identify_song", return_value=SongIdentification(recognized=False)), \
         patch.object(lrclib, "search_with_text", AsyncMock()) as search:
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    body = response.json()
    assert body["query"] == ""
    assert body["candidates"] == []
    assert body["recognized"] is False
    assert body["identified_title"] is None
    search.assert_not_awaited()


def test_identify_guess_that_the_lyrics_do_not_confirm_is_not_shown():
    # Gemini names a song, but what it heard is not in that song's lyrics: treat it as not recognised.
    guess = recognised(title="Tonight", artist="Ken Laszlo", heard="tonight we dance until the morning light")
    with patch("app.main.identify_song", return_value=guess), \
         patch.object(lrclib, "search_with_text", AsyncMock(return_value=WITH_TEXT)):
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    body = response.json()
    assert body["recognized"] is False
    assert body["candidates"] == []
    assert body["identified_title"] is None


def test_identify_guess_with_nothing_sung_is_not_shown():
    with patch("app.main.identify_song", return_value=recognised(heard="")), \
         patch.object(lrclib, "search_with_text", AsyncMock(return_value=WITH_TEXT)) as search:
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    assert response.json()["recognized"] is False
    search.assert_not_awaited()


def test_identify_without_lyrics_to_check_names_no_song():
    with patch("app.main.identify_song", return_value=recognised()), \
         patch.object(lrclib, "search_with_text", AsyncMock(return_value=[])):
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    body = response.json()
    assert body["candidates"] == []
    assert body["identified_title"] is None


def test_identify_puts_the_confirmed_versions_first():
    other = TrackCandidate(id=7, title="Bohemian Rhapsody (Live)", artist="Queen", synced=True)
    results = [(other, "completely different words here"), (CANDIDATES[0], QUEEN_TEXT)]
    with patch("app.main.identify_song", return_value=recognised()), \
         patch.object(lrclib, "search_with_text", AsyncMock(return_value=results)):
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    assert [c["id"] for c in response.json()["candidates"]] == [42, 7]


def test_identify_rejects_large_clip():
    big = b"0" * (4 * 1024 * 1024 + 1)
    with patch("app.main.identify_song") as identify:
        response = client.post("/api/identify", files={"file": ("clip.wav", big, "audio/wav")})
    assert response.status_code == 413
    identify.assert_not_called()


def test_identify_gemini_error_is_generic():
    with patch("app.main.identify_song", side_effect=RuntimeError("secret key path")):
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    assert response.status_code == 500
    assert "secret" not in response.json()["detail"]


def test_identify_gemini_permission_denied_returns_503():
    from app.services.gemini_service import GEMINI_UNAVAILABLE_DETAIL, GeminiAPIFailure

    err = GeminiAPIFailure(503, GEMINI_UNAVAILABLE_DETAIL)
    with patch("app.main.identify_song", side_effect=err):
        response = client.post("/api/identify", files={"file": ("clip.wav", b"RIFF", "audio/wav")})
    assert response.status_code == 503
    assert response.json()["detail"] == GEMINI_UNAVAILABLE_DETAIL
    assert "projects/" not in response.json()["detail"]


# --- /api/lyrics/analyze ---

def test_analyze_lyrics_uses_lrclib_lines():
    translated = [
        LyricLine(time="0:05.00", text="T1"),
        LyricLine(time="0:09.00", text="T2"),
    ]
    with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=TRACK)), \
         patch("app.services.cache_coordinator.read_full_analysis", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.read_meaning", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.read_translation", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.write_meaning", AsyncMock()), \
         patch("app.services.cache_coordinator.write_translation", AsyncMock()), \
         patch("app.services.cache_coordinator.write_full_analysis", AsyncMock()), \
         patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()), \
         patch("app.main.explain_meaning", return_value=(MEANING, [])), \
         patch("app.main.translate_lines", return_value=translated) as translate:
        response = client.post("/api/lyrics/analyze", json={"track_id": 42, "target_language": "portuguese"})
    body = response.json()
    assert response.status_code == 200
    assert body["source"] == "lrclib" and body["synced"] is True
    assert body["lyrics"][0] == {"time": "0:05.00", "text": "Is this the real life?", "words": []}
    assert body["title"] == "Bohemian Rhapsody"
    assert translate.call_args.args[3] == "Portuguese"


def test_analyze_lyrics_rejects_language_first():
    with patch.object(lrclib, "get_track", AsyncMock()) as get:
        response = client.post("/api/lyrics/analyze", json={"track_id": 42, "target_language": "Klingon"})
    assert response.status_code == 422
    get.assert_not_awaited()


def test_analyze_lyrics_not_found():
    with patch.object(lrclib, "get_track", AsyncMock(return_value=None)):
        response = client.post("/api/lyrics/analyze", json={"track_id": 7, "target_language": "English"})
    assert response.status_code == 404


def test_analyze_lyrics_instrumental():
    with patch.object(lrclib, "get_track", AsyncMock(return_value={**TRACK, "instrumental": True})):
        response = client.post("/api/lyrics/analyze", json={"track_id": 42, "target_language": "English"})
    assert response.status_code == 422


def test_analyze_lyrics_timeout_returns_504():
    with patch.object(lrclib, "get_track_cached", AsyncMock(return_value=TRACK)), \
         patch("app.services.cache_coordinator.read_full_analysis", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.read_meaning", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.read_translation", AsyncMock(return_value=None)), \
         patch("app.services.cache_coordinator.store_lyrics_layers", AsyncMock()), \
         patch("app.main.explain_meaning", side_effect=httpx.ReadTimeout("slow")):
        response = client.post("/api/lyrics/analyze", json={"track_id": 42, "target_language": "English"})
    assert response.status_code == 504


def test_analyze_lyrics_rejects_bad_track_id():
    response = client.post("/api/lyrics/analyze", json={"track_id": 0, "target_language": "English"})
    assert response.status_code == 422


# --- Split endpoints: lyrics first, then translation and meaning ---

from app.models import ExpressionNote  # noqa: E402


def test_lyrics_endpoint_returns_lines_fast_and_cacheable():
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)) as get, \
         patch("app.main.translate_lines") as translate, patch("app.main.explain_meaning") as meaning:
        response = client.get("/api/lyrics/42")
    body = response.json()
    assert response.status_code == 200
    assert body["title"] == "Bohemian Rhapsody" and body["synced"] is True
    assert body["has_timestamps"] is True
    assert body["lyrics"][0]["text"] == "Is this the real life?"
    assert "s-maxage" in response.headers["cache-control"]
    translate.assert_not_called()
    meaning.assert_not_called()
    get.assert_awaited_once_with(42)


def test_lyrics_are_fetched_once_per_track_while_warm():
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)) as get, \
         patch("app.main.translate_lines", return_value=[]):
        client.get("/api/lyrics/42")
        client.get("/api/lyrics/42/translation", params={"lang": "Portuguese"})
    assert get.await_count == 1


def test_translation_endpoint():
    translated = [LyricLine(time="0:05.00", text="É esta a vida real?"), LyricLine(time="0:09.00", text="É só fantasia?")]
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)), \
         patch("app.main.translate_lines", return_value=translated) as translate:
        response = client.get("/api/lyrics/42/translation", params={"lang": "portuguese"})
    assert response.status_code == 200
    assert response.json()["translation"][1]["text"] == "É só fantasia?"
    assert translate.call_args.args[3] == "Portuguese"
    assert "s-maxage" in response.headers["cache-control"]


def test_meaning_endpoint():
    notes = [ExpressionNote(line_index=0, phrase="real life", explanation="vida real")]
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)), \
         patch("app.main.explain_meaning", return_value=(MEANING, notes)):
        response = client.get("/api/lyrics/42/meaning", params={"lang": "English"})
    body = response.json()
    assert response.status_code == 200
    assert body["meaning"]["emoji"] == "🎭"
    assert body["expressions"][0]["phrase"] == "real life"


def test_translation_endpoint_marks_a_song_already_in_the_language():
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)):
        lines = client.get("/api/lyrics/42").json()["lyrics"]
        copied = [LyricLine(time=l["time"], text=l["text"]) for l in lines]
        with patch("app.main.translate_lines", return_value=copied):
            body = client.get("/api/lyrics/42/translation", params={"lang": "English"}).json()
    assert body["same_language"] is True
    assert all(line["text"] == "" for line in body["translation"])


def test_meaning_endpoint_marks_a_song_already_in_the_language():
    meaning = MEANING.model_copy(update={"song_language": "English"})
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)), \
         patch("app.main.explain_meaning", return_value=(meaning, [])):
        assert client.get("/api/lyrics/42/meaning", params={"lang": "English"}).json()["same_language"] is True
        assert client.get("/api/lyrics/42/meaning", params={"lang": "Portuguese"}).json()["same_language"] is False


def test_split_endpoints_reject_language_before_gemini():
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)), \
         patch("app.main.translate_lines") as translate:
        response = client.get("/api/lyrics/42/translation", params={"lang": "Klingon"})
    assert response.status_code == 422
    translate.assert_not_called()


def test_split_endpoint_errors_are_not_cached():
    with patch.object(lrclib, "get_track", AsyncMock(return_value=TRACK)), \
         patch("app.main.explain_meaning", side_effect=RuntimeError("boom")):
        response = client.get("/api/lyrics/42/meaning", params={"lang": "English"})
    assert response.status_code == 500
    assert "s-maxage" not in response.headers.get("cache-control", "")
    assert "boom" not in response.text


def test_lyrics_endpoint_not_found():
    with patch.object(lrclib, "get_track", AsyncMock(return_value=None)):
        assert client.get("/api/lyrics/7").status_code == 404
