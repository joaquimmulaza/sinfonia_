"""Multi-provider lyrics cascade: cache → LRCLIB → Lyrica → syncedlyrics (Gemini stays in main)."""
from __future__ import annotations

import asyncio
import logging
import os
import re
from dataclasses import dataclass, replace
from typing import List, Optional
from urllib.parse import quote

import httpx

from app.models import LyricLine
from app.services import cache_coordinator, lrclib
from app.services import links
from app.services.track_key import (
    artists_compatible,
    duration_compatible,
    make_track_key,
    titles_compatible,
)

logger = logging.getLogger(__name__)

_LRC_STAMP = re.compile(r"\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]")
_MIN_TEXT_CHARS = 32
_MIN_LINES = 2
_PLACEHOLDER = re.compile(
    r"\b(instrumental|lyrics?\s+not\s+found|no\s+lyrics|sorry|placeholder|lorem\s+ipsum)\b",
    re.I,
)
# A provider's "Sorry, no lyrics" note is short. Real songs say "sorry" too ("Hello", by Adele).
_MAX_PLACEHOLDER_CHARS = 200


@dataclass(frozen=True)
class ResolvedLyrics:
    lines: List[LyricLine]
    synced: bool
    title: str
    artist: str
    source: str
    track_key: str
    lrclib_id: Optional[int] = None
    video_id: Optional[str] = None
    synced_lyrics: str = ""
    plain_lyrics: str = ""
    duration: Optional[float] = None
    instrumental: bool = False

    @property
    def has_timestamps(self) -> bool:
        return self.synced


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def lyrica_timeout_seconds() -> float:
    return _env_float("LYRICA_TIMEOUT_SECONDS", 6.0)


def syncedlyrics_timeout_seconds() -> float:
    return _env_float("SYNCEDLYRICS_TIMEOUT_SECONDS", 8.0)


def syncedlyrics_enabled() -> bool:
    return os.getenv("SYNCEDLYRICS_ENABLED", "true").strip().lower() not in ("0", "false", "no", "off")


def syncedlyrics_providers() -> List[str]:
    raw = os.getenv("SYNCEDLYRICS_PROVIDERS", "NetEase,Musixmatch,Megalobiz").strip()
    if not raw:
        return []
    return [p.strip() for p in raw.split(",") if p.strip()]


def lyrica_configured() -> bool:
    return bool(os.getenv("LYRICA_API_URL", "").strip())


def syncedlyrics_available() -> bool:
    if not syncedlyrics_enabled():
        return False
    try:
        import syncedlyrics  # noqa: F401

        return True
    except ImportError:
        return False


def flatten_lyrics_text(lines: List[LyricLine]) -> str:
    return "\n".join(line.text for line in lines if (line.text or "").strip())


def is_placeholder_text(text: str) -> bool:
    cleaned = (text or "").strip()
    if not cleaned:
        return True
    if len(cleaned) <= _MAX_PLACEHOLDER_CHARS and _PLACEHOLDER.search(cleaned):
        return True
    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    if len(lines) < _MIN_LINES and len(cleaned) < _MIN_TEXT_CHARS:
        return True
    if len(cleaned) < _MIN_TEXT_CHARS and not _LRC_STAMP.search(cleaned):
        return True
    return False


def parse_lyrics_blob(text: str) -> tuple[List[LyricLine], bool, str, str]:
    """Return (lines, synced, synced_lyrics, plain_lyrics)."""
    body = (text or "").strip()
    if not body:
        return [], False, "", ""
    if _LRC_STAMP.search(body):
        lines = lrclib.parse_synced(body)
        if lines:
            return lines, True, body, ""
    plain_lines = lrclib.parse_plain(body)
    plain = body if "\n" in body else "\n".join(ln.text for ln in plain_lines)
    return plain_lines, False, "", plain


def metadata_matches(
    *,
    expected_artist: str,
    expected_title: str,
    expected_duration: float | int | None,
    provider_artist: str,
    provider_title: str,
    provider_duration: float | int | None = None,
) -> bool:
    if not titles_compatible(expected_title, provider_title):
        return False
    if not artists_compatible(expected_artist, provider_artist):
        return False
    return duration_compatible(expected_duration, provider_duration)


