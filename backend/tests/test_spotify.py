import base64
import os
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app.main import app
from app.models import TrackCandidate
from app.services import push_service, redis_cache, spotify_service
from app.services.spotify_store import clear_memory_store, upsert_connection, upsert_push_subscription

client = TestClient(app)


@pytest.fixture(autouse=True)
def clear_spotify_state():
    clear_memory_store()
    redis_cache.clear_spotify_memory()
    yield
    clear_memory_store()
    redis_cache.clear_spotify_memory()


@pytest.fixture
def fernet_env(monkeypatch):
    key = Fernet.generate_key().decode()
    monkeypatch.setenv("TOKEN_ENCRYPTION_KEY", key)
    monkeypatch.setenv("SPOTIFY_CLIENT_ID", "cid")
    monkeypatch.setenv("SPOTIFY_CLIENT_SECRET", "csecret")
    monkeypatch.setenv("SPOTIFY_REDIRECT_URI", "http://test/callback")
    monkeypatch.setenv("FRONTEND_URL", "https://sinfonia.test")
    return key


def test_health_spotify_flags_unconfigured():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["spotify_configured"] is False
    assert body["push_configured"] is False


def test_spotify_config_endpoint(fernet_env, monkeypatch):
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "BPtest")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "priv")
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:a@test.com")
    resp = client.get("/api/spotify/config")
    assert resp.status_code == 200
    data = resp.json()
    assert data["spotify_configured"] is True
    assert data["push_configured"] is True
    assert data["vapid_public_key"] == "BPtest"


def test_fernet_round_trip(fernet_env):
    plain = "refresh-token-123"
    enc = spotify_service.encrypt_refresh_token(plain)
    assert spotify_service.decrypt_refresh_token(enc) == plain


@pytest.mark.asyncio
async def test_pkce_auth_url_stores_state(fernet_env):
    out = await spotify_service.build_auth_url("Portuguese")
    assert out["url"].startswith("https://accounts.spotify.com/authorize?")
    assert "code_challenge=" in out["url"]
    assert "state=" in out["url"]


@pytest.mark.asyncio
async def test_callback_invalid_state(fernet_env):
    with pytest.raises(ValueError, match="invalid_state"):
        await spotify_service.exchange_code_and_connect("code", "bad-state")


@pytest.mark.asyncio
async def test_now_playing_not_playing(fernet_env):
    conn_id = "conn-test-1"
    enc = spotify_service.encrypt_refresh_token("rtok")
    await upsert_connection(
        connection_id=conn_id,
        spotify_user_id="sp-user",
        display_name="Tester",
        refresh_token_enc=enc,
        language="Portuguese",
    )

    async def fake_refresh(_):
        return "access"

    async def fake_playback(_):
        return None

    with patch.object(spotify_service, "refresh_access_token", new=AsyncMock(side_effect=fake_refresh)):
        with patch.object(spotify_service, "fetch_currently_playing", new=AsyncMock(side_effect=fake_playback)):
            track = await spotify_service.now_playing(conn_id)
    assert track.playing is False


@pytest.mark.asyncio
async def test_now_playing_with_lrclib(fernet_env):
    conn_id = "conn-test-2"
    enc = spotify_service.encrypt_refresh_token("rtok")
    await upsert_connection(
        connection_id=conn_id,
        spotify_user_id="sp-user-2",
        display_name="Tester",
        refresh_token_enc=enc,
        language="Portuguese",
    )
    item = {
        "id": "spotify-track-1",
        "name": "Test Song",
        "duration_ms": 200000,
        "artists": [{"name": "Artist"}],
        "album": {"images": [{"url": "https://img.test/a.jpg"}]},
        "external_urls": {"spotify": "https://open.spotify.com/track/x"},
    }

    with patch.object(spotify_service, "refresh_access_token", new=AsyncMock(return_value="access")):
        with patch.object(
            spotify_service,
            "fetch_currently_playing",
            new=AsyncMock(return_value={"item": item, "progress_ms": 45000}),
        ):
            with patch(
                "app.services.spotify_service.lrclib.search",
                new=AsyncMock(return_value=[TrackCandidate(id=42, title="Test Song", artist="Artist", synced=True)]),
            ):
                track = await spotify_service.now_playing(conn_id)
    assert track.playing is True
    assert track.lrclib_id == 42
    assert track.has_timestamps is True


def test_poll_requires_secret(fernet_env):
    resp = client.post("/api/spotify/poll")
    assert resp.status_code == 503


def test_poll_rejects_bad_secret(fernet_env, monkeypatch):
    monkeypatch.setenv("SPOTIFY_POLL_SECRET", "sekret")
    resp = client.post("/api/spotify/poll", headers={"X-Poll-Secret": "wrong"})
    assert resp.status_code == 401


