"""Spotify connections and Web Push subscriptions in Supabase (PostgREST), with in-memory fallback."""
from __future__ import annotations

import logging
import secrets
import time
from dataclasses import dataclass
from typing import Any, Optional

import httpx

from app.services.cache_store import make_client, supabase_settings, _headers

logger = logging.getLogger(__name__)

CONNECTIONS_TABLE = "spotify_connections"
PUSH_TABLE = "push_subscriptions"
TIMEOUT_SECONDS = 5.0

_MEMORY_CONNECTIONS: dict[str, dict[str, Any]] = {}
_MEMORY_PUSH_BY_ENDPOINT: dict[str, dict[str, Any]] = {}
_MEMORY_PUSH_BY_CONN: dict[str, list[str]] = {}


@dataclass
class SpotifyConnection:
    connection_id: str
    spotify_user_id: str
    display_name: Optional[str]
    refresh_token_enc: str
    language: str
    notifications_enabled: bool
    last_spotify_track_id: Optional[str] = None
    last_notified_at: Optional[str] = None


@dataclass
class PushSubscription:
    endpoint: str
    p256dh: str
    auth: str
    connection_id: str
    id: Optional[int] = None


def new_connection_id() -> str:
    return secrets.token_urlsafe(24)


def _conn_from_row(row: dict) -> SpotifyConnection:
    return SpotifyConnection(
        connection_id=str(row["connection_id"]),
        spotify_user_id=str(row.get("spotify_user_id") or ""),
        display_name=row.get("display_name"),
        refresh_token_enc=str(row.get("refresh_token_enc") or ""),
        language=str(row.get("language") or "Portuguese"),
        notifications_enabled=bool(row.get("notifications_enabled", True)),
        last_spotify_track_id=row.get("last_spotify_track_id"),
        last_notified_at=row.get("last_notified_at"),
    )


def _remember_connection(conn: SpotifyConnection) -> None:
    _MEMORY_CONNECTIONS[conn.connection_id] = {
        "connection_id": conn.connection_id,
        "spotify_user_id": conn.spotify_user_id,
        "display_name": conn.display_name,
        "refresh_token_enc": conn.refresh_token_enc,
        "language": conn.language,
        "notifications_enabled": conn.notifications_enabled,
        "last_spotify_track_id": conn.last_spotify_track_id,
        "last_notified_at": conn.last_notified_at,
        "updated_at": time.time(),
    }


