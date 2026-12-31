"""Cache-aside helpers: L1 Redis, L2 Supabase, then origin."""
from __future__ import annotations

import logging
from typing import List, Optional, Tuple

from app.models import AnalysisResponse, ExpressionNote, LyricLine, Meaning, TranslationResponse, MeaningResponse
from app.services import cache_store, redis_cache
from app.services.gemini_service import is_transcription_partial
from app.services.track_key import make_track_key

logger = logging.getLogger(__name__)

_GEMINI_CACHE_SOURCES = frozenset({"gemini", "gemini_video"})


def _accept_cached_lyrics(
    hit: Optional[cache_store.CachedLyrics], duration_seconds: int | None
) -> Optional[cache_store.CachedLyrics]:
    if hit is None or duration_seconds is None:
        return hit
    if hit.source not in _GEMINI_CACHE_SOURCES:
        return hit
    if not is_transcription_partial(hit.lines, duration_seconds):
        return hit
    logger.info(
        "lyrics_cache outcome=ignore_partial_gemini track_key=%s video_id=%s line_count=%s duration=%s source=%s",
        hit.track_key,
        hit.video_id,
        len(hit.lines),
        duration_seconds,
        hit.source,
    )
    return None


def _log_lyrics_cache_hit(outcome: str, hit: cache_store.CachedLyrics) -> None:
    logger.info(
        "lyrics_cache outcome=%s track_key=%s lrclib_id=%s has_timestamps=%s source=%s",
        outcome,
        hit.track_key,
        hit.lrclib_id,
        hit.synced,
        hit.source,
    )


async def backfill_lyrics_l1(cached: cache_store.CachedLyrics) -> None:
    await redis_cache.set_json(
        redis_cache.lyrics_key(cached.track_key),
        {
            "title": cached.title,
            "artist": cached.artist,
            "synced": cached.synced,
            "lines": [line.model_dump() for line in cached.lines],
            "source": cached.source,
            "lrclib_id": cached.lrclib_id,
            "video_id": cached.video_id,
        },
        redis_cache.DEFAULT_LYRICS_TTL,
    )
    if cached.lrclib_id is not None:
        mapped_key = await redis_cache.get_string(redis_cache.lrclib_track_key(cached.lrclib_id))
        mapped = await read_lyrics_l1(mapped_key) if mapped_key else None
        plain_would_hide_synced = (
            mapped is not None
            and mapped_key != cached.track_key
            and cache_store.existing_has_synced_lyrics(mapped)
            and not cache_store.existing_has_synced_lyrics(cached)
        )
        if not plain_would_hide_synced:
            await redis_cache.set_string(
                redis_cache.lrclib_track_key(cached.lrclib_id),
                cached.track_key,
                redis_cache.DEFAULT_LYRICS_TTL,
            )


async def read_lyrics_l1(track_key: str) -> Optional[cache_store.CachedLyrics]:
    raw = await redis_cache.get_json(redis_cache.lyrics_key(track_key))
    if not raw or not isinstance(raw, dict):
        return None
    lines = [LyricLine.model_validate(line) for line in raw.get("lines") or []]
    if not lines:
        return None
    cached = cache_store.with_line_sync(
        cache_store.CachedLyrics(
            track_key=track_key,
            title=str(raw.get("title") or ""),
            artist=str(raw.get("artist") or ""),
            synced=bool(raw.get("synced")),
            lines=lines,
            source=str(raw.get("source") or "lrclib"),
            lrclib_id=raw.get("lrclib_id"),
            video_id=raw.get("video_id"),
        )
    )
    if bool(raw.get("synced")) != cached.synced:
        await backfill_lyrics_l1(cached)
    return cached


async def lyrics_lookup(
    *,
    track_key: Optional[str] = None,
    lrclib_id: Optional[int] = None,
    video_id: Optional[str] = None,
    duration_seconds: int | None = None,
) -> Optional[cache_store.CachedLyrics]:
    if track_key:
        hit = _accept_cached_lyrics(await read_lyrics_l1(track_key), duration_seconds)
        if hit:
            _log_lyrics_cache_hit("l1_hit", hit)
            return hit
        hit = _accept_cached_lyrics(await cache_store.get_lyrics_by_track_key(track_key), duration_seconds)
        if hit:
            await backfill_lyrics_l1(hit)
            _log_lyrics_cache_hit("l2_hit", hit)
            return hit
    if lrclib_id is not None:
        mapped_key = await redis_cache.get_string(redis_cache.lrclib_track_key(lrclib_id))
        l1_hit = None
        if mapped_key:
            l1_hit = _accept_cached_lyrics(await read_lyrics_l1(mapped_key), duration_seconds)
            if l1_hit and cache_store.existing_has_synced_lyrics(l1_hit):
                _log_lyrics_cache_hit("l1_hit", l1_hit)
                return l1_hit
        # A plain L1 mapping can be stale: L2 may already hold the synced upgrade for this id.
        hit = _accept_cached_lyrics(await cache_store.get_lyrics_by_lrclib_id(lrclib_id), duration_seconds)
        if hit and (l1_hit is None or cache_store.existing_has_synced_lyrics(hit)):
            await backfill_lyrics_l1(hit)
            _log_lyrics_cache_hit("l2_hit", hit)
            return hit
        if l1_hit:
            _log_lyrics_cache_hit("l1_hit", l1_hit)
            return l1_hit
        if hit:
            await backfill_lyrics_l1(hit)
            _log_lyrics_cache_hit("l2_hit", hit)
            return hit
    if video_id:
        hit = _accept_cached_lyrics(await cache_store.get_lyrics_by_video_id(video_id), duration_seconds)
        if hit:
            await backfill_lyrics_l1(hit)
            _log_lyrics_cache_hit("l2_hit", hit)
            return hit
    return None


