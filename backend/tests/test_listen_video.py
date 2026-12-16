"""Listening to a YouTube video when the lyrics are not in LRCLIB (POST /api/analyze with video_id)."""
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.models import AnalysisResponse, LyricLine, Meaning
from app.services import gemini_service, links, lyrics_store, youtube

client = TestClient(app)

VID = "abcdefghijk"
MEANING = Meaning(sentiment="Proud", emoji="🔥", summary="s", context="c", metaphors=[])
LINES = [LyricLine(time="0:05", text="Eu sou real"), LyricLine(time="0:09", text="Sempre fui")]
HEARD = AnalysisResponse(lyrics=LINES, translation=LINES, meaning=MEANING, source="gemini_video")
PUBLIC = {"title": "ZeneG - Real Shit (Prod. Edy)", "channel": "ZeneG", "seconds": 190, "public": True}


def post(video_id=VID, lang="Portuguese"):
    return client.post("/api/analyze", data={"video_id": video_id, "target_language": lang})


@pytest.fixture(autouse=True)
def no_store(request, monkeypatch):
    if "store" in request.node.name:
        return
    monkeypatch.setattr(lyrics_store, "get", AsyncMock(return_value=None))
    monkeypatch.setattr(lyrics_store, "put", AsyncMock())


def test_listens_to_the_video_and_keeps_the_lyrics():
    with patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(gemini_service, "analyze_youtube", return_value=HEARD) as listen, \
            patch.object(main, "analyze_youtube", listen):
        response = post()
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "gemini_video"
    assert (body["title"], body["artist"]) == ("Real Shit", "ZeneG")
    listen.assert_called_once_with(VID, "Portuguese")
    lyrics_store.put.assert_awaited_once()
    args = lyrics_store.put.await_args.args
    assert args[0] == VID and args[3] == LINES


def test_lyrics_already_heard_are_only_translated():
    stored = lyrics_store.StoredLyrics(title="Real Shit", artist="ZeneG", synced=True, lines=LINES)
    explained = AnalysisResponse(lyrics=LINES, translation=LINES, meaning=MEANING, source="lrclib")
    with patch.object(lyrics_store, "get", AsyncMock(return_value=stored)), \
            patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(main, "analyze_youtube") as listen, \
            patch.object(main, "explain_lyrics", return_value=explained) as explain:
        response = post(lang="English")
    assert response.status_code == 200
    assert response.json()["source"] == "gemini_video"
    listen.assert_not_called()
    explain.assert_called_once_with(LINES, "Real Shit", "ZeneG", "English", True)


@pytest.mark.parametrize("details,detail", [
    ({**PUBLIC, "public": False}, "This video is private or unlisted."),
    ({**PUBLIC, "seconds": 11 * 60}, "This video is longer than 10 minutes."),
    (None, "Video not found."),
])
def test_refuses_before_calling_gemini(details, detail):
    with patch.object(youtube, "video_details", AsyncMock(return_value=details)), \
            patch.object(main, "analyze_youtube") as listen:
        response = post()
    assert response.status_code in (404, 422)
    assert response.json()["detail"] == detail
    listen.assert_not_called()


def test_no_singing_is_said_plainly():
    silent = AnalysisResponse(lyrics=[], translation=[], meaning=MEANING, source="gemini_video")
    with patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(main, "analyze_youtube", return_value=silent):
        response = post()
    assert response.status_code == 422
    assert response.json()["detail"] == "No one sings in this video."
    lyrics_store.put.assert_not_awaited()


def test_video_gemini_cannot_open():
    with patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(main, "analyze_youtube", side_effect=gemini_service.VideoUnavailableError()):
        response = post()
    assert response.status_code == 422
    assert response.json()["detail"] == "Could not listen to this video."


def test_still_listens_when_youtube_details_are_unavailable():
    with patch.object(youtube, "video_details", AsyncMock(side_effect=youtube.VideoServiceError())), \
            patch.object(main, "analyze_youtube", return_value=HEARD):
        response = post()
    assert response.status_code == 200


@pytest.mark.parametrize("bad", ["short", "../../etc", "abcdefghijk&x=1"])
def test_rejects_ids_that_are_not_video_ids(bad):
    with patch.object(main, "analyze_youtube") as listen:
        response = post(video_id=bad)
    assert response.status_code == 422
    listen.assert_not_called()