async def get_connection(connection_id: str) -> Optional[SpotifyConnection]:
    if connection_id in _MEMORY_CONNECTIONS:
        return _conn_from_row(_MEMORY_CONNECTIONS[connection_id])
    config = supabase_settings()
    if not config:
        return None
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{CONNECTIONS_TABLE}",
                params={"connection_id": f"eq.{connection_id}", "select": "*", "limit": "1"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Spotify connection read failed: %s", type(exc).__name__)
        return None
    if not rows:
        return None
    conn = _conn_from_row(rows[0])
    _remember_connection(conn)
    return conn


async def upsert_connection(
    *,
    connection_id: str,
    spotify_user_id: str,
    display_name: Optional[str],
    refresh_token_enc: str,
    language: str,
) -> SpotifyConnection:
    conn = SpotifyConnection(
        connection_id=connection_id,
        spotify_user_id=spotify_user_id,
        display_name=display_name,
        refresh_token_enc=refresh_token_enc,
        language=language,
        notifications_enabled=True,
    )
    _remember_connection(conn)
    config = supabase_settings()
    if not config:
        return conn
    url, key = config
    row = {
        "connection_id": connection_id,
        "spotify_user_id": spotify_user_id,
        "display_name": display_name,
        "refresh_token_enc": refresh_token_enc,
        "language": language,
        "notifications_enabled": True,
        "updated_at": "now()",
    }
    try:
        async with make_client() as client:
            response = await client.post(
                f"{url}/rest/v1/{CONNECTIONS_TABLE}",
                json=row,
                headers={**_headers(key), "Prefer": "resolution=merge-duplicates,return=minimal"},
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Spotify connection write failed: %s", type(exc).__name__)
    return conn


async def find_connection_by_spotify_user(spotify_user_id: str) -> Optional[SpotifyConnection]:
    for row in _MEMORY_CONNECTIONS.values():
        if row.get("spotify_user_id") == spotify_user_id:
            return _conn_from_row(row)
    config = supabase_settings()
    if not config:
        return None
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{CONNECTIONS_TABLE}",
                params={"spotify_user_id": f"eq.{spotify_user_id}", "select": "*", "limit": "1"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Spotify user lookup failed: %s", type(exc).__name__)
        return None
    if not rows:
        return None
    conn = _conn_from_row(rows[0])
    _remember_connection(conn)
    return conn


async def update_connection_playback(
    connection_id: str,
    *,
    last_spotify_track_id: str,
    last_notified_at: Optional[str] = None,
) -> None:
    if connection_id in _MEMORY_CONNECTIONS:
        _MEMORY_CONNECTIONS[connection_id]["last_spotify_track_id"] = last_spotify_track_id
        if last_notified_at is not None:
            _MEMORY_CONNECTIONS[connection_id]["last_notified_at"] = last_notified_at
    config = supabase_settings()
    if not config:
        return
    url, key = config
    patch: dict[str, Any] = {
        "last_spotify_track_id": last_spotify_track_id,
        "updated_at": "now()",
    }
    if last_notified_at is not None:
        patch["last_notified_at"] = last_notified_at
    try:
        async with make_client() as client:
            response = await client.patch(
                f"{url}/rest/v1/{CONNECTIONS_TABLE}",
                params={"connection_id": f"eq.{connection_id}"},
                json=patch,
                headers=_headers(key),
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Spotify connection playback update failed: %s", type(exc).__name__)


async def set_notifications_enabled(connection_id: str, enabled: bool) -> None:
    if connection_id in _MEMORY_CONNECTIONS:
        _MEMORY_CONNECTIONS[connection_id]["notifications_enabled"] = enabled
    config = supabase_settings()
    if not config:
        return
    url, key = config
    try:
        async with make_client() as client:
            response = await client.patch(
                f"{url}/rest/v1/{CONNECTIONS_TABLE}",
                params={"connection_id": f"eq.{connection_id}"},
                json={"notifications_enabled": enabled, "updated_at": "now()"},
                headers=_headers(key),
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Spotify notifications flag update failed: %s", type(exc).__name__)


async def delete_connection(connection_id: str) -> None:
    _MEMORY_CONNECTIONS.pop(connection_id, None)
    endpoints = _MEMORY_PUSH_BY_CONN.pop(connection_id, [])
    for ep in endpoints:
        _MEMORY_PUSH_BY_ENDPOINT.pop(ep, None)
    config = supabase_settings()
    if not config:
        return
    url, key = config
    try:
        async with make_client() as client:
            response = await client.delete(
                f"{url}/rest/v1/{CONNECTIONS_TABLE}",
                params={"connection_id": f"eq.{connection_id}"},
                headers=_headers(key),
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Spotify connection delete failed: %s", type(exc).__name__)


async def list_pollable_connections() -> list[SpotifyConnection]:
    """Connections with notifications on and at least one push subscription."""
    subs = await list_all_push_subscriptions()
    conn_ids = {s.connection_id for s in subs}
    out: list[SpotifyConnection] = []
    for cid in conn_ids:
        conn = await get_connection(cid)
        if conn and conn.notifications_enabled:
            out.append(conn)
    return out


async def upsert_push_subscription(
    connection_id: str,
    endpoint: str,
    p256dh: str,
    auth: str,
) -> None:
    row = {
        "connection_id": connection_id,
        "endpoint": endpoint,
        "p256dh": p256dh,
        "auth": auth,
        "updated_at": "now()",
    }
    _MEMORY_PUSH_BY_ENDPOINT[endpoint] = row
    lst = _MEMORY_PUSH_BY_CONN.setdefault(connection_id, [])
    if endpoint not in lst:
        lst.append(endpoint)
    config = supabase_settings()
    if not config:
        return
    url, key = config
    try:
        async with make_client() as client:
            response = await client.post(
                f"{url}/rest/v1/{PUSH_TABLE}",
                json=row,
                headers={**_headers(key), "Prefer": "resolution=merge-duplicates,return=minimal"},
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Push subscription write failed: %s", type(exc).__name__)


async def list_push_subscriptions(connection_id: str) -> list[PushSubscription]:
    endpoints = _MEMORY_PUSH_BY_CONN.get(connection_id, [])
    out = []
    for ep in endpoints:
        row = _MEMORY_PUSH_BY_ENDPOINT.get(ep)
        if row and row.get("connection_id") == connection_id:
            out.append(
                PushSubscription(
                    endpoint=ep,
                    p256dh=str(row["p256dh"]),
                    auth=str(row["auth"]),
                    connection_id=connection_id,
                    id=row.get("id"),
                )
            )
    if out or not supabase_settings():
        return out
    config = supabase_settings()
    assert config
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{PUSH_TABLE}",
                params={"connection_id": f"eq.{connection_id}", "select": "*"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Push subscription list failed: %s", type(exc).__name__)
        return out
    for row in rows:
        ep = str(row["endpoint"])
        _MEMORY_PUSH_BY_ENDPOINT[ep] = row
        lst = _MEMORY_PUSH_BY_CONN.setdefault(connection_id, [])
        if ep not in lst:
            lst.append(ep)
        out.append(
            PushSubscription(
                endpoint=ep,
                p256dh=str(row["p256dh"]),
                auth=str(row["auth"]),
                connection_id=connection_id,
                id=row.get("id"),
            )
        )
    return out


async def list_all_push_subscriptions() -> list[PushSubscription]:
    if _MEMORY_PUSH_BY_ENDPOINT:
        return [
            PushSubscription(
                endpoint=ep,
                p256dh=str(row["p256dh"]),
                auth=str(row["auth"]),
                connection_id=str(row["connection_id"]),
                id=row.get("id"),
            )
            for ep, row in _MEMORY_PUSH_BY_ENDPOINT.items()
        ]
    config = supabase_settings()
    if not config:
        return []
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{PUSH_TABLE}",
                params={"select": "*"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Push subscription scan failed: %s", type(exc).__name__)
        return []
    out: list[PushSubscription] = []
    for row in rows:
        ep = str(row["endpoint"])
        cid = str(row["connection_id"])
        _MEMORY_PUSH_BY_ENDPOINT[ep] = row
        lst = _MEMORY_PUSH_BY_CONN.setdefault(cid, [])
        if ep not in lst:
            lst.append(ep)
        out.append(
            PushSubscription(
                endpoint=ep,
                p256dh=str(row["p256dh"]),
                auth=str(row["auth"]),
                connection_id=cid,
                id=row.get("id"),
            )
        )
    return out


async def delete_push_subscription(endpoint: str) -> None:
    row = _MEMORY_PUSH_BY_ENDPOINT.pop(endpoint, None)
    if row:
        cid = row.get("connection_id")
        if cid and cid in _MEMORY_PUSH_BY_CONN:
            _MEMORY_PUSH_BY_CONN[cid] = [e for e in _MEMORY_PUSH_BY_CONN[cid] if e != endpoint]
    config = supabase_settings()
    if not config:
        return
    url, key = config
    try:
        async with make_client() as client:
            response = await client.delete(
                f"{url}/rest/v1/{PUSH_TABLE}",
                params={"endpoint": f"eq.{endpoint}"},
                headers=_headers(key),
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Push subscription delete failed: %s", type(exc).__name__)


async def delete_push_subscriptions_for_connection(connection_id: str, endpoint: Optional[str] = None) -> int:
    if endpoint:
        await delete_push_subscription(endpoint)
        remaining = await list_push_subscriptions(connection_id)
        if not remaining:
            await set_notifications_enabled(connection_id, False)
        return 1
    endpoints = list((_MEMORY_PUSH_BY_CONN.get(connection_id) or []))
    for ep in endpoints:
        await delete_push_subscription(ep)
    await set_notifications_enabled(connection_id, False)
    return len(endpoints)


def clear_memory_store() -> None:
    """Test helper."""
    _MEMORY_CONNECTIONS.clear()
    _MEMORY_PUSH_BY_ENDPOINT.clear()
    _MEMORY_PUSH_BY_CONN.clear()