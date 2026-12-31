"""Multi-provider lyrics cascade.

Order: cache → LRCLIB → optional self-hosted Lyrica URL → Musixmatch → YouTube Music
→ NetEase → Megalobiz → Lrcmux → Genius (plain, off by default). Gemini stays in main.

Alternative sources run one at a time, never before LRCLIB, and only when LRCLIB has
no usable synced lyrics. Genius is plain text only and is tried only after every
synced source has missed.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from dataclasses import dataclass, field, replace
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
_LINE_TIME = re.compile(r"^(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)$")
_MIN_TEXT_CHARS = 32
_MIN_LINES = 2
_PLACEHOLDER = re.compile(
    r"\b(instrumental|lyrics?\s+not\s+found|no\s+lyrics|sorry|placeholder|lorem\s+ipsum)\b",
    re.I,
)
# A provider's "Sorry, no lyrics" note is short. Real songs say "sorry" too ("Hello", by Adele).
_MAX_PLACEHOLDER_CHARS = 200

# Per-source timeout for every alternative source. One constant, read at request time.
LYRICS_SOURCE_TIMEOUT_SECONDS = 4.0
# Last timestamp may sit a little past the tagged duration (fade, silence).
LYRICS_DURATION_MARGIN_SECONDS = 20.0
NEGATIVE_CACHE_TTL_SECONDS = 5 * 60

SOURCE_MUSIXMATCH = "musixmatch"
SOURCE_YTMUSIC = "ytmusic"
SOURCE_NETEASE = "netease"
SOURCE_MEGALOBIZ = "megalobiz"
SOURCE_LRCMUX = "lrcmux"
SOURCE_GENIUS = "genius"
# One constant for the sequential order after LRCLIB. LYRICS_SOURCE_ORDER can override it.
FALLBACK_SOURCES = (
    SOURCE_MUSIXMATCH,
    SOURCE_YTMUSIC,
    SOURCE_NETEASE,
    SOURCE_MEGALOBIZ,
    SOURCE_LRCMUX,
    SOURCE_GENIUS,
)
_SOURCE_ENV = {
    SOURCE_MUSIXMATCH: "LYRICS_SOURCE_MUSIXMATCH",
    SOURCE_YTMUSIC: "LYRICS_SOURCE_YTMUSIC",
    SOURCE_NETEASE: "LYRICS_SOURCE_NETEASE",
    SOURCE_MEGALOBIZ: "LYRICS_SOURCE_MEGALOBIZ",
    SOURCE_LRCMUX: "LYRICS_SOURCE_LRCMUX",
    SOURCE_GENIUS: "LYRICS_SOURCE_GENIUS",
}
_SOURCE_DEFAULT = {
    SOURCE_GENIUS: "off",
}
_SYNCEDLYRICS_SOURCES = frozenset(
    {SOURCE_MUSIXMATCH, SOURCE_NETEASE, SOURCE_MEGALOBIZ, SOURCE_GENIUS}
)
_SOURCE_PROVIDER = {
    SOURCE_MUSIXMATCH: "Musixmatch",
    SOURCE_NETEASE: "NetEase",
    SOURCE_MEGALOBIZ: "Megalobiz",
    SOURCE_GENIUS: "Genius",
}

OUTCOME_FOUND = "found"
OUTCOME_NO_LYRICS = "no_lyrics"
OUTCOME_TIMEOUT = "timeout"
OUTCOME_RATE_LIMITED = "rate_limited"
OUTCOME_ERROR = "error"
OUTCOME_SKIPPED = "skipped"
_TRANSIENT_OUTCOMES = frozenset({OUTCOME_TIMEOUT, OUTCOME_RATE_LIMITED, OUTCOME_ERROR})

# In-process cooldown after a 429, keyed by source name. Honour Retry-After.
_SOURCE_COOLDOWN_UNTIL: dict[str, float] = {}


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
    cache_negative: bool = True
    transient_failure: bool = False

    @property
    def has_timestamps(self) -> bool:
        return self.synced


class LyricsTransientError(Exception):
    """A source timed out, was rate-limited, or failed. Do not cache as not-found."""


@dataclass
class SourceAttempt:
    source: str
    outcome: str
    retry_after: Optional[float] = None
    lyrics: Optional[ResolvedLyrics] = None
    plain: Optional[ResolvedLyrics] = None


@dataclass
class ResolveReport:
    lyrics: Optional[ResolvedLyrics] = None
    plain: Optional[ResolvedLyrics] = None
    attempts: List[SourceAttempt] = field(default_factory=list)
    transient_failure: bool = False
    cache_negative: bool = True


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


def lyrics_source_timeout_seconds() -> float:
    """Timeout for each alternative source. LYRICS_SOURCE_TIMEOUT_SECONDS wins; legacy SYNCEDLYRICS_* still works."""
    if os.getenv("LYRICS_SOURCE_TIMEOUT_SECONDS", "").strip():
        return _env_float("LYRICS_SOURCE_TIMEOUT_SECONDS", LYRICS_SOURCE_TIMEOUT_SECONDS)
    if os.getenv("SYNCEDLYRICS_TIMEOUT_SECONDS", "").strip():
        return _env_float("SYNCEDLYRICS_TIMEOUT_SECONDS", LYRICS_SOURCE_TIMEOUT_SECONDS)
    return LYRICS_SOURCE_TIMEOUT_SECONDS


def syncedlyrics_timeout_seconds() -> float:
    return lyrics_source_timeout_seconds()


def syncedlyrics_enabled() -> bool:
    return os.getenv("SYNCEDLYRICS_ENABLED", "true").strip().lower() not in ("0", "false", "no", "off")


def _switch_on(name: str, default: str = "on") -> bool:
    raw = os.getenv(name, default).strip().lower()
    return raw not in ("0", "false", "no", "off")


def fallback_source_order() -> tuple[str, ...]:
    """Sequential source order. The constant is the default; LYRICS_SOURCE_ORDER overrides it."""
    raw = os.getenv("LYRICS_SOURCE_ORDER", "").strip()
    if not raw:
        return FALLBACK_SOURCES
    allowed = set(FALLBACK_SOURCES)
    ordered = []
    for part in raw.split(","):
        name = part.strip().lower()
        if name in allowed and name not in ordered:
            ordered.append(name)
    return tuple(ordered) if ordered else FALLBACK_SOURCES


def source_enabled(source: str) -> bool:
    """Kill switch per alternative source, read at request time.

    Genius defaults to off. The other sources default to on.
    SYNCEDLYRICS_ENABLED only gates the syncedlyrics providers.
    """
    if source in _SYNCEDLYRICS_SOURCES and not syncedlyrics_enabled():
        return False
    env_name = _SOURCE_ENV.get(source)
    if not env_name:
        return False
    return _switch_on(env_name, _SOURCE_DEFAULT.get(source, "on"))


def enabled_fallback_sources() -> List[str]:
    return [source for source in fallback_source_order() if source_enabled(source)]


def syncedlyrics_providers() -> List[str]:
    raw = os.getenv("SYNCEDLYRICS_PROVIDERS", "").strip()
    synced_order = [s for s in fallback_source_order() if s in _SOURCE_PROVIDER]
    if raw:
        wanted = [p.strip() for p in raw.split(",") if p.strip()]
        allowed = {_SOURCE_PROVIDER[s] for s in synced_order}
        return [p for p in wanted if p in allowed]
    return [_SOURCE_PROVIDER[s] for s in synced_order if source_enabled(s)]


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


def line_time_seconds(stamp: str) -> Optional[float]:
    match = _LINE_TIME.match((stamp or "").strip())
    if not match:
        return None
    return int(match.group(1)) * 60 + float(match.group(2))


def last_timestamp_seconds(lines: List[LyricLine]) -> Optional[float]:
    times = [line_time_seconds(line.time) for line in lines]
    known = [t for t in times if t is not None]
    return max(known) if known else None


def duration_timestamps_plausible(
    lines: List[LyricLine],
    duration: float | int | None,
    *,
    margin_seconds: float = LYRICS_DURATION_MARGIN_SECONDS,
) -> bool:
    """Reject synced lyrics whose last stamp sits past the track duration + margin."""
    if duration is None:
        return True
    try:
        expected = float(duration)
    except (TypeError, ValueError):
        return True
    if expected <= 0:
        return True
    last = last_timestamp_seconds(lines)
    if last is None:
        return True
    return last <= expected + margin_seconds


def is_valid_synced_result(
    lines: List[LyricLine],
    *,
    synced: bool,
    duration: float | int | None = None,
) -> bool:
    if not synced or not lines:
        return False
    timed = [line for line in lines if (line.text or "").strip() and line_time_seconds(line.time) is not None]
    if len(timed) < _MIN_LINES:
        return False
    text = flatten_lyrics_text(lines)
    if is_placeholder_text(text):
        return False
    return duration_timestamps_plausible(lines, duration)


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


def _drop_dummy_musixmatch_token() -> None:
    from pathlib import Path

    token_path = Path(_syncedlyrics_cache_dir()) / "syncedlyrics" / "musixmatch_token.json"
    try:
        token_path.unlink(missing_ok=True)
    except OSError:
        logger.debug("could not drop dummy Musixmatch token")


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


class _RateLimited(Exception):
    def __init__(self, retry_after: float):
        super().__init__("rate limited")
        self.retry_after = retry_after


def _parse_retry_after(value: Optional[str]) -> float:
    if not value:
        return 1.0
    try:
        return max(0.0, float(value.strip()))
    except ValueError:
        return 1.0


def _source_cooling_down(source: str) -> Optional[float]:
    until = _SOURCE_COOLDOWN_UNTIL.get(source)
    if until is None:
        return None
    remaining = until - time.monotonic()
    if remaining <= 0:
        _SOURCE_COOLDOWN_UNTIL.pop(source, None)
        return None
    return remaining


def _mark_rate_limited(source: str, retry_after: float) -> None:
    _SOURCE_COOLDOWN_UNTIL[source] = time.monotonic() + max(retry_after, 0.0)


def _make_provider(source: str):
    from syncedlyrics.providers.genius import Genius
    from syncedlyrics.providers.megalobiz import Megalobiz
    from syncedlyrics.providers.musixmatch import Musixmatch
    from syncedlyrics.providers.netease import NetEase

    if source == SOURCE_MUSIXMATCH:
        return Musixmatch()
    if source == SOURCE_NETEASE:
        return NetEase()
    if source == SOURCE_MEGALOBIZ:
        return Megalobiz()
    if source == SOURCE_GENIUS:
        return Genius()
    raise ValueError(f"unknown lyrics source: {source}")


def _lyrics_text_from_provider_result(result) -> Optional[str]:
    if result is None:
        return None
    synced = getattr(result, "synced", None)
    unsynced = getattr(result, "unsynced", None)
    text = (synced or unsynced or "")
    if isinstance(result, str):
        text = result
    text = (text or "").strip()
    return text or None


def _syncedlyrics_search_one(source: str, artist: str, title: str) -> tuple[Optional[str], str, Optional[float]]:
    """Call one syncedlyrics provider. Returns (text, outcome, retry_after)."""
    remaining = _source_cooling_down(source)
    if remaining is not None:
        return None, OUTCOME_RATE_LIMITED, remaining

    _configure_syncedlyrics_cache()
    query = f"{title} - {artist}".strip(" -")
    provider = _make_provider(source)
    provider.session.headers["User-Agent"] = lrclib.USER_AGENT
    if source == SOURCE_MUSIXMATCH:
        try:
            provider._get_token()
        except Exception:
            return None, OUTCOME_ERROR, None
        token = str(getattr(provider, "token", "") or "")
        if not token or set(token) <= {"0"}:
            logger.info("lyrics_source source=%s outcome=%s reason=blocked_token", source, OUTCOME_ERROR)
            _drop_dummy_musixmatch_token()
            return None, OUTCOME_ERROR, None
    last = {"status": None, "retry_after": None}
    original_request = provider.session.request

    def wrapped(method, url, **kwargs):
        timeout = lyrics_source_timeout_seconds()
        kwargs.setdefault("timeout", (min(2.0, timeout), timeout))
        response = original_request(method, url, **kwargs)
        last["status"] = response.status_code
        if response.status_code == 429:
            last["retry_after"] = _parse_retry_after(response.headers.get("Retry-After"))
        return response

    provider.session.request = wrapped
    try:
        result = provider.get_lrc(query)
    except Exception as exc:
        if last["status"] == 429:
            retry_after = last["retry_after"] or 1.0
            _mark_rate_limited(source, retry_after)
            return None, OUTCOME_RATE_LIMITED, retry_after
        logger.info("lyrics_source source=%s outcome=%s error=%s", source, OUTCOME_ERROR, type(exc).__name__)
        return None, OUTCOME_ERROR, None

    if last["status"] == 429:
        retry_after = last["retry_after"] or 1.0
        _mark_rate_limited(source, retry_after)
        return None, OUTCOME_RATE_LIMITED, retry_after

    text = _lyrics_text_from_provider_result(result)
    if not text:
        return None, OUTCOME_NO_LYRICS, None
    return text, OUTCOME_FOUND, None


def _fetch_source_one(
    source: str,
    artist: str,
    title: str,
    duration: Optional[float] = None,
) -> tuple[Optional[str], str, Optional[float]]:
    """Call one alternative source. Returns (text, outcome, retry_after)."""
    if source in _SYNCEDLYRICS_SOURCES:
        return _syncedlyrics_search_one(source, artist, title)
    if source == SOURCE_YTMUSIC:
        from app.services.lyrics_extra import fetch_ytmusic

        return fetch_ytmusic(artist, title)
    if source == SOURCE_LRCMUX:
        from app.services.lyrics_extra import fetch_lrcmux

        text, outcome, retry_after = fetch_lrcmux(
            artist,
            title,
            duration,
            timeout=lyrics_source_timeout_seconds(),
        )
        if outcome == "timeout":
            return None, OUTCOME_TIMEOUT, None
        return text, outcome, retry_after
    return None, OUTCOME_ERROR, None


def _syncedlyrics_search(artist: str, title: str) -> Optional[str]:
    """Sequential search used by older tests: first valid text from enabled sources."""
    for source in enabled_fallback_sources():
        text, outcome, _ = _fetch_source_one(source, artist, title)
        if text:
            return text
        if outcome == OUTCOME_RATE_LIMITED:
            continue
    return None


def _artist_lookup_variants(artist: str) -> List[str]:
    full = (artist or "").strip()
    if not full:
        return [""]
    primary = links.primary_artist(full)
    if primary and primary.casefold() != full.casefold():
        return [full, primary]
    return [full]


def _resolved_from_blob(
    raw: str,
    *,
    artist: str,
    title: str,
    duration: Optional[float],
    source: str,
    require_synced: bool,
) -> Optional[ResolvedLyrics]:
    lines, synced, synced_raw, plain_raw = parse_lyrics_blob(raw)
    if require_synced:
        if not is_valid_synced_result(lines, synced=synced, duration=duration):
            return None
    elif not validate_candidate(
        lines,
        expected_artist=artist,
        expected_title=title,
        expected_duration=duration,
        provider_artist=artist,
        provider_title=title,
        require_metadata_match=False,
    ):
        return None
    elif synced and not duration_timestamps_plausible(lines, duration):
        return None
    track_key = make_track_key(artist, title, duration)
    return ResolvedLyrics(
        lines=lines,
        synced=synced,
        title=title,
        artist=artist,
        source=source,
        track_key=track_key,
        synced_lyrics=synced_raw,
        plain_lyrics=plain_raw,
        duration=duration,
    )


async def _try_one_source(
    source: str,
    artist: str,
    title: str,
    duration: Optional[float],
    *,
    require_synced: bool,
) -> SourceAttempt:
    if not source_enabled(source):
        logger.info("lyrics_source source=%s outcome=%s", source, OUTCOME_SKIPPED)
        return SourceAttempt(source=source, outcome=OUTCOME_SKIPPED)

    remaining = _source_cooling_down(source)
    if remaining is not None:
        logger.info(
            "lyrics_source source=%s outcome=%s retry_after=%.1f",
            source,
            OUTCOME_RATE_LIMITED,
            remaining,
        )
        return SourceAttempt(source=source, outcome=OUTCOME_RATE_LIMITED, retry_after=remaining)

    timeout = lyrics_source_timeout_seconds()

    if source == SOURCE_GENIUS and require_synced:
        logger.info("lyrics_source source=%s outcome=%s reason=plain_only", source, OUTCOME_SKIPPED)
        return SourceAttempt(source=source, outcome=OUTCOME_SKIPPED)

    async def _call() -> tuple[Optional[str], str, Optional[float]]:
        return await asyncio.wait_for(
            asyncio.to_thread(_fetch_source_one, source, artist, title, duration),
            timeout=timeout,
        )

    try:
        raw, outcome, retry_after = await _call()
    except asyncio.TimeoutError:
        logger.info("lyrics_source source=%s outcome=%s", source, OUTCOME_TIMEOUT)
        return SourceAttempt(source=source, outcome=OUTCOME_TIMEOUT)
    except Exception as exc:
        logger.info("lyrics_source source=%s outcome=%s error=%s", source, OUTCOME_ERROR, type(exc).__name__)
        return SourceAttempt(source=source, outcome=OUTCOME_ERROR)

    if outcome == OUTCOME_RATE_LIMITED and retry_after is not None and 0 < retry_after <= timeout:
        logger.info(
            "lyrics_source source=%s outcome=%s retry_after=%s action=wait",
            source,
            OUTCOME_RATE_LIMITED,
            retry_after,
        )
        await asyncio.sleep(retry_after)
        _SOURCE_COOLDOWN_UNTIL.pop(source, None)
        try:
            raw, outcome, retry_after = await _call()
        except asyncio.TimeoutError:
            logger.info("lyrics_source source=%s outcome=%s", source, OUTCOME_TIMEOUT)
            return SourceAttempt(source=source, outcome=OUTCOME_TIMEOUT)
        except Exception as exc:
            logger.info("lyrics_source source=%s outcome=%s error=%s", source, OUTCOME_ERROR, type(exc).__name__)
            return SourceAttempt(source=source, outcome=OUTCOME_ERROR)

    if outcome == OUTCOME_RATE_LIMITED:
        logger.info(
            "lyrics_source source=%s outcome=%s retry_after=%s",
            source,
            OUTCOME_RATE_LIMITED,
            retry_after,
        )
        return SourceAttempt(source=source, outcome=OUTCOME_RATE_LIMITED, retry_after=retry_after)
    if outcome != OUTCOME_FOUND or not raw:
        logger.info("lyrics_source source=%s outcome=%s", source, outcome or OUTCOME_NO_LYRICS)
        return SourceAttempt(source=source, outcome=outcome or OUTCOME_NO_LYRICS)

    synced_hit = _resolved_from_blob(
        raw,
        artist=artist,
        title=title,
        duration=duration,
        source=source,
        require_synced=True,
    )
    plain_hit = None
    if not synced_hit:
        plain_hit = _resolved_from_blob(
            raw,
            artist=artist,
            title=title,
            duration=duration,
            source=source,
            require_synced=False,
        )
        if plain_hit and plain_hit.synced:
            plain_hit = None

    if require_synced:
        if synced_hit:
            logger.info(
                "lyrics_source source=%s outcome=%s has_timestamps=%s",
                source,
                OUTCOME_FOUND,
                True,
            )
            return SourceAttempt(source=source, outcome=OUTCOME_FOUND, lyrics=synced_hit, plain=plain_hit)
        logger.info("lyrics_source source=%s outcome=%s reason=invalid_or_plain", source, OUTCOME_NO_LYRICS)
        return SourceAttempt(source=source, outcome=OUTCOME_NO_LYRICS, plain=plain_hit)

    chosen = synced_hit or plain_hit
    if not chosen:
        logger.info("lyrics_source source=%s outcome=%s reason=invalid", source, OUTCOME_NO_LYRICS)
        return SourceAttempt(source=source, outcome=OUTCOME_NO_LYRICS)
    logger.info("lyrics_source source=%s outcome=%s has_timestamps=%s", source, OUTCOME_FOUND, chosen.has_timestamps)
    return SourceAttempt(source=source, outcome=OUTCOME_FOUND, lyrics=chosen, plain=plain_hit)


async def _try_syncedlyrics(artist: str, title: str, duration: Optional[float]) -> Optional[ResolvedLyrics]:
    """Try enabled alternative sources one at a time. Synced results only."""
    report = await _try_fallback_sources(artist, title, duration, require_synced=True)
    return report.lyrics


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
    if synced and not duration_timestamps_plausible(lines, duration):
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
        if synced and not duration_timestamps_plausible(lines, duration or candidate.duration):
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


async def _try_fallback_sources(
    artist: str,
    title: str,
    duration: Optional[float],
    *,
    require_synced: bool,
) -> ResolveReport:
    """Try alternative sources one at a time. Stop at the first valid result."""
    report = ResolveReport()
    for source in fallback_source_order():
        attempt = await _try_one_source(
            source, artist, title, duration, require_synced=require_synced
        )
        report.attempts.append(attempt)
        if attempt.outcome in _TRANSIENT_OUTCOMES:
            report.transient_failure = True
        if attempt.plain and report.plain is None:
            report.plain = attempt.plain
        if attempt.lyrics:
            report.lyrics = attempt.lyrics
            report.cache_negative = False
            report.transient_failure = False
            return report
    if report.transient_failure:
        report.cache_negative = False
    return report


async def _alternate_providers(
    artist: str,
    title: str,
    duration: Optional[float],
    *,
    require_synced: bool = True,
) -> ResolveReport:
    report = ResolveReport()
    for artist_try in _artist_lookup_variants(artist):
        lyrica = await _try_lyrica(artist_try, title, duration)
        if lyrica:
            lyrica = replace(lyrica, artist=artist or lyrica.artist)
            if _is_synced_hit(lyrica, duration):
                report.lyrics = lyrica
                report.cache_negative = False
                return report
            if report.plain is None and lyrica.lines and not lyrica.synced:
                report.plain = lyrica
            if not require_synced and lyrica.lines:
                report.lyrics = lyrica
                report.cache_negative = False
                return report
        source_report = await _try_fallback_sources(
            artist_try, title, duration, require_synced=require_synced
        )
        report.attempts.extend(source_report.attempts)
        if source_report.transient_failure:
            report.transient_failure = True
        if source_report.plain and report.plain is None:
            report.plain = replace(source_report.plain, artist=artist or source_report.plain.artist)
        if source_report.lyrics:
            report.lyrics = replace(source_report.lyrics, artist=artist or source_report.lyrics.artist)
            report.cache_negative = False
            report.transient_failure = False
            return report
    if report.transient_failure:
        report.cache_negative = False
    return report


def _is_synced_hit(resolved: Optional[ResolvedLyrics], duration: Optional[float]) -> bool:
    return bool(
        resolved
        and is_valid_synced_result(resolved.lines, synced=resolved.synced, duration=duration)
    )


def _line_timestamped(lines: List[LyricLine]) -> bool:
    timed = [
        line
        for line in lines
        if (line.text or "").strip() and line_time_seconds(line.time) is not None
    ]
    return len(timed) >= _MIN_LINES


def _lrc_from_lines(lines: List[LyricLine]) -> str:
    rows = []
    for line in lines:
        text = (line.text or "").strip()
        seconds = line_time_seconds(line.time)
        if not text or seconds is None:
            continue
        minutes = int(seconds // 60)
        stamp = seconds - minutes * 60
        rows.append(f"[{minutes:02d}:{stamp:05.2f}] {text}")
    return "\n".join(rows)


async def persist_resolved(resolved: ResolvedLyrics) -> None:
    """Write resolved lyrics to L1/L2. Line timestamps are stored as synced.

    `_row_to_cached` is left unchanged; this write keeps `synced_lyrics` and the
    line times so a later cache read can treat the entry as synced.
    """
    synced = bool(resolved.synced) or _line_timestamped(resolved.lines)
    synced_lyrics = resolved.synced_lyrics
    if synced and not (synced_lyrics or "").strip():
        synced_lyrics = _lrc_from_lines(resolved.lines)
    plain_lyrics = resolved.plain_lyrics
    if not synced and not (plain_lyrics or "").strip():
        plain_lyrics = "\n".join(line.text for line in resolved.lines if (line.text or "").strip())
    await cache_coordinator.store_lyrics_layers(
        track_key=resolved.track_key,
        title=resolved.title,
        artist=resolved.artist,
        lines=resolved.lines,
        synced=synced,
        source=resolved.source,
        lrclib_id=resolved.lrclib_id,
        video_id=resolved.video_id,
        synced_lyrics=synced_lyrics,
        plain_lyrics=plain_lyrics,
        duration=resolved.duration,
    )


async def resolve_for_lrclib_id(track_id: int) -> Optional[ResolvedLyrics]:
    """Cache → LRCLIB by id → Lyrica → Musixmatch → NetEase → Megalobiz."""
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

    artist = str(track.get("artistName") or "")
    title = str(track.get("trackName") or "")
    duration = float(track["duration"]) if track.get("duration") is not None else None
    lrclib_hit = _from_lrclib_track(track)
    if _is_synced_hit(lrclib_hit, duration):
        await persist_resolved(lrclib_hit)
        logger.info(
            "lyrics_resolve source=%s track_key=%s lrclib_id=%s has_timestamps=%s",
            lrclib_hit.source,
            lrclib_hit.track_key,
            lrclib_hit.lrclib_id,
            lrclib_hit.has_timestamps,
        )
        return lrclib_hit

    # LRCLIB missed synced lyrics: try alternatives one at a time.
    alt_report = await _alternate_providers(artist, title, duration, require_synced=True)
    if alt_report.lyrics:
        alt = replace(alt_report.lyrics, lrclib_id=track_id, title=title or alt_report.lyrics.title, artist=artist or alt_report.lyrics.artist)
        await persist_resolved(alt)
        logger.info(
            "lyrics_resolve source=%s track_key=%s lrclib_id=%s has_timestamps=%s",
            alt.source,
            alt.track_key,
            alt.lrclib_id,
            alt.has_timestamps,
        )
        return alt

    # No synced lyrics anywhere: keep the previous plain-text behaviour.
    if lrclib_hit and lrclib_hit.lines:
        await persist_resolved(lrclib_hit)
        logger.info(
            "lyrics_resolve source=%s track_key=%s lrclib_id=%s has_timestamps=%s",
            lrclib_hit.source,
            lrclib_hit.track_key,
            lrclib_hit.lrclib_id,
            lrclib_hit.has_timestamps,
        )
        return lrclib_hit

    if alt_report.plain and alt_report.plain.lines:
        plain = replace(
            alt_report.plain,
            lrclib_id=track_id,
            title=title or alt_report.plain.title,
            artist=artist or alt_report.plain.artist,
        )
        await persist_resolved(plain)
        return plain

    if alt_report.transient_failure:
        raise LyricsTransientError("alternative lyrics sources failed")
    return None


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
    if _is_synced_hit(resolved, duration):
        resolved = replace(
            resolved,
            video_id=video_id or resolved.video_id,
            track_key=tk,
            title=title or resolved.title,
            artist=artist or resolved.artist,
        )
        await persist_resolved(resolved)
        return resolved

    alt_report = await _alternate_providers(artist, title, duration, require_synced=True)
    chosen = alt_report.lyrics
    if not chosen and resolved and resolved.lines:
        chosen = resolved
    if not chosen:
        chosen = alt_report.plain
    if not chosen:
        return None

    chosen = replace(
        chosen,
        video_id=video_id or chosen.video_id,
        track_key=tk,
        title=title or chosen.title,
        artist=artist or chosen.artist,
    )
    await persist_resolved(chosen)
    return chosen