def test_needs_a_file_or_a_video():
    response = client.post("/api/analyze", data={"target_language": "Portuguese"})
    assert response.status_code == 422


@pytest.mark.parametrize("title,channel,expected", [
    ("ZeneG Zboy999_Real Shit_(Prod_EdyFxckinGaia666)", "ZeneG", ("ZeneG Zboy999 Real Shit", "ZeneG")),
    ("Adele - Hello (Official Music Video)", "AdeleVEVO", ("Hello", "Adele")),
    ("Hello", "Adele - Topic", ("Hello", "Adele")),
])
def test_split_title(title, channel, expected):
    assert links.split_title(title, channel) == expected


def test_youtube_part_points_at_the_video_with_few_frames():
    part = gemini_service.youtube_part(VID)
    assert part.file_data.file_uri == f"https://www.youtube.com/watch?v={VID}"
    assert part.video_metadata.fps < 1


# --- youtube.video_details ---

@pytest.mark.asyncio
async def test_video_details(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")

    def handler(request):
        assert request.url.host == "www.googleapis.com"
        assert request.url.params["id"] == VID
        return httpx.Response(200, json={"items": [{
            "id": VID,
            "snippet": {"title": "A &amp; B", "channelTitle": "Chan"},
            "contentDetails": {"duration": "PT3M10S"},
            "status": {"privacyStatus": "unlisted"},
        }]})

    monkeypatch.setattr(youtube, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    assert await youtube.video_details(VID) == {"title": "A & B", "channel": "Chan", "seconds": 190, "public": False}


@pytest.mark.asyncio
async def test_video_details_missing_and_without_key(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    monkeypatch.setattr(youtube, "make_client",
                        lambda: httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"items": []}))))
    assert await youtube.video_details(VID) is None
    monkeypatch.delenv("YOUTUBE_API_KEY")
    assert await youtube.video_details(VID) == {}


# --- lyrics_store (Supabase REST) ---

@pytest.mark.asyncio
async def test_store_is_off_without_settings(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)
    lyrics_store._MEMORY.clear()
    assert await lyrics_store.get(VID) is None
    await lyrics_store.put(VID, "t", "a", LINES, True)  # kept in memory only
    assert (await lyrics_store.get(VID)).lines == LINES


@pytest.mark.asyncio
async def test_store_reads_and_writes_supabase(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "secret")
    lyrics_store._MEMORY.clear()
    seen = []

    def handler(request):
        seen.append(request)
        assert request.url.host == "proj.supabase.co"
        assert request.headers["apikey"] == "secret"
        if request.method == "GET":
            return httpx.Response(200, json=[])
        return httpx.Response(201)

    monkeypatch.setattr(lyrics_store, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    assert await lyrics_store.get(VID) is None
    await lyrics_store.put(VID, "Real Shit", "ZeneG", LINES, True)
    post_req = seen[-1]
    assert post_req.method == "POST" and post_req.url.path == "/rest/v1/heard_lyrics"
    assert "merge-duplicates" in post_req.headers["prefer"]
    lyrics_store._MEMORY.clear()

    def found(request):
        return httpx.Response(200, json=[{"video_id": VID, "title": "Real Shit", "artist": "ZeneG", "synced": True,
                                          "lines": [line.model_dump() for line in LINES]}])
    monkeypatch.setattr(lyrics_store, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(found)))
    stored = await lyrics_store.get(VID)
    assert stored.title == "Real Shit" and stored.lines == LINES


@pytest.mark.asyncio
async def test_store_failure_never_breaks_the_request(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "secret")
    lyrics_store._MEMORY.clear()
    monkeypatch.setattr(lyrics_store, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500))))
    assert await lyrics_store.get(VID) is None
    await lyrics_store.put(VID, "t", "a", LINES, True)


def test_spotify_link_gives_title_and_artist_to_find_it_on_youtube():
    from app.services import lrclib
    with patch.object(links, "fetch_title", AsyncMock(return_value=("Hello - Remastered 2011", "Adele"))), \
            patch.object(lrclib, "search", AsyncMock(return_value=[])):
        body = client.post("/api/resolve-link", json={"url": "https://open.spotify.com/track/4sPmO7WMQUAf45kwMOtONw"}).json()
    assert (body["link_title"], body["link_artist"], body["video_id"]) == ("Hello", "Adele", None)
