from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import links, lrclib, youtube

client = TestClient(app)


def fake_client(payload=None, error=None):
    response = MagicMock()
    response.raise_for_status = MagicMock(side_effect=error)
    response.json = MagicMock(return_value=payload or {})
    http = MagicMock()
    http.get = AsyncMock(return_value=response)
    http.__aenter__ = AsyncMock(return_value=http)
    http.__aexit__ = AsyncMock(return_value=False)
    return http


@pytest.mark.asyncio
async def test_without_a_key_no_request_is_made():
    with patch.object(youtube, "make_client") as make:
        assert await youtube.find_video("Hello", "Adele") is None
    make.assert_not_called()


def search_item(video_id, title, channel):
    return {"id": {"videoId": video_id}, "snippet": {"title": title, "channelTitle": channel}}


def responses(*payloads):
    out = []
    for payload in payloads:
        response = MagicMock()
        response.raise_for_status = MagicMock()
        response.json = MagicMock(return_value=payload)
        out.append(response)
    return out


def client_with(*payloads):
    http = fake_client()
    http.get = AsyncMock(side_effect=responses(*payloads))
    return http


SEARCH = {"items": [
    search_item("VIDEO000001", "Adele - Hello (Official Music Video)", "AdeleVEVO"),
    search_item("AUDIO000001", "Adele - Hello (Official Audio)", "Adele"),
    search_item("SLOWED00001", "Adele - Hello (slowed + reverb) audio", "lofi fan"),
    search_item("TOPIC000001", "Hello", "Adele - Topic"),
]}