def validate_candidate(
    lines: List[LyricLine],
    *,
    expected_artist: str,
    expected_title: str,
    expected_duration: float | int | None = None,
    provider_artist: str = "",
    provider_title: str = "",
    provider_duration: float | int | None = None,
    require_metadata_match: bool = True,
) -> bool:
    if not lines:
        return False
    text = flatten_lyrics_text(lines)
    if is_placeholder_text(text):
        return False
    if require_metadata_match and (provider_artist or provider_title):
        return metadata_matches(
            expected_artist=expected_artist,
            expected_title=expected_title,
            expected_duration=expected_duration,
            provider_artist=provider_artist,
            provider_title=provider_title,
            provider_duration=provider_duration,
        )
    if expected_title and provider_title and require_metadata_match:
        return metadata_matches(
            expected_artist=expected_artist,
            expected_title=expected_title,
            expected_duration=expected_duration,
            provider_artist=provider_artist or expected_artist,
            provider_title=provider_title or expected_title,
            provider_duration=provider_duration,
        )
    return True


def _from_cached(cached) -> ResolvedLyrics:
    return ResolvedLyrics(
        lines=cached.lines,
        synced=cached.synced,
        title=cached.title,
        artist=cached.artist,
        source=cached.source,
        track_key=cached.track_key,
        lrclib_id=cached.lrclib_id,
        video_id=cached.video_id,
    )


async def _try_lyrica(artist: str, title: str, duration: Optional[float]) -> Optional[ResolvedLyrics]:
    base = os.getenv("LYRICA_API_URL", "").strip().rstrip("/")
    if not base:
        return None
    url = f"{base}/lyrics/?artist={quote(artist)}&song={quote(title)}"
    timeout = lyrica_timeout_seconds()
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            response = await client.get(url)
            if response.status_code >= 400:
                return None
            payload = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.debug("Lyrica unavailable: %s", type(exc).__name__)
        return None

    lyrics_text = ""
    if isinstance(payload, dict):
        if isinstance(payload.get("lyrics"), str):
            lyrics_text = payload["lyrics"]
        elif isinstance(payload.get("data"), dict) and isinstance(payload["data"].get("lyrics"), str):
            lyrics_text = payload["data"]["lyrics"]
    if not lyrics_text.strip():
        return None

    lines, synced, synced_raw, plain_raw = parse_lyrics_blob(lyrics_text)
    got_artist = str(payload.get("artist") or (payload.get("data") or {}).get("artist") or artist) if isinstance(payload, dict) else artist
    got_title = str(payload.get("song") or payload.get("title") or (payload.get("data") or {}).get("title") or title) if isinstance(payload, dict) else title
    if not validate_candidate(
        lines,
        expected_artist=artist,
        expected_title=title,
        expected_duration=duration,
        provider_artist=got_artist,
        provider_title=got_title,
    ):
        return None
    track_key = make_track_key(artist, title, duration)
    return ResolvedLyrics(
        lines=lines,
        synced=synced,
        title=title or got_title,
        artist=artist or got_artist,
        source="lyrica",
        track_key=track_key,
        synced_lyrics=synced_raw,
        plain_lyrics=plain_raw,
        duration=duration,
    )


def _syncedlyrics_cache_dir() -> str:
    return os.getenv("SYNCEDLYRICS_CACHE_DIR", "/tmp/syncedlyrics").strip() or "/tmp/syncedlyrics"


def _configure_syncedlyrics_cache() -> None:
    """Musixmatch caches tokens under ~/.cache; on Vercel $HOME is read-only — use /tmp."""
    try:
        import pkgutil

        import syncedlyrics.providers as sl_providers
        import syncedlyrics.utils as sl_utils
    except ImportError:
        return
    from pathlib import Path

    root = Path(_syncedlyrics_cache_dir())
    root.mkdir(parents=True, exist_ok=True)

    def get_cache_path(lib_name: str = "syncedlyrics", auto_create: bool = True) -> Path:
        target = root / lib_name
        if auto_create:
            target.mkdir(parents=True, exist_ok=True)
        return target

    sl_utils.get_cache_path = get_cache_path
    for _, name, _ in pkgutil.iter_modules(sl_providers.__path__):
        mod = __import__(f"syncedlyrics.providers.{name}", fromlist=["get_cache_path"])
        if hasattr(mod, "get_cache_path"):
            mod.get_cache_path = get_cache_path


