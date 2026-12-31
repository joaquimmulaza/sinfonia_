"""Name search for /api/search: normalize, a small LRCLIB attempt set, rank, then one metadata fallback."""
from __future__ import annotations

import logging
import os
from typing import Optional

from app.models import TrackCandidate
from app.services import lrclib, musicbrainz, search_cache
from app.services.search_normalize import NormalizedQuery, fold_latin, normalize_query, structured_guesses
from app.services.search_rank import is_ambiguous, is_strong_match, rank_candidates

logger = logging.getLogger(__name__)

MAX_LRCLIB_ATTEMPTS = 3
MAX_CANDIDATES = 8

MSG_NOT_FOUND = "Não encontrámos esta música com esse nome. Tenta título e artista, ou cola um link."
MSG_NO_LYRICS = "Encontrámos a música, mas ainda não temos a letra desta versão."
MSG_AMBIGUOUS = "Encontrámos algumas versões. Qual é a tua?"
MSG_UNAVAILABLE = "A pesquisa está temporariamente indisponível. Tenta novamente."


def quality_search_enabled() -> bool:
    raw = os.getenv("SEARCH_QUALITY_V2", "").strip().lower()
    if raw in {"0", "false", "off", "no"}:
        return False
    if raw in {"1", "true", "on", "yes"}:
        return True
    # Default on in preview and local; production stays on the previous path until enabled.
    return os.getenv("VERCEL_ENV", "preview").strip().lower() != "production"


class SearchOutcome:
    def __init__(
        self,
        *,
        query: str,
        candidates: list[TrackCandidate],
        status: str,
        message: Optional[str],
        upstream_requests: int,
        cache: str,
        metadata_source: str = "none",
        failure_type: str = "none",
    ):
        self.query = query
        self.candidates = candidates
        self.status = status
        self.message = message
        self.upstream_requests = upstream_requests
        self.cache = cache
        self.metadata_source = metadata_source
        self.failure_type = failure_type


def _dedupe(candidates: list[TrackCandidate]) -> list[TrackCandidate]:
    seen: set[int] = set()
    out: list[TrackCandidate] = []
    for candidate in candidates:
        if candidate.id in seen:
            continue
        seen.add(candidate.id)
        out.append(candidate)
    return out


def _low_confidence(ranked: list[TrackCandidate], parsed: NormalizedQuery) -> bool:
    if not ranked:
        return True
    top = ranked[0]
    query_tokens = set(fold_latin(parsed.cleaned or parsed.display).split())
    title_tokens = set(fold_latin(top.title).split())
    artist_tokens = set(fold_latin(top.artist).split())
    overlap = query_tokens & (title_tokens | artist_tokens)
    if len(overlap) < max(1, min(2, len(query_tokens))):
        return True
    artist_in_query = bool(fold_latin(top.artist) and fold_latin(top.artist) in fold_latin(parsed.cleaned or parsed.display))
    if not artist_in_query and not (query_tokens & artist_tokens):
        return True
    distinct_artists = {fold_latin(item.artist) for item in ranked[:5] if item.artist}
    same_title = sum(1 for item in ranked[:5] if fold_latin(item.title) == fold_latin(top.title))
    if len(distinct_artists) >= 3 and same_title >= 3:
        return True
    label = (top.version_label or "")
    if label and label != "Original" and not parsed.asked_versions:
        return True
    return False


def _from_cached_hit(payload: dict, query: str) -> Optional[SearchOutcome]:
    raw = payload.get("candidates")
    if not isinstance(raw, list) or not raw:
        return None
    candidates = []
    for item in raw:
        try:
            candidates.append(TrackCandidate.model_validate(item))
        except Exception:
            continue
    if not candidates:
        return None
    status = str(payload.get("status") or "ok")
    message = payload.get("message")
    return SearchOutcome(
        query=query,
        candidates=candidates,
        status=status,
        message=message if isinstance(message, str) else None,
        upstream_requests=0,
        cache="hit",
    )


async def _lrclib_free(query: str) -> list[TrackCandidate]:
    return await lrclib.search_catalog(query)


async def _lrclib_structured(track_name: str, artist_name: str) -> list[TrackCandidate]:
    return await lrclib.search_catalog(track_name=track_name, artist_name=artist_name)