@pytest.mark.asyncio
async def test_prefers_the_artist_topic_release_and_caches_it(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key")
    http = client_with(SEARCH)
    with patch.object(youtube, "make_client", return_value=http):
        assert await youtube.find_video("Hello", "Adele") == "TOPIC000001"
        assert await youtube.find_video("hello", "adele") == "TOPIC000001"
    assert http.get.await_count == 1
    params = http.get.await_args.kwargs["params"]
    assert params["q"] == "Adele Hello audio"
    assert params["videoEmbeddable"] == "true"
    assert params["type"] == "video"


def item(title, channel, seconds=None):
    return {"title": title, "channel": channel, "seconds": seconds}


def test_rank_order_topic_then_artist_audio_then_artist_video_then_others():
    topic = youtube.rank(item("Hello", "Adele - Topic"), "Hello", "Adele", None)
    official = youtube.rank(item("Adele - Hello (Official Audio)", "Adele"), "Hello", "Adele", None)
    artist_video = youtube.rank(item("Adele - Hello (Official Video)", "AdeleVEVO"), "Hello", "Adele", None)
    any_audio = youtube.rank(item("Adele - Hello (Audio)", "Music Uploads"), "Hello", "Adele", None)
    any_video = youtube.rank(item("Adele - Hello", "Fan Channel"), "Hello", "Adele", None)
    assert topic < official < artist_video < any_audio < any_video


def test_an_official_audio_reupload_on_someone_elses_channel_is_not_preferred():
    # Seen with Migos "Straightenin": a charts channel's "(Official Audio)" was picked over the artist's own.
    reupload = youtube.rank(item("Migos - Straightenin (Official Audio)", "Popular Music Charts"), "Straightenin", "Migos", None)
    topic = youtube.rank(item("Straightenin", "Migos - Topic"), "Straightenin", "Migos", None)
    artist_video = youtube.rank(item("Migos - Straightenin (Official Video)", "Migos"), "Straightenin", "Migos", None)
    assert topic < reupload
    assert artist_video < reupload


def test_rank_drops_altered_versions_unless_the_song_is_one():
    assert youtube.rank(item("Hello (Nightcore) audio", "x"), "Hello", "Adele", None) is None
    assert youtube.rank(item("Hello (Live at the BBC)", "Adele"), "Hello", "Adele", None) is None
    assert youtube.rank(item("Hello (Live) audio", "Adele"), "Hello (Live)", "Adele", None) is not None


def test_rank_puts_a_much_longer_upload_after_an_audio_of_the_right_length():
    long_topic = youtube.rank(item("Hello", "Adele - Topic", 400), "Hello", "Adele", 295)
    right_audio = youtube.rank(item("Hello audio", "someone", 296), "Hello", "Adele", 295)
    assert right_audio < long_topic


@pytest.mark.asyncio
async def test_uses_lengths_to_skip_an_upload_with_a_long_intro(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key")
    search = {"items": [
        search_item("TOPIC000001", "Hello", "Adele - Topic"),
        search_item("AUDIO000001", "Adele - Hello (Official Audio)", "Adele"),
    ]}
    lengths = {"items": [
        {"id": "TOPIC000001", "contentDetails": {"duration": "PT6M40S"}},
        {"id": "AUDIO000001", "contentDetails": {"duration": "PT4M55S"}},
    ]}
    http = client_with(search, lengths)
    with patch.object(youtube, "make_client", return_value=http):
        assert await youtube.find_video("Hello", "Adele", 295) == "AUDIO000001"
    assert http.get.await_count == 2


def test_parse_duration():
    assert youtube.parse_duration("PT4M55S") == 295
    assert youtube.parse_duration("PT1H2M3S") == 3723
    assert youtube.parse_duration("bad") is None


@pytest.mark.asyncio
async def test_ignores_a_malformed_video_id(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key")
    http = client_with({"items": [search_item("../../evil", "Hello", "Adele - Topic")]})
    with patch.object(youtube, "make_client", return_value=http):
        assert await youtube.find_video("Hello", "Adele") is None


@pytest.mark.asyncio
async def test_quota_or_bad_key_raises_service_error(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key")
    error = httpx.HTTPStatusError("403", request=MagicMock(), response=MagicMock())
    with patch.object(youtube, "make_client", return_value=fake_client(error=error)):
        with pytest.raises(youtube.VideoServiceError):
            await youtube.find_video("Hello", "Adele")


def test_video_endpoint_returns_id_with_cache_header():
    found = {"id": "YQHsXMglC9A", "title": "Adele - Hello (Official Audio)", "channel": "Adele"}
    with patch.object(youtube, "find_video_item", AsyncMock(return_value=found)) as find:
        response = client.get("/api/video", params={"title": "Hello", "artist": "Adele", "duration": 295})
    assert response.status_code == 200
    assert response.json() == {"video_id": "YQHsXMglC9A", "title": "Adele - Hello (Official Audio)", "channel": "Adele"}
    assert "s-maxage" in response.headers["cache-control"]
    find.assert_awaited_once_with("Hello", "Adele", 295)


def test_video_endpoint_returns_null_and_no_cache_when_youtube_fails():
    with patch.object(youtube, "find_video_item", AsyncMock(side_effect=youtube.VideoServiceError())):
        response = client.get("/api/video", params={"title": "Hello", "artist": "Adele"})
    assert response.status_code == 200
    assert response.json()["video_id"] is None
    assert "s-maxage" not in response.headers.get("cache-control", "")


def test_youtube_link_keeps_its_video_and_spotify_link_has_none():
    with patch.object(links, "fetch_title", AsyncMock(return_value=("Adele - Hello", "AdeleVEVO"))), \
            patch.object(lrclib, "search", AsyncMock(return_value=[])):
        yt = client.post("/api/resolve-link", json={"url": "https://youtu.be/YQHsXMglC9A"})
        sp = client.post("/api/resolve-link", json={"url": "https://open.spotify.com/track/4sPmO7WMQUAf45kwMOtONw"})
    assert yt.json()["video_id"] == "YQHsXMglC9A"
    assert sp.json()["video_id"] is None


def test_health_reports_whether_youtube_key_is_set(monkeypatch):
    assert client.get("/api/health").json()["youtube_key_configured"] is False
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key")
    assert client.get("/api/health").json()["youtube_key_configured"] is True