def _syncedlyrics_search(artist: str, title: str) -> Optional[str]:
    import syncedlyrics

    _configure_syncedlyrics_cache()
    query = f"{title} - {artist}".strip(" -")
    providers = syncedlyrics_providers()
    text = syncedlyrics.search(query, providers=providers)
    if text and text.strip():
        return text
    # First pass already tried every provider; a plain_only rerun would only repeat failures.
    return None


def _artist_lookup_variants(artist: str) -> List[str]:
    full = (artist or "").strip()
    if not full:
        return [""]
    primary = links.primary_artist(full)
    if primary and primary.casefold() != full.casefold():
        return [full, primary]
    return [full]


async def _try_syncedlyrics(artist: str, title: str, duration: Optional[float]) -> Optional[ResolvedLyrics]:
    if not syncedlyrics_enabled():
        return None
    try:
        raw = await asyncio.wait_for(
            asyncio.to_thread(_syncedlyrics_search, artist, title),
            timeout=syncedlyrics_timeout_seconds(),
        )
    except (asyncio.TimeoutError, Exception) as exc:
        logger.debug("syncedlyrics failed: %s", type(exc).__name__)
        return None
    if not raw:
        return None
    lines, synced, synced_raw, plain_raw = parse_lyrics_blob(raw)
    if not validate_candidate(
        lines,
        expected_artist=artist,
        expected_title=title,
        expected_duration=duration,
        provider_artist=artist,
        provider_title=title,
        require_metadata_match=False,
    ):
        return None
    track_key = make_track_key(artist, title, duration)
    return ResolvedLyrics(
        lines=lines,
        synced=synced,
        title=title,
        artist=artist,
        source="syncedlyrics",
        track_key=track_key,
        synced_lyrics=synced_raw,
        plain_lyrics=plain_raw,
        duration=duration,
    )


def _from_lrclib_track(track: dict) -> Optional[ResolvedLyrics]:
    if track.get("instrumental"):
        return None
    lines, synced = lrclib.lines_from_track(track)
    title = str(track.get("trackName") or track.get("name") or "")
    artist = str(track.get("artistName") or "")
    duration = track.get("duration")
    if not validate_candidate(
        lines,
        expected_artist=artist,
        expected_title=title,
        expected_duration=duration,
        provider_artist=artist,
        provider_title=title,
        require_metadata_match=False,
    ):
        return None
    track_key = make_track_key(artist, title, duration)
    synced_raw = str(track.get("syncedLyrics") or "")
    plain_raw = str(track.get("plainLyrics") or "")
    return ResolvedLyrics(
        lines=lines,
        synced=synced,
        title=title,
        artist=artist,
        source="lrclib",
        track_key=track_key,
        lrclib_id=int(track["id"]) if track.get("id") is not None else None,
        synced_lyrics=synced_raw,
        plain_lyrics=plain_raw,
        duration=float(duration) if duration is not None else None,
    )


async def _search_lrclib_metadata(artist: str, title: str, duration: Optional[float]) -> Optional[ResolvedLyrics]:
    for artist_try in _artist_lookup_variants(artist):
        query = f"{artist_try} {title}".strip()
        if not query:
            continue
        try:
            candidates = await lrclib.search_with_text(query)
        except lrclib.LyricsServiceError:
            return None
        hit = _pick_lrclib_candidate(
            candidates,
            artist=artist,
            title=title,
            duration=duration,
        )
        if hit:
            return hit
    return None


def _pick_lrclib_candidate(
    candidates,
    *,
    artist: str,
    title: str,
    duration: Optional[float],
) -> Optional[ResolvedLyrics]:
    for candidate, text in candidates:
        lines, synced, synced_raw, plain_raw = parse_lyrics_blob(text)
        if not lines:
            lines, synced = lrclib.lines_from_track(
                {"syncedLyrics": synced_raw, "plainLyrics": plain_raw, "trackName": candidate.title, "artistName": candidate.artist}
            )
        if not validate_candidate(
            lines,
            expected_artist=artist,
            expected_title=title,
            expected_duration=duration,
            provider_artist=candidate.artist,
            provider_title=candidate.title,
            provider_duration=candidate.duration,
        ):
            continue
        track_key = make_track_key(artist, title, duration or candidate.duration)
        return ResolvedLyrics(
            lines=lines,
            synced=synced,
            title=title or candidate.title,
            artist=artist or candidate.artist,
            source="lrclib",
            track_key=track_key,
            lrclib_id=candidate.id,
            synced_lyrics=synced_raw,
            plain_lyrics=plain_raw,
            duration=float(duration) if duration is not None else candidate.duration,
        )
    return None


