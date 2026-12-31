"""L2 persistent cache: lyrics and Gemini analysis in Supabase (PostgREST), with in-memory fallback."""
from __future__ import annotations

import logging
import os
import re
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any, List, Optional

import httpx

from app.models import ExpressionNote, LyricLine, Meaning
from app.services import lrclib
from app.services.track_key import make_track_key

logger = logging.getLogger(__name__)

LYRICS_TABLE = "lyrics_cache"
ANALYSIS_TABLE = "analysis_cache"
TIMEOUT_SECONDS = 5.0
MEMORY_SIZE = 200
_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


@dataclass(frozen=True)
class CachedLyrics:
    track_key: str
    title: str
    artist: str
    synced: bool
    lines: List[LyricLine]
    source: str
    has_word_timing: bool = False
    lrclib_id: Optional[int] = None
    video_id: Optional[str] = None


@dataclass(frozen=True)
class CachedTranslation:
    translation: List[LyricLine]
    same_language: bool


@dataclass(frozen=True)
class CachedMeaning:
    meaning: Meaning
    expressions: List[ExpressionNote]
    same_language: bool


@dataclass(frozen=True)
class CachedAnalysis:
    translation: List[LyricLine]
    meaning: Meaning
    expressions: List[ExpressionNote]
    same_language: bool


_MEMORY_LYRICS: "OrderedDict[str, CachedLyrics]" = OrderedDict()
_MEMORY_BY_LRCLIB: dict[int, str] = {}
_MEMORY_BY_VIDEO: dict[str, str] = {}
_MEMORY_ANALYSIS: "OrderedDict[tuple[str, str], dict[str, Any]]" = OrderedDict()


def supabase_settings() -> Optional[tuple[str, str]]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if not url.startswith("https://") or not key:
        return None
    return url, key


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=False)


def _headers(key: str) -> dict:
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def lines_have_timestamps(lines: List[LyricLine]) -> bool:
    """True when lyrics can be followed in time: at least one line has a real start stamp.

    Line timestamps are independent of word-level timing. Plain lyrics use an empty `time`.
    """
    return any((line.time or "").strip() for line in lines)


def existing_has_synced_lyrics(cached: CachedLyrics) -> bool:
    return bool(cached.synced or cached.has_word_timing or lines_have_timestamps(cached.lines))


def would_downgrade_synced(existing: Optional[CachedLyrics], *, synced: bool) -> bool:
    """Plain-text (or unsynced) writes must not replace synced cache entries."""
    return existing is not None and existing_has_synced_lyrics(existing) and not synced


def _remember_lyrics(cached: CachedLyrics) -> None:
    _MEMORY_LYRICS[cached.track_key] = cached
    _MEMORY_LYRICS.move_to_end(cached.track_key)
    if cached.lrclib_id is not None:
        lid = int(cached.lrclib_id)
        previous_key = _MEMORY_BY_LRCLIB.get(lid)
        previous = _MEMORY_LYRICS.get(previous_key) if previous_key else None
        # A plain row must not steal the id mapping from lyrics that already have timestamps.
        if not (
            previous is not None
            and previous_key != cached.track_key
            and existing_has_synced_lyrics(previous)
            and not existing_has_synced_lyrics(cached)
        ):
            _MEMORY_BY_LRCLIB[lid] = cached.track_key
    if cached.video_id:
        _MEMORY_BY_VIDEO[cached.video_id] = cached.track_key
    while len(_MEMORY_LYRICS) > MEMORY_SIZE:
        old_key, _ = _MEMORY_LYRICS.popitem(last=False)
        for lid, tk in list(_MEMORY_BY_LRCLIB.items()):
            if tk == old_key:
                del _MEMORY_BY_LRCLIB[lid]
        for vid, tk in list(_MEMORY_BY_VIDEO.items()):
            if tk == old_key:
                del _MEMORY_BY_VIDEO[vid]


def _remember_analysis(track_key: str, lang: str, row: dict[str, Any]) -> None:
    key = (track_key, lang)
    _MEMORY_ANALYSIS[key] = row
    _MEMORY_ANALYSIS.move_to_end(key)
    while len(_MEMORY_ANALYSIS) > MEMORY_SIZE:
        _MEMORY_ANALYSIS.popitem(last=False)