async def store_lyrics_layers(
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
) -> None:
    synced = cache_store.lines_have_timestamps(lines)
    stored = await cache_store.save_lyrics(
        track_key=track_key,
        title=title,
        artist=artist,
        lines=lines,
        synced=synced,
        source=source,
        lrclib_id=lrclib_id,
        video_id=video_id,
        synced_lyrics=synced_lyrics,
        plain_lyrics=plain_lyrics,
        duration=duration,
    )
    if not stored:
        return
    await backfill_lyrics_l1(
        cache_store.CachedLyrics(
            track_key=track_key,
            title=title,
            artist=artist,
            synced=synced,
            lines=lines,
            source=source,
            lrclib_id=lrclib_id,
            video_id=video_id,
        )
    )


async def read_translation(track_key: str, lang: str) -> Optional[TranslationResponse]:
    raw = await redis_cache.get_json(redis_cache.analysis_translation_key(track_key, lang))
    if raw and isinstance(raw, dict) and raw.get("translation") is not None:
        lines = [LyricLine.model_validate(line) for line in raw["translation"]]
        return TranslationResponse(translation=lines, same_language=bool(raw.get("same_language")))
    cached = await cache_store.get_translation(track_key, lang)
    if not cached:
        return None
    response = TranslationResponse(translation=cached.translation, same_language=cached.same_language)
    await redis_cache.set_json(
        redis_cache.analysis_translation_key(track_key, lang),
        response.model_dump(),
        redis_cache.DEFAULT_ANALYSIS_TTL,
    )
    return response


async def write_translation(track_key: str, lang: str, response: TranslationResponse) -> None:
    await cache_store.save_translation(track_key, lang, response.translation, response.same_language)
    await redis_cache.set_json(
        redis_cache.analysis_translation_key(track_key, lang),
        response.model_dump(),
        redis_cache.DEFAULT_ANALYSIS_TTL,
    )


async def read_meaning(track_key: str, lang: str) -> Optional[MeaningResponse]:
    raw = await redis_cache.get_json(redis_cache.analysis_meaning_key(track_key, lang))
    if raw and isinstance(raw, dict) and raw.get("meaning") is not None:
        return MeaningResponse(
            meaning=Meaning.model_validate(raw["meaning"]),
            expressions=[ExpressionNote.model_validate(x) for x in raw.get("expressions") or []],
            same_language=bool(raw.get("same_language")),
        )
    cached = await cache_store.get_meaning(track_key, lang)
    if not cached:
        return None
    response = MeaningResponse(
        meaning=cached.meaning,
        expressions=cached.expressions,
        same_language=cached.same_language,
    )
    await redis_cache.set_json(
        redis_cache.analysis_meaning_key(track_key, lang),
        response.model_dump(),
        redis_cache.DEFAULT_ANALYSIS_TTL,
    )
    return response


async def write_meaning(track_key: str, lang: str, response: MeaningResponse) -> None:
    await cache_store.save_meaning(
        track_key, lang, response.meaning, response.expressions, response.same_language
    )
    await redis_cache.set_json(
        redis_cache.analysis_meaning_key(track_key, lang),
        response.model_dump(),
        redis_cache.DEFAULT_ANALYSIS_TTL,
    )


async def read_full_analysis(track_key: str, lang: str) -> Optional[AnalysisResponse]:
    raw = await redis_cache.get_json(redis_cache.analysis_full_key(track_key, lang))
    if raw and isinstance(raw, dict):
        try:
            return AnalysisResponse.model_validate(raw)
        except ValueError:
            pass
    cached = await cache_store.get_full_analysis(track_key, lang)
    if not cached:
        return None
    result = AnalysisResponse(
        lyrics=[],  # caller fills lyrics
        translation=cached.translation,
        meaning=cached.meaning,
        expressions=cached.expressions,
        same_language=cached.same_language,
        source="lrclib",
    )
    await redis_cache.set_json(
        redis_cache.analysis_full_key(track_key, lang),
        result.model_dump(),
        redis_cache.DEFAULT_ANALYSIS_TTL,
    )
    return result


async def write_full_analysis(track_key: str, lang: str, result: AnalysisResponse) -> None:
    await cache_store.save_full_analysis(
        track_key,
        lang,
        result.translation,
        result.meaning,
        result.expressions,
        result.same_language,
    )
    await redis_cache.set_json(
        redis_cache.analysis_full_key(track_key, lang),
        result.model_dump(),
        redis_cache.DEFAULT_ANALYSIS_TTL,
    )


def track_key_for(artist: str, title: str, duration: float | int | None = None) -> str:
    return make_track_key(artist, title, duration)