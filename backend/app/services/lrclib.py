"""Lyrics lookup through the public LRCLIB API (https://lrclib.net)."""
import asyncio
import logging
import os
import re
from collections import OrderedDict
from typing import List, Optional, Tuple

import httpx

from app.models import LyricLine, TrackCandidate

logger = logging.getLogger(__name__)

USER_AGENT = "Sinfonia (https://github.com/joaquimmulaza/sinfonia_)"
MAX_CANDIDATES = 8
TIMEOUT_SECONDS = 10.0

_CATALOG_CLIENT: Optional[httpx.AsyncClient] = None
_LRC_TIME = re.compile(r"\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]")
# Word-level timestamps in "enhanced" LRC, e.g. <00:12.30>
_WORD_TIME = re.compile(r"<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>")


class LyricsServiceError(Exception):
    """LRCLIB could not be reached or answered with an error."""


def base_url() -> str:
    return os.getenv("LRCLIB_BASE_URL", "https://lrclib.net").rstrip("/")


def make_client() -> httpx.AsyncClient:
    """Separate factory so tests can swap in a mock transport."""
    return httpx.AsyncClient(
        base_url=base_url(),
        headers={"User-Agent": USER_AGENT},
        timeout=TIMEOUT_SECONDS,
    )


def _to_candidate(item: dict, *, require_lyrics: bool = True) -> Optional[TrackCandidate]:
    try:
        if item.get("instrumental"):
            return None
        has_lyrics = bool(item.get("syncedLyrics") or item.get("plainLyrics"))
        if require_lyrics and not has_lyrics:
            return None
        title = str(item.get("trackName") or item.get("name") or "")
        if not title:
            return None
        return TrackCandidate(
            id=int(item["id"]),
            title=title,
            artist=str(item.get("artistName") or ""),
            album=item.get("albumName") or None,
            duration=item.get("duration"),
            synced=bool(item.get("syncedLyrics")),
            has_lyrics=has_lyrics,
        )
    except (KeyError, TypeError, ValueError):
        return None


async def search(query: str) -> List[TrackCandidate]:
    """Return up to MAX_CANDIDATES tracks that have lyrics, synced ones first."""
    return [candidate for candidate, _ in await search_with_text(query)]


def _retry_after_seconds(response: httpx.Response) -> Optional[float]:
    raw = (response.headers.get("Retry-After") or "").strip()
    if not raw:
        return None
    try:
        return max(0.0, float(raw))
    except ValueError:
        return None


async def _request_search(client: httpx.AsyncClient, params: dict) -> list:
    response = await client.get("/api/search", params=params)
    if response.status_code == 429:
        wait = _retry_after_seconds(response)
        if wait is not None and wait <= 2.0:
            await asyncio.sleep(wait)
            response = await client.get("/api/search", params=params)
        if response.status_code == 429:
            raise LyricsServiceError("rate limited")
    response.raise_for_status()
    items = response.json()
    found = items if isinstance(items, list) else []
    # LRCLIB returns at most 20 results and has no pagination.
    return found[:20]


async def _search_items(params: dict) -> list:
    """GET /api/search. Honours Retry-After on 429 when the wait is short."""
    try:
        async with make_client() as client:
            return await _request_search(client, params)
    except LyricsServiceError:
        raise
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("LRCLIB search failed: %s", exc)
        raise LyricsServiceError("search failed") from exc


def reset_catalog_client() -> None:
    """Drop the reused catalog client. Tests call this between cases."""
    global _CATALOG_CLIENT
    _CATALOG_CLIENT = None


async def _search_catalog_items(params: dict) -> list:
    """Same LRCLIB search, reusing one client so extra attempts skip a new handshake."""
    global _CATALOG_CLIENT
    if _CATALOG_CLIENT is None or _CATALOG_CLIENT.is_closed:
        _CATALOG_CLIENT = make_client()
    try:
        return await _request_search(_CATALOG_CLIENT, params)
    except LyricsServiceError:
        raise
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("LRCLIB search failed: %s", exc)
        raise LyricsServiceError("search failed") from exc