def _lines_from_row(row: dict) -> tuple[List[LyricLine], bool]:
    raw_lines = row.get("lines")
    if raw_lines:
        lines = [LyricLine.model_validate(line) for line in raw_lines]
        return lines, bool(row.get("has_word_timing")) or any(line.words for line in lines)
    synced_text = row.get("synced_lyrics") or ""
    if synced_text.strip():
        lines = lrclib.parse_synced(synced_text)
        return lines, any(line.words for line in lines)
    plain = row.get("plain_lyrics") or ""
    return lrclib.parse_plain(plain), False


def _row_to_cached(row: dict) -> Optional[CachedLyrics]:
    track_key = str(row.get("track_key") or "")
    if not track_key:
        return None
    lines, word_timing = _lines_from_row(row)
    if not lines:
        return None
    # L2 stores has_word_timing, not a synced column. Line stamps decide karaoke/follow-along.
    synced = lines_have_timestamps(lines)
    return CachedLyrics(
        track_key=track_key,
        title=str(row.get("title") or ""),
        artist=str(row.get("artist") or ""),
        synced=synced,
        lines=lines,
        source=str(row.get("source") or "lrclib"),
        has_word_timing=word_timing,
        lrclib_id=int(row["lrclib_id"]) if row.get("lrclib_id") is not None else None,
        video_id=str(row["video_id"]) if row.get("video_id") else None,
    )


def with_line_sync(cached: CachedLyrics) -> CachedLyrics:
    """Recompute `synced` from line timestamps so stale cache flags cannot leak to the API."""
    synced = lines_have_timestamps(cached.lines)
    word_timing = bool(cached.has_word_timing) or any(line.words for line in cached.lines)
    if cached.synced == synced and cached.has_word_timing == word_timing:
        return cached
    return CachedLyrics(
        track_key=cached.track_key,
        title=cached.title,
        artist=cached.artist,
        synced=synced,
        lines=cached.lines,
        source=cached.source,
        has_word_timing=word_timing,
        lrclib_id=cached.lrclib_id,
        video_id=cached.video_id,
    )


