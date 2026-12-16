"""Sinfonia's own lyrics: what Gemini wrote down while listening to a YouTube video, kept by video id.

The next person who pastes the same video gets the lyrics at once, and only the translation and the
meaning are asked of Gemini (from the text, which is faster and cheaper than listening again).

Stored in a Supabase table through its REST API (sql/heard_lyrics.sql creates it). Set SUPABASE_URL and
SUPABASE_SERVICE_KEY on the server; without them the lyrics are kept only in this instance's memory.
The store is best effort: a failure is logged and never breaks the request.
"""
import logging
import os
import re
from collections import OrderedDict
from dataclasses import dataclass
from typing import List, Optional

import httpx

from app.models import LyricLine

logger = logging.getLogger(__name__)

TABLE = "heard_lyrics"
TIMEOUT_SECONDS = 5.0
MEMORY_SIZE = 200
_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


@dataclass(frozen=True)
class StoredLyrics:
    title: str
    artist: str
    synced: bool
    lines: List[LyricLine]


_MEMORY: "OrderedDict[str, StoredLyrics]" = OrderedDict()


def settings() -> Optional[tuple[str, str]]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if not url.startswith("https://") or not key:
        return None
    return url, key


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=False)


def _remember(video_id: str, stored: StoredLyrics) -> None:
    _MEMORY[video_id] = stored
    _MEMORY.move_to_end(video_id)
    while len(_MEMORY) > MEMORY_SIZE:
        _MEMORY.popitem(last=False)


def _headers(key: str) -> dict:
    return {"apikey": key, "Authorization": f"Bearer {key}"}


async def get(video_id: str) -> Optional[StoredLyrics]:
    if not _VIDEO_ID.match(video_id or ""):
        return None
    if video_id in _MEMORY:
        _MEMORY.move_to_end(video_id)
        return _MEMORY[video_id]
    config = settings()
    if not config:
        return None
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{TABLE}",
                params={"video_id": f"eq.{video_id}", "select": "title,artist,synced,lines", "limit": "1"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
        if not rows:
            return None
        row = rows[0]
        stored = StoredLyrics(
            title=str(row.get("title") or ""),
            artist=str(row.get("artist") or ""),
            synced=bool(row.get("synced")),
            lines=[LyricLine.model_validate(line) for line in row.get("lines") or []],
        )
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Lyrics store read failed: %s", type(exc).__name__)
        return None
    if not stored.lines:
        return None
    _remember(video_id, stored)
    return stored


async def put(video_id: str, title: str, artist: str, lines: List[LyricLine], synced: bool) -> None:
    if not _VIDEO_ID.match(video_id or "") or not lines:
        return
    _remember(video_id, StoredLyrics(title=title, artist=artist, synced=synced, lines=list(lines)))
    config = settings()
    if not config:
        return
    url, key = config
    row = {
        "video_id": video_id,
        "title": title,
        "artist": artist,
        "synced": synced,
        "lines": [line.model_dump() for line in lines],
    }
    try:
        async with make_client() as client:
            response = await client.post(
                f"{url}/rest/v1/{TABLE}",
                json=row,
                headers={**_headers(key), "Prefer": "resolution=merge-duplicates,return=minimal"},
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Lyrics store write failed: %s", type(exc).__name__)