def test_push_url_generation():
    url = push_service.build_song_url(
        lrclib_id=99,
        language="Portuguese",
        progress_ms=12500,
        artist="A",
        title="B",
    )
    assert "song=99" in url
    assert "lang=Portuguese" in url
    assert "t=12" in url


@pytest.mark.asyncio
async def test_poll_dedup_and_push(fernet_env, monkeypatch):
    monkeypatch.setenv("SPOTIFY_POLL_SECRET", "sekret")
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "pub")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "priv")
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:a@test.com")

    conn_id = "conn-poll"
    enc = spotify_service.encrypt_refresh_token("rtok")
    await upsert_connection(
        connection_id=conn_id,
        spotify_user_id="poll-user",
        display_name="Poll",
        refresh_token_enc=enc,
        language="Portuguese",
    )
    await upsert_push_subscription(conn_id, "https://push.example/x", "p256", "auth")

    item = {
        "id": "track-dedup",
        "name": "Song",
        "duration_ms": 180000,
        "artists": [{"name": "Band"}],
        "album": {"images": []},
    }

    send_mock = MagicMock(return_value=(True, None))

    with patch.object(spotify_service, "refresh_access_token", new=AsyncMock(return_value="tok")):
        with patch.object(
            spotify_service,
            "fetch_currently_playing",
            new=AsyncMock(return_value={"item": item, "progress_ms": 1000}),
        ):
            with patch.object(push_service, "send_web_push", send_mock):
                with patch(
                    "app.services.spotify_service.lrclib.search",
                    new=AsyncMock(return_value=[TrackCandidate(id=7, title="Song", artist="Band")]),
                ):
                    from app.services.spotify_store import get_connection

                    sent = await spotify_service._poll_one_connection(await get_connection(conn_id))

    assert sent == 1
    send_mock.assert_called_once()
    payload = send_mock.call_args.kwargs["payload"]
    assert payload.title == "Song — Band"
    assert "song=7" in payload.url

    send_mock.reset_mock()
    from app.services.spotify_store import get_connection

    conn = await get_connection(conn_id)
    assert conn.last_spotify_track_id == "track-dedup"

    with patch.object(spotify_service, "refresh_access_token", new=AsyncMock(return_value="tok")):
        with patch.object(
            spotify_service,
            "fetch_currently_playing",
            new=AsyncMock(return_value={"item": item, "progress_ms": 2000}),
        ):
            sent2 = await spotify_service._poll_one_connection(conn)
    assert sent2 == 0
    send_mock.assert_not_called()


@pytest.mark.asyncio
async def test_poll_removes_gone_subscription(fernet_env):
    conn_id = "conn-410"
    enc = spotify_service.encrypt_refresh_token("rtok")
    await upsert_connection(
        connection_id=conn_id,
        spotify_user_id="gone",
        display_name="G",
        refresh_token_enc=enc,
        language="Portuguese",
    )
    ep = "https://push.example/gone"
    await upsert_push_subscription(conn_id, ep, "p256", "auth")

    item = {
        "id": "new-track",
        "name": "X",
        "duration_ms": 100000,
        "artists": [{"name": "Y"}],
        "album": {"images": []},
    }

    with patch.object(spotify_service, "refresh_access_token", new=AsyncMock(return_value="t")):
        with patch.object(
            spotify_service,
            "fetch_currently_playing",
            new=AsyncMock(return_value={"item": item, "progress_ms": 0}),
        ):
            with patch.object(push_service, "send_web_push", return_value=(False, 410)):
                with patch(
                    "app.services.spotify_service.lrclib.search",
                    new=AsyncMock(return_value=[]),
                ):
                    from app.services.spotify_store import get_connection

                    await spotify_service._poll_one_connection(await get_connection(conn_id))

    from app.services.spotify_store import list_push_subscriptions

    subs = await list_push_subscriptions(conn_id)
    assert subs == []


@pytest.mark.asyncio
async def test_now_playing_endpoint(fernet_env):
    conn_id = "api-conn"
    enc = spotify_service.encrypt_refresh_token("r")
    await upsert_connection(
        connection_id=conn_id,
        spotify_user_id="u",
        display_name="n",
        refresh_token_enc=enc,
        language="Portuguese",
    )

    with patch(
        "app.services.spotify_service.now_playing",
        new=AsyncMock(return_value=spotify_service.NowPlayingTrack(playing=False)),
    ):
        resp = client.get(f"/api/spotify/now-playing?connection_id={conn_id}")
    assert resp.status_code == 200
    assert resp.json() == {"playing": False}