async def get_lyrics_by_track_key(track_key: str) -> Optional[CachedLyrics]:
    if track_key in _MEMORY_LYRICS:
        _MEMORY_LYRICS.move_to_end(track_key)
        return with_line_sync(_MEMORY_LYRICS[track_key])
    config = supabase_settings()
    if not config:
        return None
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{LYRICS_TABLE}",
                params={"track_key": f"eq.{track_key}", "select": "*", "limit": "1"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Lyrics cache read failed: %s", type(exc).__name__)
        return None
    if not rows:
        return None
    cached = _row_to_cached(rows[0])
    if cached:
        _remember_lyrics(cached)
    return cached


async def get_lyrics_by_lrclib_id(lrclib_id: int) -> Optional[CachedLyrics]:
    lid = int(lrclib_id)
    tk = _MEMORY_BY_LRCLIB.get(lid)
    memory_hit = with_line_sync(_MEMORY_LYRICS[tk]) if tk and tk in _MEMORY_LYRICS else None
    if memory_hit and existing_has_synced_lyrics(memory_hit):
        return memory_hit
    config = supabase_settings()
    if not config:
        return memory_hit
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{LYRICS_TABLE}",
                params={"lrclib_id": f"eq.{lid}", "select": "*", "limit": "1"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Lyrics cache lrclib lookup failed: %s", type(exc).__name__)
        return memory_hit
    if not rows:
        return memory_hit
    cached = _row_to_cached(rows[0])
    if cached and (
        memory_hit is None
        or existing_has_synced_lyrics(cached)
        or not existing_has_synced_lyrics(memory_hit)
    ):
        _remember_lyrics(cached)
        return cached
    return memory_hit or cached


async def get_lyrics_by_video_id(video_id: str) -> Optional[CachedLyrics]:
    if not _VIDEO_ID.match(video_id or ""):
        return None
    tk = _MEMORY_BY_VIDEO.get(video_id)
    if tk and tk in _MEMORY_LYRICS:
        return with_line_sync(_MEMORY_LYRICS[tk])
    config = supabase_settings()
    if not config:
        return None
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{LYRICS_TABLE}",
                params={"video_id": f"eq.{video_id}", "select": "*", "limit": "1"},
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Lyrics cache video lookup failed: %s", type(exc).__name__)
        return None
    if not rows:
        return None
    cached = _row_to_cached(rows[0])
    if cached:
        _remember_lyrics(cached)
    return cached


async def save_lyrics(
    *,
    track_key: str,
    title: str,
    artist: str,
    lines: List[LyricLine],
    synced: bool,
    source: str,
    lrclib_id: Optional[int] = None,
    video_id: Optional[str] = None,
    synced_lyrics: str = "",
    plain_lyrics: str = "",
    duration: float | None = None,
) -> bool:
    if not lines:
        return False
    existing = await get_lyrics_by_track_key(track_key)
    # Guard on the incoming lines, not a stale caller flag: plain text must not replace synced cache.
    incoming_synced = lines_have_timestamps(lines)
    if would_downgrade_synced(existing, synced=incoming_synced):
        logger.info(
            "lyrics_cache skip_downgrade track_key=%s existing_lrclib_id=%s new_lrclib_id=%s",
            track_key,
            existing.lrclib_id if existing else None,
            lrclib_id,
        )
        return False
    has_word_timing = any(line.words for line in lines)
    # Persist the flag the lines actually support, so L1/memory never keep a stale synced=false.
    synced = incoming_synced
    cached = CachedLyrics(
        track_key=track_key,
        title=title,
        artist=artist,
        synced=synced,
        lines=list(lines),
        source=source,
        has_word_timing=has_word_timing,
        lrclib_id=lrclib_id,
        video_id=video_id if video_id and _VIDEO_ID.match(video_id) else None,
    )
    _remember_lyrics(cached)
    config = supabase_settings()
    if not config:
        return True
    url, key = config
    from app.services.track_key import duration_bucket

    row = {
        "track_key": track_key,
        "title": title,
        "artist": artist,
        "duration_bucket": duration_bucket(duration),
        "synced_lyrics": synced_lyrics or None,
        "plain_lyrics": plain_lyrics or None,
        "lines": [line.model_dump() for line in lines],
        "has_word_timing": has_word_timing,
        "source": source,
        "lrclib_id": lrclib_id,
        "video_id": video_id if video_id and _VIDEO_ID.match(video_id) else None,
    }
    try:
        async with make_client() as client:
            response = await client.post(
                f"{url}/rest/v1/{LYRICS_TABLE}",
                json=row,
                headers={**_headers(key), "Prefer": "resolution=merge-duplicates,return=minimal"},
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Lyrics cache write failed: %s", type(exc).__name__)
        # The row did not land in L2. Callers must not publish this entry to L1,
        # or a plain write can hide a synced row that already owns this lrclib id.
        return False
    return True


def save_lyrics_from_lrclib_track(track: dict, lines: List[LyricLine], synced: bool) -> str:
    title = str(track.get("trackName") or track.get("name") or "")
    artist = str(track.get("artistName") or "")
    duration = track.get("duration")
    track_key = make_track_key(artist, title, duration)
    return track_key


async def persist_lrclib_track(track: dict, lines: List[LyricLine], synced: bool) -> str:
    track_key = save_lyrics_from_lrclib_track(track, lines, synced)
    await save_lyrics(
        track_key=track_key,
        title=str(track.get("trackName") or track.get("name") or ""),
        artist=str(track.get("artistName") or ""),
        lines=lines,
        synced=synced,
        source="lrclib",
        lrclib_id=int(track["id"]) if track.get("id") is not None else None,
        synced_lyrics=str(track.get("syncedLyrics") or ""),
        plain_lyrics=str(track.get("plainLyrics") or ""),
        duration=track.get("duration"),
    )
    return track_key


async def _fetch_analysis_row(track_key: str, lang: str) -> Optional[dict]:
    mem_key = (track_key, lang)
    if mem_key in _MEMORY_ANALYSIS:
        _MEMORY_ANALYSIS.move_to_end(mem_key)
        return _MEMORY_ANALYSIS[mem_key]
    config = supabase_settings()
    if not config:
        return None
    url, key = config
    try:
        async with make_client() as client:
            response = await client.get(
                f"{url}/rest/v1/{ANALYSIS_TABLE}",
                params={
                    "track_key": f"eq.{track_key}",
                    "lang": f"eq.{lang}",
                    "select": "*",
                    "limit": "1",
                },
                headers=_headers(key),
            )
            response.raise_for_status()
            rows = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Analysis cache read failed: %s", type(exc).__name__)
        return None
    if not rows:
        return None
    row = rows[0]
    _remember_analysis(track_key, lang, row)
    return row


async def get_translation(track_key: str, lang: str) -> Optional[CachedTranslation]:
    row = await _fetch_analysis_row(track_key, lang)
    if not row or row.get("translation") is None:
        return None
    try:
        translation = [LyricLine.model_validate(line) for line in row["translation"]]
    except (ValueError, TypeError):
        return None
    return CachedTranslation(
        translation=translation,
        same_language=bool(row.get("translation_same_language")),
    )


async def get_meaning(track_key: str, lang: str) -> Optional[CachedMeaning]:
    row = await _fetch_analysis_row(track_key, lang)
    if not row or row.get("meaning") is None:
        return None
    try:
        meaning = Meaning.model_validate(row["meaning"])
        expressions = [ExpressionNote.model_validate(x) for x in row.get("expressions") or []]
    except (ValueError, TypeError):
        return None
    return CachedMeaning(
        meaning=meaning,
        expressions=expressions,
        same_language=bool(row.get("meaning_same_language")),
    )


async def get_full_analysis(track_key: str, lang: str) -> Optional[CachedAnalysis]:
    row = await _fetch_analysis_row(track_key, lang)
    if not row or row.get("translation") is None or row.get("meaning") is None:
        return None
    try:
        translation = [LyricLine.model_validate(line) for line in row["translation"]]
        meaning = Meaning.model_validate(row["meaning"])
        expressions = [ExpressionNote.model_validate(x) for x in row.get("expressions") or []]
    except (ValueError, TypeError):
        return None
    return CachedAnalysis(
        translation=translation,
        meaning=meaning,
        expressions=expressions,
        same_language=bool(row.get("same_language")),
    )


async def _upsert_analysis(track_key: str, lang: str, patch: dict[str, Any]) -> None:
    mem_key = (track_key, lang)
    merged = {**_MEMORY_ANALYSIS.get(mem_key, {}), **patch, "track_key": track_key, "lang": lang}
    _remember_analysis(track_key, lang, merged)
    config = supabase_settings()
    if not config:
        return
    url, key = config
    try:
        async with make_client() as client:
            response = await client.post(
                f"{url}/rest/v1/{ANALYSIS_TABLE}",
                json=merged,
                headers={**_headers(key), "Prefer": "resolution=merge-duplicates,return=minimal"},
            )
            response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Analysis cache write failed: %s", type(exc).__name__)


async def save_translation(track_key: str, lang: str, translation: List[LyricLine], same_language: bool) -> None:
    await _upsert_analysis(
        track_key,
        lang,
        {
            "translation": [line.model_dump() for line in translation],
            "translation_same_language": same_language,
        },
    )


async def save_meaning(
    track_key: str, lang: str, meaning: Meaning, expressions: List[ExpressionNote], same_language: bool
) -> None:
    await _upsert_analysis(
        track_key,
        lang,
        {
            "meaning": meaning.model_dump(),
            "expressions": [note.model_dump() for note in expressions],
            "meaning_same_language": same_language,
        },
    )


async def save_full_analysis(
    track_key: str,
    lang: str,
    translation: List[LyricLine],
    meaning: Meaning,
    expressions: List[ExpressionNote],
    same_language: bool,
) -> None:
    await _upsert_analysis(
        track_key,
        lang,
        {
            "translation": [line.model_dump() for line in translation],
            "meaning": meaning.model_dump(),
            "expressions": [note.model_dump() for note in expressions],
            "same_language": same_language,
            "translation_same_language": same_language,
            "meaning_same_language": same_language,
        },
    )