async def search_songs(query: str) -> SearchOutcome:
    parsed = normalize_query(query)
    display = parsed.display
    if len(display) < 2:
        logger.info("search_done status=not_found failure_type=not_found cache=skip upstream=0 zero=1")
        return SearchOutcome(
            query=display,
            candidates=[],
            status="not_found",
            message=MSG_NOT_FOUND,
            upstream_requests=0,
            cache="skip",
            failure_type="not_found",
        )

    cached = await search_cache.lookup(parsed.key)
    if cached:
        if cached.get("miss"):
            logger.info("search_done status=not_found failure_type=not_found cache=negative upstream=0 zero=1")
            return SearchOutcome(
                query=display,
                candidates=[],
                status="not_found",
                message=MSG_NOT_FOUND,
                upstream_requests=0,
                cache="negative",
                failure_type="not_found",
            )
        restored = _from_cached_hit(cached, display)
        if restored:
            logger.info("search_done status=%s failure_type=none cache=hit upstream=0 zero=0", restored.status)
            return restored

    upstream = 0
    collected: list[TrackCandidate] = []
    last_error: Optional[Exception] = None
    attempts = 0

    async def run_attempt(kind: str, **kwargs) -> None:
        nonlocal upstream, last_error, attempts
        if attempts >= MAX_LRCLIB_ATTEMPTS:
            return
        attempts += 1
        try:
            if kind == "free":
                found = await _lrclib_free(kwargs["query"])
            else:
                found = await _lrclib_structured(kwargs["track_name"], kwargs["artist_name"])
            upstream += 1
            collected.extend(found)
        except lrclib.LyricsServiceError as exc:
            last_error = exc
            upstream += 1

    # 1. Cleaned free query. Original display text is never rewritten for the user.
    await run_attempt("free", query=parsed.cleaned or parsed.nfc)
    ranked = rank_candidates(_dedupe(collected), parsed.cleaned or display, parsed.asked_versions)

    # 2. One known KO/JA alias, then at most two structured splits. Version words stay on the title.
    if (not ranked or _low_confidence(ranked, parsed)) and not last_error:
        if parsed.alias:
            await run_attempt("free", query=parsed.alias)
            ranked = rank_candidates(_dedupe(collected), parsed.cleaned or display, parsed.asked_versions)
        if not ranked or _low_confidence(ranked, parsed):
            for artist_guess, title_guess in structured_guesses(parsed.cleaned):
                if attempts >= MAX_LRCLIB_ATTEMPTS:
                    break
                await run_attempt("structured", track_name=title_guess, artist_name=artist_guess)
                ranked = rank_candidates(_dedupe(collected), parsed.cleaned or display, parsed.asked_versions)
                if ranked and not _low_confidence(ranked, parsed):
                    break
                # LRCLIB often misses "Hurt live"; keep the version word for ranking, retry the bare title.
                if parsed.asked_versions and attempts < MAX_LRCLIB_ATTEMPTS:
                    bare_title = title_guess
                    for marker in parsed.asked_versions:
                        bare_title = bare_title.replace(marker, " ")
                    bare_title = " ".join(bare_title.split())
                    if bare_title and bare_title != title_guess:
                        await run_attempt("structured", track_name=bare_title, artist_name=artist_guess)
                        ranked = rank_candidates(
                            _dedupe(collected), parsed.cleaned or display, parsed.asked_versions
                        )
                        if ranked and not _low_confidence(ranked, parsed):
                            break
        ranked = rank_candidates(_dedupe(collected), parsed.cleaned or display, parsed.asked_versions)

    if last_error and not collected:
        failure = "rate_limited" if "rate limited" in str(last_error) else "unavailable"
        logger.info("search_done status=unavailable failure_type=%s cache=skip upstream=%s zero=0", failure, upstream)
        raise last_error

    metadata_source = "none"
    mb_error = None
    mb_meta = None
    expected_duration = None
    if (not ranked or _low_confidence(ranked, parsed)) and musicbrainz.enabled():
        mb_meta, used, mb_error = await musicbrainz.lookup(parsed.cleaned or display)
        upstream += used
        if mb_meta:
            metadata_source = "musicbrainz"
            expected_duration = mb_meta.get("duration")
            retry_title = str(mb_meta.get("title") or "")
            retry_artist = str(mb_meta.get("artist") or "")
            if retry_title and retry_artist and attempts < MAX_LRCLIB_ATTEMPTS:
                await run_attempt("structured", track_name=retry_title, artist_name=retry_artist)
            hint_ok = any(
                fold_latin(retry_artist) in fold_latin(item.artist)
                or fold_latin(item.artist) in fold_latin(retry_artist)
                for item in collected
                if item.artist
            )
            ranked = rank_candidates(
                _dedupe(collected),
                parsed.cleaned or display,
                parsed.asked_versions,
                expected_duration=expected_duration,
                artist_hint=retry_artist if hint_ok else "",
            )

    if not ranked and mb_meta:
        track_id = search_cache.synthetic_id(
            mb_meta["artist"], mb_meta["title"], mb_meta.get("duration")
        )
        candidate = TrackCandidate(
            id=track_id,
            title=mb_meta["title"],
            artist=mb_meta["artist"],
            album=mb_meta.get("album"),
            duration=mb_meta.get("duration"),
            synced=False,
            has_lyrics=False,
            version_label="Original",
        )
        await search_cache.remember_metadata(
            track_id,
            {
                "title": candidate.title,
                "artist": candidate.artist,
                "duration": candidate.duration,
            },
        )
        ranked = [candidate]
        metadata_source = "musicbrainz"

    ranked = ranked[:MAX_CANDIDATES]
    if not ranked:
        # Do not cache a miss when the metadata provider failed: that is not "not found".
        if mb_error:
            logger.info(
                "search_done status=unavailable failure_type=%s cache=skip upstream=%s zero=0 metadata=musicbrainz",
                mb_error,
                upstream,
            )
            return SearchOutcome(
                query=display,
                candidates=[],
                status="unavailable",
                message=MSG_UNAVAILABLE,
                upstream_requests=upstream,
                cache="skip",
                metadata_source="musicbrainz",
                failure_type=mb_error,
            )
        await search_cache.remember_miss(parsed.key)
        logger.info("search_done status=not_found failure_type=not_found cache=miss upstream=%s zero=1", upstream)
        return SearchOutcome(
            query=display,
            candidates=[],
            status="not_found",
            message=MSG_NOT_FOUND,
            upstream_requests=upstream,
            cache="miss",
            failure_type="not_found",
        )

    # Tracks without lyrics stay selectable: the pick tries text sources, then YouTube/Gemini.
    query_fold = fold_latin(parsed.cleaned or display)
    named_artist = any(
        fold_latin(item.artist) and fold_latin(item.artist) in query_fold
        for item in ranked[:5]
    )
    distinct_artists = {fold_latin(item.artist) for item in ranked[:5] if item.artist}
    title_only_clash = (not named_artist) and len(distinct_artists) >= 2
    if title_only_clash or is_ambiguous(
        ranked, parsed.cleaned or display, parsed.asked_versions, expected_duration=expected_duration
    ):
        status = "ambiguous"
        message = MSG_AMBIGUOUS
    else:
        status = "ok"
        message = None

    if status == "ok" and is_strong_match(ranked, parsed.cleaned or display, parsed.asked_versions, expected_duration=expected_duration):
        await search_cache.remember_hit(
            parsed.key,
            {
                "candidates": [c.model_dump() for c in ranked],
                "status": status,
                "message": message,
                "track_id": ranked[0].id,
            },
        )

    logger.info(
        "search_done status=%s failure_type=none cache=miss upstream=%s zero=0 metadata=%s",
        status,
        upstream,
        metadata_source,
    )
    return SearchOutcome(
        query=display,
        candidates=ranked,
        status=status,
        message=message,
        upstream_requests=upstream,
        cache="miss",
        metadata_source=metadata_source,
        failure_type="none",
    )


async def confirm_pick(
    query: str,
    track_id: int,
    *,
    title: str = "",
    artist: str = "",
    duration: Optional[float] = None,
) -> None:
    parsed = normalize_query(query)
    if search_cache.is_synthetic(track_id) and title and artist:
        await search_cache.remember_metadata(
            track_id, {"title": title, "artist": artist, "duration": duration}
        )
    candidate = TrackCandidate(
        id=int(track_id),
        title=title or parsed.display,
        artist=artist,
        duration=duration,
        synced=False,
        has_lyrics=True,
    )
    await search_cache.remember_hit(
        parsed.key,
        {
            "candidates": [candidate.model_dump()],
            "status": "ok",
            "message": None,
            "track_id": int(track_id),
        },
    )