async def search_with_text(query: str) -> List[Tuple[TrackCandidate, str]]:
    """Like search, with each track's lyrics text (plain if there is one), to check a guess against."""
    query = query.strip()
    if not query:
        return []
    items = await _search_items({"q": query})

    found = []
    for item in items:
        if not isinstance(item, dict):
            continue
        candidate = _to_candidate(item)
        if candidate:
            found.append((candidate, str(item.get("plainLyrics") or item.get("syncedLyrics") or "")))
    # Stable sort keeps LRCLIB's relevance order inside each group.
    found.sort(key=lambda pair: not pair[0].synced)
    return found[:MAX_CANDIDATES]


async def search_catalog(
    query: str = "",
    *,
    track_name: str = "",
    artist_name: str = "",
) -> List[TrackCandidate]:
    """Search LRCLIB and keep tracks even when they have no lyrics yet.

    Identify, Spotify and link resolution keep using search()/search_with_text(),
    which still hide tracks without lyrics.
    """
    params: dict = {}
    q = (query or "").strip()
    track = (track_name or "").strip()
    artist = (artist_name or "").strip()
    if q:
        params["q"] = q
    elif track:
        params["track_name"] = track
        if artist:
            params["artist_name"] = artist
    else:
        return []
    items = await _search_catalog_items(params)
    found: List[TrackCandidate] = []
    seen: set[int] = set()
    for item in items:
        if not isinstance(item, dict):
            continue
        candidate = _to_candidate(item, require_lyrics=False)
        if not candidate or candidate.id in seen:
            continue
        seen.add(candidate.id)
        found.append(candidate)
        if len(found) >= 20:
            break
    return found


async def get_track(track_id: int) -> Optional[dict]:
    """Return the raw LRCLIB track, or None if it does not exist."""
    try:
        async with make_client() as client:
            response = await client.get(f"/api/get/{int(track_id)}")
            if response.status_code == 404:
                return None
            response.raise_for_status()
            data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("LRCLIB get failed: %s", exc)
        raise LyricsServiceError("get failed") from exc
    return data if isinstance(data, dict) else None


# Lyrics never change for a given LRCLIB id, so a warm function instance keeps the last tracks
# it fetched: the lyrics, translation and meaning requests for one song then hit LRCLIB once.
_TRACK_CACHE: "OrderedDict[int, dict]" = OrderedDict()
TRACK_CACHE_SIZE = 200


async def get_track_cached(track_id: int) -> Optional[dict]:
    key = int(track_id)
    if key in _TRACK_CACHE:
        _TRACK_CACHE.move_to_end(key)
        return _TRACK_CACHE[key]
    track = await get_track(key)
    if track is not None:
        _TRACK_CACHE[key] = track
        while len(_TRACK_CACHE) > TRACK_CACHE_SIZE:
            _TRACK_CACHE.popitem(last=False)
    return track


def _format_time(minutes: int, seconds: float) -> str:
    return f"{minutes}:{seconds:05.2f}"


def parse_synced(lrc: str) -> List[LyricLine]:
    """Turn LRC text ("[01:23.45] words") into lines with "m:ss.xx" times, sorted by time.

    Metadata tags like [ar:...] and empty lines are skipped. A line with several
    timestamps (repeated chorus) is emitted once per timestamp.
    """
    entries = []
    for raw in (lrc or "").splitlines():
        stamps = list(_LRC_TIME.finditer(raw))
        if not stamps:
            continue
        text = re.sub(r"\s{2,}", " ", _WORD_TIME.sub("", _LRC_TIME.sub("", raw))).strip()
        if not text:
            continue
        for match in stamps:
            minutes = int(match.group(1))
            seconds = float(match.group(2).replace(":", "."))
            entries.append((minutes * 60 + seconds, _format_time(minutes, seconds), text))
    entries.sort(key=lambda e: e[0])
    return [LyricLine(time=time, text=text) for _, time, text in entries]


def parse_plain(plain: str) -> List[LyricLine]:
    """Plain lyrics have no timing: every line gets an empty time."""
    return [LyricLine(time="", text=line.strip()) for line in (plain or "").splitlines() if line.strip()]


def lines_from_track(track: dict) -> tuple[List[LyricLine], bool]:
    """Best available lyrics for a track and whether they are time-synced."""
    synced = parse_synced(track.get("syncedLyrics") or "")
    if synced:
        return synced, True
    return parse_plain(track.get("plainLyrics") or ""), False