async def _alternate_providers(artist: str, title: str, duration: Optional[float]) -> Optional[ResolvedLyrics]:
    for artist_try in _artist_lookup_variants(artist):
        hit = await _try_lyrica(artist_try, title, duration)
        if hit:
            return replace(hit, artist=artist or hit.artist)
        hit = await _try_syncedlyrics(artist_try, title, duration)
        if hit:
            return replace(hit, artist=artist or hit.artist)
    return None


async def persist_resolved(resolved: ResolvedLyrics) -> None:
    await cache_coordinator.store_lyrics_layers(
        track_key=resolved.track_key,
        title=resolved.title,
        artist=resolved.artist,
        lines=resolved.lines,
        synced=resolved.synced,
        source=resolved.source,
        lrclib_id=resolved.lrclib_id,
        video_id=resolved.video_id,
        synced_lyrics=resolved.synced_lyrics,
        plain_lyrics=resolved.plain_lyrics,
        duration=resolved.duration,
    )


async def resolve_for_lrclib_id(track_id: int) -> Optional[ResolvedLyrics]:
    """Cache → LRCLIB by id → Lyrica → syncedlyrics."""
    if track_id <= 0:
        return None

    cached = await cache_coordinator.lyrics_lookup(lrclib_id=track_id)
    if cached and cached.lines:
        return _from_cached(cached)
    logger.info("lyrics_cache outcome=miss lrclib_id=%s", track_id)

    try:
        track = await lrclib.get_track_cached(track_id)
    except lrclib.LyricsServiceError:
        raise

    if track is None:
        return None

    if track.get("instrumental"):
        return ResolvedLyrics(
            lines=[],
            synced=False,
            title=str(track.get("trackName") or ""),
            artist=str(track.get("artistName") or ""),
            source="lrclib",
            track_key=make_track_key(
                str(track.get("artistName") or ""),
                str(track.get("trackName") or ""),
                track.get("duration"),
            ),
            lrclib_id=track_id,
            duration=float(track["duration"]) if track.get("duration") is not None else None,
            instrumental=True,
        )

    resolved = _from_lrclib_track(track)
    if resolved:
        await persist_resolved(resolved)
        logger.info(
            "lyrics_resolve source=%s track_key=%s lrclib_id=%s has_timestamps=%s",
            resolved.source,
            resolved.track_key,
            resolved.lrclib_id,
            resolved.has_timestamps,
        )
        return resolved

    artist = str(track.get("artistName") or "")
    title = str(track.get("trackName") or "")
    duration = float(track["duration"]) if track.get("duration") is not None else None
    alt = await _alternate_providers(artist, title, duration)
    if alt:
        alt = replace(alt, lrclib_id=track_id, title=title or alt.title, artist=artist or alt.artist)
        await persist_resolved(alt)
        logger.info(
            "lyrics_resolve source=%s track_key=%s lrclib_id=%s has_timestamps=%s",
            alt.source,
            alt.track_key,
            alt.lrclib_id,
            alt.has_timestamps,
        )
    return alt


async def resolve_for_metadata(
    *,
    artist: str,
    title: str,
    duration: Optional[float] = None,
    video_id: Optional[str] = None,
    track_key: Optional[str] = None,
) -> Optional[ResolvedLyrics]:
    """Cache → LRCLIB search → Lyrica → syncedlyrics."""
    tk = track_key or make_track_key(artist, title, duration)
    duration_seconds = int(duration) if duration is not None else None
    cached = await cache_coordinator.lyrics_lookup(
        track_key=tk, video_id=video_id, duration_seconds=duration_seconds
    )
    if cached and cached.lines:
        return _from_cached(cached)

    resolved = await _search_lrclib_metadata(artist, title, duration)
    if not resolved:
        resolved = await _alternate_providers(artist, title, duration)
    if not resolved:
        return None

    resolved = replace(
        resolved,
        video_id=video_id or resolved.video_id,
        track_key=tk,
        title=title or resolved.title,
        artist=artist or resolved.artist,
    )
    await persist_resolved(resolved)
    return resolved