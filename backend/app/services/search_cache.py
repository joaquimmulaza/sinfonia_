"""Query cache: normalized key -> confirmed track. Failures stay distinct from misses."""
from __future__ import annotations

import hashlib
import time
from typing import Any, Optional

from app.services import redis_cache

HIT_TTL_SECONDS = 7 * 24 * 60 * 60
NEGATIVE_TTL_SECONDS = 90
# v2: ignore hits stored before the MusicBrainz matcher required title and artist.
PREFIX = "sinfonia:q:v2:"
META_PREFIX = "sinfonia:meta:v2:"
SYNTHETIC_BASE = 1_500_000_000

_MEMORY: dict[str, tuple[Any, float]] = {}
_META: dict[int, tuple[dict, float]] = {}


def query_hash(key: str) -> str:
    return hashlib.sha256((key or "").encode("utf-8")).hexdigest()[:32]


def cache_key(key: str) -> str:
    return f"{PREFIX}{query_hash(key)}"


def _purge(now: float) -> None:
    for store in (_MEMORY,):
        for key, (_, expiry) in list(store.items()):
            if expiry <= now:
                del store[key]
    for key, (_, expiry) in list(_META.items()):
        if expiry <= now:
            del _META[key]


def synthetic_id(artist: str, title: str, duration: Optional[float] = None) -> int:
    from app.services.track_key import make_track_key

    digest = make_track_key(artist, title, duration)
    return SYNTHETIC_BASE + (int(digest[:8], 16) % 400_000_000)


def is_synthetic(track_id: int) -> bool:
    return int(track_id) >= SYNTHETIC_BASE


async def remember_hit(key: str, payload: dict) -> None:
    if not key:
        return
    now = time.time()
    _purge(now)
    redis_key = cache_key(key)
    _MEMORY[redis_key] = (payload, now + HIT_TTL_SECONDS)
    await redis_cache.set_json(redis_key, payload, HIT_TTL_SECONDS)


async def remember_miss(key: str) -> None:
    if not key:
        return
    now = time.time()
    _purge(now)
    redis_key = cache_key(key)
    payload = {"miss": True}
    _MEMORY[redis_key] = (payload, now + NEGATIVE_TTL_SECONDS)
    await redis_cache.set_json(redis_key, payload, NEGATIVE_TTL_SECONDS)


async def lookup(key: str) -> Optional[dict]:
    if not key:
        return None
    now = time.time()
    _purge(now)
    redis_key = cache_key(key)
    remote = await redis_cache.get_json(redis_key)
    if isinstance(remote, dict):
        return remote
    entry = _MEMORY.get(redis_key)
    if entry and entry[1] > now:
        return entry[0]
    return None


async def remember_metadata(track_id: int, payload: dict) -> None:
    now = time.time()
    _purge(now)
    _META[int(track_id)] = (payload, now + HIT_TTL_SECONDS)
    await redis_cache.set_json(f"{META_PREFIX}{int(track_id)}", payload, HIT_TTL_SECONDS)


async def metadata_for(track_id: int) -> Optional[dict]:
    now = time.time()
    _purge(now)
    remote = await redis_cache.get_json(f"{META_PREFIX}{int(track_id)}")
    if isinstance(remote, dict):
        return remote
    entry = _META.get(int(track_id))
    if entry and entry[1] > now:
        return entry[0]
    return None


def clear_memory() -> None:
    _MEMORY.clear()
    _META.clear()
