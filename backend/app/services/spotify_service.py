"""Spotify OAuth (PKCE), playback, and poll orchestration."""
from __future__ import annotations

import base64
import hashlib
import logging
import os
import secrets
from dataclasses import dataclass
from typing import Any, Optional
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet, InvalidToken
from starlette.concurrency import run_in_threadpool

from app.services import cache_store, lrclib, push_service, redis_cache
from app.services.gemini_service import normalize_language, UnsupportedLanguageError
from app.services.spotify_store import (
    SpotifyConnection,
    delete_connection,
    delete_push_subscriptions_for_connection,
    find_connection_by_spotify_user,
    get_connection,
    list_pollable_connections,
    list_push_subscriptions,
    new_connection_id,
    update_connection_playback,
    upsert_connection,
)
from app.services.track_key import make_track_key, titles_compatible, artists_compatible, duration_compatible

logger = logging.getLogger(__name__)

SPOTIFY_AUTH_URL = "https://accounts.spotify.com/authorize"
SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token"
SPOTIFY_API = "https://api.spotify.com/v1"
SCOPES = "user-read-currently-playing user-read-playback-state"
TIMEOUT = 10.0


class SpotifyNotConfigured(Exception):
    pass


def spotify_configured() -> bool:
    return bool(
        os.getenv("SPOTIFY_CLIENT_ID", "").strip()
        and os.getenv("SPOTIFY_CLIENT_SECRET", "").strip()
        and _token_encryption_key() is not None
    )


def _redirect_uri() -> str:
    return os.getenv("SPOTIFY_REDIRECT_URI", "https://sinfonia-api.vercel.app/api/spotify/callback").strip()


def _frontend_url() -> str:
    return push_service.frontend_url()


def _token_encryption_key() -> Optional[bytes]:
    raw = os.getenv("TOKEN_ENCRYPTION_KEY", "").strip()
    if not raw:
        return None
    try:
        Fernet(raw.encode() if isinstance(raw, str) else raw)
        return raw.encode() if isinstance(raw, str) else raw
    except (ValueError, TypeError):
        logger.warning("TOKEN_ENCRYPTION_KEY is not a valid Fernet key")
        return None


def encrypt_refresh_token(token: str) -> str:
    key = _token_encryption_key()
    if not key:
        raise SpotifyNotConfigured()
    return Fernet(key).encrypt(token.encode("utf-8")).decode("ascii")


def decrypt_refresh_token(token_enc: str) -> str:
    key = _token_encryption_key()
    if not key:
        raise SpotifyNotConfigured()
    try:
        return Fernet(key).decrypt(token_enc.encode("ascii")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("invalid encrypted token") from exc


def poll_secret_configured() -> bool:
    return bool(os.getenv("SPOTIFY_POLL_SECRET", "").strip())


def _pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:128]
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


def _require_spotify() -> tuple[str, str]:
    client_id = os.getenv("SPOTIFY_CLIENT_ID", "").strip()
    secret = os.getenv("SPOTIFY_CLIENT_SECRET", "").strip()
    if not client_id or not secret or _token_encryption_key() is None:
        raise SpotifyNotConfigured()
    return client_id, secret


async def build_auth_url(language: str) -> dict[str, str]:
    client_id, _ = _require_spotify()
    try:
        language = normalize_language(language)
    except UnsupportedLanguageError:
        language = "Portuguese"
    verifier, challenge = _pkce_pair()
    state = secrets.token_urlsafe(32)
    await redis_cache.set_spotify_oauth_state(state, {"code_verifier": verifier, "language": language})
    params = {
        "response_type": "code",
        "client_id": client_id,
        "scope": SCOPES,
        "redirect_uri": _redirect_uri(),
        "state": state,
        "code_challenge_method": "S256",
        "code_challenge": challenge,
    }
    return {"url": f"{SPOTIFY_AUTH_URL}?{urlencode(params)}"}


