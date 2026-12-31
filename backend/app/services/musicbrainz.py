"""MusicBrainz recording search used only as a metadata fallback.

One request per second, identifiable User-Agent, cached. Not a lyrics source.
Kill switch: SEARCH_METADATA_MUSICBRAINZ=0.
"""
from __future__ import annotations

import asyncio
import logging
import os
import time
from typing import Optional

import httpx

from app.services import redis_cache, search_cache

logger = logging.getLogger(__name__)

SEARCH_URL = "https://musicbrainz.org/ws/2/recording"
USER_AGENT = "Sinfonia/1.0 ( https://github.com/joaquimmulaza/sinfonia_ )"
TIMEOUT_SECONDS = 4.0
MIN_INTERVAL = 1.05
CACHE_TTL = 7 * 24 * 60 * 60

_LOCK = asyncio.Lock()
_LAST_CALL = 0.0
_MEMORY: dict[str, tuple[Optional[dict], float]] = {}


def enabled() -> bool:
    raw = os.getenv("SEARCH_METADATA_MUSICBRAINZ", "").strip().lower()
    if raw in {"0", "false", "off", "no"}:
        return False
    if raw in {"1", "true", "on", "yes"}:
        return True
    return True


def _cache_key(query: str) -> str:
    return f"sinfonia:mb:v2:{search_cache.query_hash(query)}"


async def _throttle() -> None:
    global _LAST_CALL
    async with _LOCK:
        now = time.monotonic()
        wait = MIN_INTERVAL - (now - _LAST_CALL)
        if wait > 0:
            await asyncio.sleep(wait)
        _LAST_CALL = time.monotonic()


def recording_matches_query(query: str, title: str, artist: str) -> bool:
    """Keep a MusicBrainz hit only when the query actually names that recording.

    A single shared word is not enough: "zzqxq nonexistent song 999" must not
    become the track "Nonexistent". Title-only queries may match on the title.
    Artist + title queries need both sides, or most of the query explained.
    """
    from app.services.search_normalize import fold_latin

    query_fold = fold_latin(query)
    title_fold = fold_latin(title)
    artist_fold = fold_latin(artist)
    query_tokens = {tok for tok in query_fold.split() if len(tok) > 1}
    title_tokens = {tok for tok in title_fold.split() if len(tok) > 1}
    artist_tokens = {tok for tok in artist_fold.split() if len(tok) > 1}
    if not query_tokens or not title_fold:
        return False
    title_hit = bool(title_tokens & query_tokens) or title_fold in query_fold or query_fold in title_fold
    if not title_hit:
        return False
    title_coverage = (len(title_tokens & query_tokens) / len(title_tokens)) if title_tokens else 0.0
    # One shared word is not the same song: "Slow J Carta" is not "Slow Train".
    if title_coverage < 0.75 and title_fold not in query_fold and query_fold not in title_fold:
        return False
    if title_tokens and title_tokens <= query_tokens and not (query_tokens - title_tokens):
        return True
    artist_coverage = (len(artist_tokens & query_tokens) / len(artist_tokens)) if artist_tokens else 0.0
    # A shared surname is not the same artist: "Dino d Santiago" is not "Guilherme & Santiago".
    artist_hit = bool(artist_fold and artist_fold in query_fold) or artist_coverage >= 0.75
    covered = (title_tokens | artist_tokens) & query_tokens
    coverage = len(covered) / len(query_tokens)
    return bool(artist_hit and coverage >= 0.6)


def _artist_credit(recording: dict) -> str:
    credits = recording.get("artist-credit") or []
    names = []
    for item in credits:
        if isinstance(item, dict):
            name = str(item.get("name") or (item.get("artist") or {}).get("name") or "").strip()
            if name:
                names.append(name)
        elif isinstance(item, str) and item.strip():
            names.append(item.strip())
    return " ".join(names).strip()


async def lookup(query: str) -> tuple[Optional[dict], int, Optional[str]]:
    """Return (metadata, upstream_count, error_type). error_type is set on provider failure."""
    term = (query or "").strip()
    if not term or not enabled():
        return None, 0, None

    key = _cache_key(term)
    remote = await redis_cache.get_json(key)
    if isinstance(remote, dict) and remote.get("title") and remote.get("artist"):
        if recording_matches_query(term, str(remote.get("title") or ""), str(remote.get("artist") or "")):
            return remote, 0, None
    cached = _MEMORY.get(key)
    if cached and cached[1] > time.time():
        meta = cached[0]
        if meta is None:
            return None, 0, None
        if recording_matches_query(term, str(meta.get("title") or ""), str(meta.get("artist") or "")):
            return meta, 0, None

    await _throttle()
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}) as client:
            response = await client.get(
                SEARCH_URL,
                params={"query": term, "fmt": "json", "limit": 5, "dismax": "true"},
            )
            if response.status_code == 429:
                wait_raw = (response.headers.get("Retry-After") or "").strip()
                try:
                    wait = float(wait_raw) if wait_raw else 0.0
                except ValueError:
                    wait = 0.0
                if 0 < wait <= 2.0:
                    await asyncio.sleep(wait)
                    response = await client.get(
                        SEARCH_URL,
                        params={"query": term, "fmt": "json", "limit": 5, "dismax": "true"},
                    )
                if response.status_code == 429:
                    logger.warning("search_failure failure_type=rate_limited provider=musicbrainz")
                    return None, 1, "rate_limited"
            if response.status_code >= 500:
                await _throttle()
                response = await client.get(
                    SEARCH_URL,
                    params={"query": term, "fmt": "json", "limit": 5, "dismax": "true"},
                )
            if response.status_code >= 500:
                logger.warning("search_failure failure_type=unavailable provider=musicbrainz status=%s", response.status_code)
                return None, 2, "unavailable"
            response.raise_for_status()
            payload = response.json()
    except httpx.TimeoutException:
        logger.warning("search_failure failure_type=timeout provider=musicbrainz")
        return None, 1, "timeout"
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("search_failure failure_type=error provider=musicbrainz err=%s", type(exc).__name__)
        return None, 1, "error"

    recordings = payload.get("recordings") if isinstance(payload, dict) else None
    if not isinstance(recordings, list):
        return None, 1, None
    best = None
    best_score = -1.0
    for item in recordings:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        artist = _artist_credit(item)
        if not title or not artist:
            continue
        if not recording_matches_query(term, title, artist):
            continue
        duration = None
        length = item.get("length")
        if isinstance(length, (int, float)) and length > 0:
            duration = float(length) / 1000.0
        mb_score = float(item.get("score") or 0)
        if mb_score > best_score:
            best_score = mb_score
            best = {"title": title, "artist": artist, "duration": duration, "album": None}
    if best:
        _MEMORY[key] = (best, time.time() + CACHE_TTL)
        await redis_cache.set_json(key, best, CACHE_TTL)
        return best, 1, None
    _MEMORY[key] = (None, time.time() + 90)
    return None, 1, None


def clear_memory() -> None:
    _MEMORY.clear()