async def exchange_code_and_connect(code: str, state: str) -> str:
    """Returns connection_id on success. Raises ValueError on bad state."""
    stored = await redis_cache.pop_spotify_oauth_state(state)
    if not stored or not stored.get("code_verifier"):
        raise ValueError("invalid_state")
    client_id, client_secret = _require_spotify()
    verifier = stored["code_verifier"]
    language = stored.get("language") or "Portuguese"
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        token_resp = await client.post(
            SPOTIFY_TOKEN_URL,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": _redirect_uri(),
                "client_id": client_id,
                "code_verifier": verifier,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            auth=(client_id, client_secret),
        )
        token_resp.raise_for_status()
        tokens = token_resp.json()
        access = tokens["access_token"]
        refresh = tokens["refresh_token"]
        me_resp = await client.get(
            f"{SPOTIFY_API}/me",
            headers={"Authorization": f"Bearer {access}"},
        )
        me_resp.raise_for_status()
        profile = me_resp.json()
    spotify_user_id = str(profile.get("id") or "")
    display_name = profile.get("display_name") or profile.get("id")
    enc = encrypt_refresh_token(refresh)
    existing = await find_connection_by_spotify_user(spotify_user_id)
    connection_id = existing.connection_id if existing else new_connection_id()
    await upsert_connection(
        connection_id=connection_id,
        spotify_user_id=spotify_user_id,
        display_name=display_name,
        refresh_token_enc=enc,
        language=language,
    )
    return connection_id


async def refresh_access_token(connection: SpotifyConnection) -> str:
    client_id, client_secret = _require_spotify()
    refresh = decrypt_refresh_token(connection.refresh_token_enc)
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        response = await client.post(
            SPOTIFY_TOKEN_URL,
            data={
                "grant_type": "refresh_token",
                "refresh_token": refresh,
                "client_id": client_id,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            auth=(client_id, client_secret),
        )
        response.raise_for_status()
        body = response.json()
    return str(body["access_token"])


@dataclass
class NowPlayingTrack:
    playing: bool
    spotify_track_id: Optional[str] = None
    title: Optional[str] = None
    artist: Optional[str] = None
    duration_ms: Optional[int] = None
    progress_ms: Optional[int] = None
    album_art: Optional[str] = None
    spotify_url: Optional[str] = None
    lrclib_id: Optional[int] = None
    has_timestamps: Optional[bool] = None
    meaning_preview: Optional[str] = None


async def fetch_currently_playing(access_token: str) -> Optional[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        response = await client.get(
            f"{SPOTIFY_API}/me/player/currently-playing",
            headers={"Authorization": f"Bearer {access_token}"},
        )
    if response.status_code == 204:
        return None
    response.raise_for_status()
    body = response.json()
    if not body.get("is_playing", True):
        return None
    item = body.get("item")
    if not item:
        return None
    return {
        "item": item,
        "progress_ms": body.get("progress_ms") or 0,
    }


def _album_art(item: dict) -> Optional[str]:
    images = (item.get("album") or {}).get("images") or []
    if not images:
        return None
    return images[0].get("url")


async def resolve_lrclib_match(
    title: str,
    artist: str,
    duration_ms: Optional[int],
    *,
    language: str = "Portuguese",
) -> tuple[Optional[int], Optional[bool], Optional[str]]:
    duration_sec = (duration_ms / 1000.0) if duration_ms else None
    query = f"{artist} {title}".strip()
    try:
        candidates = await lrclib.search(query)
    except lrclib.LyricsServiceError:
        return None, None, None
    best = None
    for c in candidates:
        if not titles_compatible(title, c.title):
            continue
        if not artists_compatible(artist, c.artist):
            continue
        if not duration_compatible(duration_sec, c.duration):
            continue
        best = c
        break
    if best is None and candidates:
        best = candidates[0]
    if not best:
        return None, None, None
    track_key = make_track_key(best.artist, best.title, best.duration or duration_sec)
    meaning_preview = None
    try:
        lang = normalize_language(language)
    except UnsupportedLanguageError:
        lang = "Portuguese"
    cached = await cache_store.get_meaning(track_key, lang)
    if cached and cached.meaning and cached.meaning.summary:
        meaning_preview = cached.meaning.summary
    return best.id, best.synced, meaning_preview


async def now_playing(connection_id: str) -> NowPlayingTrack:
    conn = await get_connection(connection_id)
    if not conn:
        raise ValueError("not_found")
    access = await refresh_access_token(conn)
    playback = await fetch_currently_playing(access)
    if not playback:
        return NowPlayingTrack(playing=False)
    item = playback["item"]
    artists = ", ".join(a.get("name", "") for a in item.get("artists") or [])
    track_id = str(item.get("id") or "")
    duration_ms = int(item.get("duration_ms") or 0)
    progress_ms = int(playback.get("progress_ms") or 0)
    title = str(item.get("name") or "")
    lrclib_id, has_ts, preview = await resolve_lrclib_match(
        title, artists, duration_ms, language=conn.language
    )
    return NowPlayingTrack(
        playing=True,
        spotify_track_id=track_id,
        title=title,
        artist=artists,
        duration_ms=duration_ms,
        progress_ms=progress_ms,
        album_art=_album_art(item),
        spotify_url=(item.get("external_urls") or {}).get("spotify"),
        lrclib_id=lrclib_id,
        has_timestamps=has_ts,
        meaning_preview=preview,
    )


async def poll_all_connections() -> dict[str, int]:
    """Check Spotify for each active connection and send push notifications."""
    stats = {"checked": 0, "notified": 0, "pushes": 0, "removed_subs": 0}
    connections = await list_pollable_connections()
    for conn in connections:
        stats["checked"] += 1
        try:
            sent = await _poll_one_connection(conn)
            if sent:
                stats["notified"] += 1
            stats["pushes"] += sent
        except Exception:
            logger.exception("Spotify poll failed for %s", conn.connection_id)
    return stats


async def _poll_one_connection(conn: SpotifyConnection) -> int:
    access = await refresh_access_token(conn)
    playback = await fetch_currently_playing(access)
    if not playback:
        return 0
    item = playback["item"]
    track_id = str(item.get("id") or "")
    if not track_id:
        return 0
    if conn.last_spotify_track_id == track_id:
        return 0
    if await redis_cache.mark_poll_notified(conn.connection_id, track_id):
        return 0
    title = str(item.get("name") or "")
    artists = ", ".join(a.get("name", "") for a in item.get("artists") or [])
    duration_ms = int(item.get("duration_ms") or 0)
    progress_ms = int(playback.get("progress_ms") or 0)
    lrclib_id, _, meaning_preview = await resolve_lrclib_match(
        title, artists, duration_ms, language=conn.language
    )
    url = push_service.build_song_url(
        lrclib_id=lrclib_id,
        language=conn.language,
        progress_ms=progress_ms,
        artist=artists,
        title=title,
    )
    body = push_service.default_body(has_lrclib=lrclib_id is not None, meaning_preview=meaning_preview)
    icon = _album_art(item) or f"{_frontend_url()}/icons/icon-192.png"
    payload = push_service.PushPayload(
        title=f"{title} — {artists}",
        body=body,
        url=url,
        icon=icon,
        tag=track_id,
    )
    subs = await list_push_subscriptions(conn.connection_id)
    sent = 0
    for sub in subs:
        ok, status = await run_in_threadpool(
            push_service.send_web_push,
            endpoint=sub.endpoint,
            p256dh=sub.p256dh,
            auth=sub.auth,
            payload=payload,
        )
        if ok:
            sent += 1
        elif status in (404, 410):
            await delete_push_subscriptions_for_connection(conn.connection_id, sub.endpoint)
    from datetime import datetime, timezone

    notified_at = datetime.now(timezone.utc).isoformat()
    await update_connection_playback(
        conn.connection_id,
        last_spotify_track_id=track_id,
        last_notified_at=notified_at,
    )
    return sent


async def disconnect(connection_id: str) -> None:
    await delete_connection(connection_id)


def redirect_success(connection_id: str) -> str:
    return f"{_frontend_url()}/?spotify_connected={quote_param(connection_id)}"


def redirect_error(code: str) -> str:
    return f"{_frontend_url()}/?spotify_error={quote_param(code)}"


def quote_param(value: str) -> str:
    from urllib.parse import quote

    return quote(value, safe="")