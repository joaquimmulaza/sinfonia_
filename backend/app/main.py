from __future__ import annotations

import json
import logging
import os
import re
import shutil
import tempfile
import time

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from app.models import (
    AnalysisResponse,
    CandidatesResponse,
    LinkRequest,
    LyricsAnalysisRequest,
    LyricsResponse,
    MeaningResponse,
    PushSubscribeRequest,
    PushUnsubscribeRequest,
    SearchConfirmRequest,
    SpotifyDisconnectRequest,
    TranslationResponse,
    VideoResponse,
)
from app import lyrics_resolver
from app.services import cache_coordinator, links, lrclib, lyrics_store, metrics, musicbrainz, redis_cache, search_cache, song_search, youtube
from app.services.challenge_words import attach_challenge_words
from app.services.verify import heard_words, lyrics_match
from app.services.gemini_service import (
    SUPPORTED_LANGUAGES,
    GeminiAPIFailure,
    UnsupportedLanguageError,
    VideoUnavailableError,
    analyze_audio,
    analyze_youtube,
    blank_translation,
    copied_unchanged,
    is_language,
    build_analysis_response,
    explain_lyrics,
    explain_meaning,
    get_analysis_budget_seconds,
    get_model_id,
    identify_song,
    is_transcription_partial,
    normalize_language,
    translate_lines,
)

logger = logging.getLogger(__name__)
# httpx logs every request URL at INFO, and the YouTube Data API key travels in the URL.
logging.getLogger("httpx").setLevel(logging.WARNING)

app = FastAPI(title="Sinfonia Backend")

DEFAULT_ORIGINS = ",".join([
    "http://localhost",
    "http://localhost:3000",
    "http://localhost:4173",
    "http://localhost:5173",
    "http://localhost:5175",
    "http://127.0.0.1",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:4173",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5175",
])

ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".webm"}

MAX_FILE_SIZE = 20 * 1024 * 1024  # 20 MB, full-song fallback
MAX_CLIP_SIZE = 4 * 1024 * 1024  # 4 MB, fits under Vercel's default 4.5 MB request limit
SEARCH_CACHE_HEADER = "public, s-maxage=3600, max-age=600"
# Lyrics and their analysis don't change: let Vercel's CDN keep them so the next person gets them instantly.
LYRICS_CACHE_HEADER = "public, s-maxage=86400, stale-while-revalidate=604800, max-age=3600"
ANALYSIS_CACHE_HEADER = "public, s-maxage=604800, stale-while-revalidate=2592000, max-age=86400"
GEMINI_RATE_LIMIT_DETAIL = (
    "Demasiados pedidos de análise neste momento. Espera um pouco e tenta outra vez."
)


def parse_origins(value: str) -> list[str]:
    """Parse a comma-separated origin list. Browsers send origins without a trailing slash."""
    return [o.strip().rstrip("/") for o in value.split(",") if o.strip()]


def audio_suffix(filename: str | None) -> str:
    """Keep the upload's extension if it is a known audio type, otherwise fall back to .mp3."""
    ext = os.path.splitext(filename or "")[1].lower()
    return ext if ext in ALLOWED_AUDIO_EXTENSIONS else ".mp3"


# Configure CORS (override with CORS_ORIGINS="https://a.com,https://b.com").
# The API uses no cookies or auth headers, so credentials stay off.
origins = parse_origins(os.getenv("CORS_ORIGINS", DEFAULT_ORIGINS))

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-Poll-Secret"],
)


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


async def enforce_gemini_rate_limit(request: Request) -> None:
    allowed, retry_after = await redis_cache.check_rate_limit(client_ip(request))
    if allowed:
        return
    raise HTTPException(
        status_code=429,
        detail=GEMINI_RATE_LIMIT_DETAIL,
        headers={"Retry-After": str(retry_after)},
    )


def require_language(value: str) -> str:
    try:
        return normalize_language(value)
    except UnsupportedLanguageError:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported language. Choose one of: {', '.join(SUPPORTED_LANGUAGES)}.",
        )


def upload_size(file: UploadFile) -> int:
    # file.file is a SpooledTemporaryFile, so seek/tell gives the size without reading it into memory.
    file.file.seek(0, 2)
    size = file.file.tell()
    file.file.seek(0)
    return size


async def run_with_upload(file: UploadFile, func, *args, failure_detail: str):
    """Save the upload to a temp file, run the blocking func(path, *args) in a worker thread, clean up."""
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=audio_suffix(file.filename)) as tmp:
            shutil.copyfileobj(file.file, tmp)
            tmp_path = tmp.name
        # The Gemini SDK call is blocking: run it in a worker thread so other requests keep being served.
        return await run_in_threadpool(func, tmp_path, *args)
    except HTTPException:
        raise
    except GeminiAPIFailure as exc:
        logger.warning("Gemini API unavailable: %s", exc.detail)
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    except httpx.TimeoutException:
        logger.warning("Gemini call timed out")
        raise HTTPException(status_code=504, detail="The analysis took too long. Please try again.")
    except Exception:
        logger.exception("Gemini call failed")
        raise HTTPException(status_code=500, detail=failure_detail)
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                logger.warning("Could not remove temp file %s", tmp_path)


async def search_or_502(query: str):
    try:
        return await lrclib.search(query)
    except lrclib.LyricsServiceError:
        raise HTTPException(status_code=502, detail="The lyrics service is not responding. Please try again.")


@app.post("/api/analyze", response_model=AnalysisResponse)
async def analyze_endpoint(
    request: Request,
    target_language: str = Form(...),
    file: UploadFile | None = File(None),
    video_id: str | None = Form(None),
):
    """Fallback when the lyrics are not in LRCLIB: Gemini listens to the whole song, from an uploaded file
    or from a public YouTube video (video_id). Both stay on this path so the firewall's rate limit covers them."""
    language = require_language(target_language)
    await enforce_gemini_rate_limit(request)
    if video_id is not None:
        return attach_challenge_words(await listen_to_video(video_id, language))
    if file is None:
        raise HTTPException(status_code=422, detail="Send a music file or a YouTube video.")
    if upload_size(file) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="File too large. Maximum size is 20MB.")
    return attach_challenge_words(await run_with_upload(
        file, analyze_audio, language, failure_detail="Failed to analyze audio. Please try again."
    ))


@app.get("/api/search", response_model=CandidatesResponse)
async def search_endpoint(response: Response, q: str = Query(..., min_length=2, max_length=500)):
    """Search songs by name and/or artist."""
    if not song_search.quality_search_enabled():
        candidates = await search_or_502(q)
        response.headers["Cache-Control"] = SEARCH_CACHE_HEADER
        response.headers["X-Search-Cache"] = "legacy"
        return CandidatesResponse(query=q.strip(), candidates=candidates)
    try:
        outcome = await song_search.search_songs(q)
    except lrclib.LyricsServiceError as exc:
        failure = "rate_limited" if "rate limited" in str(exc) else "unavailable"
        logger.info("search_done status=unavailable failure_type=%s cache=skip upstream=0 zero=0", failure)
        raise HTTPException(status_code=502, detail="The lyrics service is not responding. Please try again.")
    response.headers["X-Search-Upstream-Requests"] = str(outcome.upstream_requests)
    response.headers["X-Search-Cache"] = outcome.cache
    response.headers["X-Search-Metadata"] = outcome.metadata_source
    response.headers["X-Search-Failure"] = outcome.failure_type
    if outcome.candidates:
        response.headers["Cache-Control"] = SEARCH_CACHE_HEADER
    else:
        # Empty results stay short-lived: a miss must not sit on the CDN as a permanent not-found.
        response.headers["Cache-Control"] = "private, max-age=30"
    return CandidatesResponse(
        query=outcome.query,
        candidates=outcome.candidates,
        status=outcome.status,
        message=outcome.message,
    )


@app.post("/api/search/confirm")
async def search_confirm_endpoint(body: SearchConfirmRequest):
    """Remember an explicit pick so the same written query resolves to that track next time."""
    await song_search.confirm_pick(
        body.query,
        body.track_id,
        title=body.title,
        artist=body.artist,
        duration=body.duration,
    )
    return {"ok": True}


@app.post("/api/resolve-link", response_model=CandidatesResponse)
async def resolve_link_endpoint(body: LinkRequest):
    """Read the song title from a Spotify or Apple Music track link or a YouTube video link, then search it."""
    try:
        link = links.parse_link(body.url)
    except links.InvalidLinkError:
        raise HTTPException(status_code=422, detail="Paste a Spotify track link or a YouTube video link.")
    try:
        title, author = await links.fetch_title(link)
    except links.LinkLookupError:
        raise HTTPException(status_code=422, detail="Could not read the song from that link.")
    queries = links.lrclib_search_queries(link, title, author)
    query = queries[0]
    candidates: list = []
    for attempt in queries:
        candidates = await search_or_502(attempt)
        if candidates:
            query = attempt
            break
    if link.provider == "youtube":
        return CandidatesResponse(query=query, candidates=candidates, video_id=link.item_id)
    # Spotify and Apple Music give no audio: the app finds the same song on YouTube from these when it must listen.
    return CandidatesResponse(query=query, candidates=candidates, link_title=links.clean_title(title), link_artist=author or None)


async def search_with_text_or_502(query: str):
    try:
        return await lrclib.search_with_text(query)
    except lrclib.LyricsServiceError:
        raise HTTPException(status_code=502, detail="The lyrics service is not responding. Please try again.")


NOT_RECOGNISED = CandidatesResponse(query="", candidates=[], recognized=False)


@app.post("/api/identify", response_model=CandidatesResponse)
async def identify_endpoint(request: Request, file: UploadFile = File(...)):
    """Recognise a short audio clip (the browser sends ~30 s), then search its lyrics.

    A name from Gemini counts only when the words it heard are in that song's lyrics, so a guess
    for a clip it does not know becomes "not recognised" instead of a wrong song.
    """
    if upload_size(file) > MAX_CLIP_SIZE:
        raise HTTPException(status_code=413, detail="Clip too large. Maximum size is 4MB.")
    await enforce_gemini_rate_limit(request)
    found = await run_with_upload(
        file, identify_song, failure_detail="Failed to recognise the song. Please try again."
    )
    if not found.recognized or not heard_words(found.heard_lyrics):
        return NOT_RECOGNISED
    query = f"{found.artist} {found.title}".strip()
    results = await search_with_text_or_502(query)
    if not results and found.artist:
        results = await search_with_text_or_502(found.title)
    if not results:
        # Nothing to check the name against: say the lyrics were not found, without naming a song.
        return CandidatesResponse(query=query, candidates=[], recognized=True)
    confirmed = [c for c, text in results if lyrics_match(found.heard_lyrics, text)]
    if not confirmed:
        logger.info("Identify guess not confirmed by the lyrics: %s", query)
        return NOT_RECOGNISED
    others = [c for c, _ in results if c not in confirmed]
    return CandidatesResponse(
        query=query,
        candidates=confirmed + others,
        identified_title=found.title,
        identified_artist=found.artist or None,
        recognized=True,
    )


async def load_lyrics(
    track_id: int,
    *,
    title: str = "",
    artist: str = "",
    duration: float | None = None,
) -> lyrics_resolver.ResolvedLyrics:
    """Cache and multi-provider cascade -> resolved lyrics, or an HTTP error the user can understand."""
    if search_cache.is_synthetic(track_id) or track_id <= 0:
        meta = await search_cache.metadata_for(track_id) or {}
        resolved_title = (title or meta.get("title") or "").strip()
        resolved_artist = (artist or meta.get("artist") or "").strip()
        resolved_duration = duration if duration is not None else meta.get("duration")
        if not resolved_title:
            raise HTTPException(status_code=404, detail="Song not found.")
        try:
            resolved = await lyrics_resolver.resolve_for_metadata(
                artist=resolved_artist,
                title=resolved_title,
                duration=resolved_duration,
            )
        except lrclib.LyricsServiceError:
            raise HTTPException(status_code=502, detail="The lyrics service is not responding. Please try again.")
        except lyrics_resolver.LyricsTransientError:
            raise HTTPException(
                status_code=502,
                detail="The lyrics service is temporarily unavailable. Please try again.",
            )
        if resolved is None or not resolved.lines:
            raise HTTPException(status_code=404, detail="No lyrics found for this song.")
        if resolved.instrumental:
            raise HTTPException(status_code=422, detail="This song is instrumental, so it has no lyrics.")
        return resolved

    negative_key = f"lrclib:{track_id}"
    if await redis_cache.is_negative(negative_key):
        raise HTTPException(status_code=404, detail="Song not found.")

    try:
        resolved = await lyrics_resolver.resolve_for_lrclib_id(track_id)
    except lrclib.LyricsServiceError:
        raise HTTPException(status_code=502, detail="The lyrics service is not responding. Please try again.")
    except lyrics_resolver.LyricsTransientError:
        raise HTTPException(
            status_code=502,
            detail="The lyrics service is temporarily unavailable. Please try again.",
        )
    if resolved is None:
        await redis_cache.set_negative(negative_key)
        raise HTTPException(status_code=404, detail="Song not found.")
    if resolved.instrumental:
        raise HTTPException(status_code=422, detail="This song is instrumental, so it has no lyrics.")
    if not resolved.lines:
        await redis_cache.set_negative(negative_key)
        raise HTTPException(status_code=404, detail="No lyrics found for this song.")
    return resolved


async def run_gemini(func, *args, failure_detail: str, **kwargs):
    try:
        return await run_in_threadpool(func, *args, **kwargs)
    except UnsupportedLanguageError:
        raise HTTPException(status_code=422, detail="Unsupported language.")
    except VideoUnavailableError:
        raise HTTPException(status_code=422, detail=VIDEO_UNREADABLE)
    except GeminiAPIFailure as exc:
        logger.warning("Gemini API unavailable: %s", exc.detail)
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    except httpx.TimeoutException:
        logger.warning("Gemini call timed out")
        raise HTTPException(status_code=504, detail="The analysis took too long. Please try again.")
    except Exception:
        logger.exception(failure_detail)
        raise HTTPException(status_code=500, detail=failure_detail)


_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
MAX_VIDEO_SECONDS = 10 * 60
VIDEO_UNREADABLE = "Could not listen to this video."


async def listen_to_video(video_id: str, language: str) -> AnalysisResponse:
    """Lyrics for a YouTube video that LRCLIB does not have.

    Lyrics heard before come from the store and only get translated; otherwise Gemini listens to the
    video, and what it wrote down is kept for the next person.
    """
    if not _VIDEO_ID.match(video_id):
        raise HTTPException(status_code=422, detail="Paste a Spotify track link or a YouTube video link.")
    try:
        details = await youtube.video_details(video_id)
    except youtube.VideoServiceError:
        details = {}  # YouTube can't be asked: let Gemini try, it says so if it can't open the video.
    if details is None:
        raise HTTPException(status_code=404, detail="Video not found.")
    if details and not details.get("public"):
        raise HTTPException(status_code=422, detail="This video is private or unlisted.")
    if (details.get("seconds") or 0) > MAX_VIDEO_SECONDS:
        raise HTTPException(status_code=422, detail="This video is longer than 10 minutes.")
    title, artist = links.split_title(details.get("title", ""), details.get("channel", ""))
    duration = details.get("seconds") if details else None
    track_key = cache_coordinator.track_key_for(artist, title, duration)

    lyrics_hit = await cache_coordinator.lyrics_lookup(
        video_id=video_id, track_key=track_key, duration_seconds=duration
    )
    stored_lines = lyrics_hit.lines if lyrics_hit else None
    stored_title = lyrics_hit.title if lyrics_hit else ""
    stored_artist = lyrics_hit.artist if lyrics_hit else ""
    stored_synced = lyrics_hit.synced if lyrics_hit else True

    if not stored_lines:
        provider_hit = await lyrics_resolver.resolve_for_metadata(
            artist=artist,
            title=title,
            duration=duration,
            video_id=video_id,
            track_key=track_key,
        )
        if provider_hit and provider_hit.lines:
            stored_lines = provider_hit.lines
            stored_title = provider_hit.title
            stored_artist = provider_hit.artist
            stored_synced = provider_hit.synced

    if not stored_lines:
        stored_legacy = await lyrics_store.get(video_id)
        if stored_legacy:
            if duration and is_transcription_partial(stored_legacy.lines, duration):
                logger.info(
                    "lyrics_cache outcome=ignore_partial_gemini track_key=%s video_id=%s line_count=%s duration=%s source=heard_lyrics",
                    track_key,
                    video_id,
                    len(stored_legacy.lines),
                    duration,
                )
            else:
                stored_lines = stored_legacy.lines
                stored_title = stored_legacy.title
                stored_artist = stored_legacy.artist
                stored_synced = stored_legacy.synced
                await cache_coordinator.store_lyrics_layers(
                    track_key=track_key,
                    title=stored_title,
                    artist=stored_artist,
                    lines=stored_lines,
                    synced=stored_synced,
                    source="gemini",
                    video_id=video_id,
                    duration=duration,
                )

    cached_analysis = await cache_coordinator.read_full_analysis(track_key, language)
    if cached_analysis and stored_lines:
        return cached_analysis.model_copy(
            update={
                "lyrics": stored_lines,
                "source": "gemini_video",
                "title": stored_title or title or None,
                "artist": stored_artist or artist or None,
                "synced": stored_synced,
            }
        )

    if stored_lines:
        result = await run_gemini(
            explain_lyrics,
            stored_lines,
            stored_title,
            stored_artist,
            language,
            stored_synced,
            failure_detail="Failed to analyze the lyrics. Please try again.",
        )
        result = result.model_copy(
            update={
                "source": "gemini_video",
                "title": stored_title or title or None,
                "artist": stored_artist or artist or None,
            }
        )
        await cache_coordinator.write_full_analysis(track_key, language, result)
        return result

    result = await run_gemini(
        analyze_youtube,
        video_id,
        language,
        title,
        artist,
        duration,
        failure_detail="Failed to analyze audio. Please try again.",
    )
    if not result.lyrics:
        raise HTTPException(status_code=422, detail="No one sings in this video.")
    partial_transcription = is_transcription_partial(result.lyrics, duration)
    if partial_transcription:
        logger.warning(
            "skip_partial_cache video_id=%s track_key=%s line_count=%s duration=%s",
            video_id,
            track_key,
            len(result.lyrics),
            duration,
        )
    else:
        await lyrics_store.put(video_id, title, artist, result.lyrics, result.synced)
        await cache_coordinator.store_lyrics_layers(
            track_key=track_key,
            title=title,
            artist=artist,
            lines=result.lyrics,
            synced=result.synced,
            source="gemini",
            video_id=video_id,
            duration=duration,
        )
        await cache_coordinator.write_full_analysis(track_key, language, result)
    return result.model_copy(update={"title": title or None, "artist": artist or None})


@app.get("/api/lyrics/{track_id}", response_model=LyricsResponse)
async def lyrics_endpoint(
    track_id: int,
    response: Response,
    title: str = Query("", max_length=200),
    artist: str = Query("", max_length=200),
    duration: float | None = Query(None, ge=0, le=3600),
):
    """Just the lyrics (about a second): the app shows them while translation and meaning load."""
    if track_id <= 0 and not search_cache.is_synthetic(track_id):
        raise HTTPException(status_code=422, detail="Song not found.")
    resolved = await load_lyrics(track_id, title=title, artist=artist, duration=duration)
    response.headers["Cache-Control"] = LYRICS_CACHE_HEADER
    return LyricsResponse(
        track_id=track_id,
        title=resolved.title,
        artist=resolved.artist,
        synced=resolved.synced,
        lyrics=resolved.lines,
        source=resolved.source,
        has_timestamps=resolved.has_timestamps,
    )


@app.get("/api/lyrics/{track_id}/translation", response_model=TranslationResponse)
async def translation_endpoint(
    request: Request, track_id: int, response: Response, lang: str = Query(..., max_length=40)
):
    language = require_language(lang)
    await enforce_gemini_rate_limit(request)
    resolved = await load_lyrics(
        track_id,
        title=request.query_params.get("title") or "",
        artist=request.query_params.get("artist") or "",
    )
    lines, title, artist, track_key = resolved.lines, resolved.title, resolved.artist, resolved.track_key
    cached = await cache_coordinator.read_translation(track_key, language)
    if cached:
        response.headers["Cache-Control"] = ANALYSIS_CACHE_HEADER
        return cached
    translation = await run_gemini(
        translate_lines, lines, title, artist, language, failure_detail="Failed to translate the lyrics. Please try again."
    )
    response.headers["Cache-Control"] = ANALYSIS_CACHE_HEADER
    if copied_unchanged(lines, translation):
        payload = TranslationResponse(translation=blank_translation(lines), same_language=True)
    else:
        payload = TranslationResponse(translation=translation)
    await cache_coordinator.write_translation(track_key, language, payload)
    return payload


@app.get("/api/lyrics/{track_id}/meaning", response_model=MeaningResponse)
async def meaning_endpoint(
    request: Request, track_id: int, response: Response, lang: str = Query(..., max_length=40)
):
    language = require_language(lang)
    await enforce_gemini_rate_limit(request)
    resolved = await load_lyrics(
        track_id,
        title=request.query_params.get("title") or "",
        artist=request.query_params.get("artist") or "",
    )
    lines, title, artist, track_key = resolved.lines, resolved.title, resolved.artist, resolved.track_key
    cached = await cache_coordinator.read_meaning(track_key, language)
    if cached:
        response.headers["Cache-Control"] = ANALYSIS_CACHE_HEADER
        return attach_challenge_words(cached, lines, title, artist)
    meaning, expressions = await run_gemini(
        explain_meaning, lines, title, artist, language, failure_detail="Failed to analyze the lyrics. Please try again."
    )
    response.headers["Cache-Control"] = ANALYSIS_CACHE_HEADER
    payload = MeaningResponse(
        meaning=meaning,
        expressions=expressions,
        same_language=is_language(meaning.song_language, language),
    )
    await cache_coordinator.write_meaning(track_key, language, payload)
    return attach_challenge_words(payload, lines, title, artist)


@app.post("/api/lyrics/analyze", response_model=AnalysisResponse)
async def analyze_lyrics_endpoint(request: Request, body: LyricsAnalysisRequest):
    """Everything in one answer (older clients). Meaning runs first; translation is skipped when redundant."""
    language = require_language(body.target_language)
    await enforce_gemini_rate_limit(request)
    resolved = await load_lyrics(body.track_id)
    lines, synced, title, artist, track_key = (
        resolved.lines,
        resolved.synced,
        resolved.title,
        resolved.artist,
        resolved.track_key,
    )
    cached = await cache_coordinator.read_full_analysis(track_key, language)
    if cached:
        return attach_challenge_words(cached.model_copy(
            update={
                "lyrics": lines,
                "title": title,
                "artist": artist,
                "synced": synced,
                "source": resolved.source,
            }
        ))

    deadline = time.monotonic() + get_analysis_budget_seconds()
    cached_translation = await cache_coordinator.read_translation(track_key, language)
    cached_meaning = await cache_coordinator.read_meaning(track_key, language)

    if cached_meaning:
        meaning = cached_meaning.meaning
        expressions = cached_meaning.expressions
    else:
        meaning, expressions = await run_gemini(
            explain_meaning,
            lines,
            title,
            artist,
            language,
            failure_detail="Failed to analyze the lyrics. Please try again.",
            deadline=deadline,
        )
        meaning_resp = MeaningResponse(
            meaning=meaning,
            expressions=expressions,
            same_language=is_language(meaning.song_language, language),
        )
        await cache_coordinator.write_meaning(track_key, language, meaning_resp)
        cached_meaning = meaning_resp

    skip_translation = cached_meaning.same_language or is_language(meaning.song_language, language)

    if cached_translation:
        translation = cached_translation.translation
        tr_same = cached_translation.same_language
    elif skip_translation:
        translation = blank_translation(lines)
        tr_same = True
        await cache_coordinator.write_translation(
            track_key, language, TranslationResponse(translation=translation, same_language=True)
        )
    else:
        translated = await run_gemini(
            translate_lines,
            lines,
            title,
            artist,
            language,
            failure_detail="Failed to translate the lyrics. Please try again.",
            deadline=deadline,
        )
        if copied_unchanged(lines, translated):
            tr_payload = TranslationResponse(translation=blank_translation(lines), same_language=True)
        else:
            tr_payload = TranslationResponse(translation=translated)
        await cache_coordinator.write_translation(track_key, language, tr_payload)
        translation = tr_payload.translation
        tr_same = tr_payload.same_language

    result = build_analysis_response(
        lines=lines,
        title=title,
        artist=artist,
        synced=synced,
        language=language,
        meaning=meaning,
        expressions=expressions,
        translation=translation,
        same_language=tr_same or skip_translation,
    )
    await cache_coordinator.write_full_analysis(track_key, language, result)
    return attach_challenge_words(result.model_copy(update={"source": resolved.source}))


@app.get("/api/video", response_model=VideoResponse)
async def video_endpoint(
    response: Response,
    title: str = Query(..., min_length=1, max_length=200),
    artist: str = Query("", max_length=200),
    duration: float | None = Query(None, ge=0, le=3600),
):
    """The song on YouTube to play in the app (its audio upload first), or null when none is found or no key is set."""
    try:
        found = await youtube.find_video_item(title, artist, duration)
    except youtube.VideoServiceError:
        return VideoResponse(video_id=None)
    if not found:
        return VideoResponse(video_id=None)
    response.headers["Cache-Control"] = ANALYSIS_CACHE_HEADER
    return VideoResponse(video_id=found["id"], title=found["title"], channel=found["channel"])


MAX_METRICS_BODY = 8 * 1024


@app.post("/api/m", status_code=204)
async def metrics_endpoint(request: Request):
    """Success measurement: the app sends a few events (name and fixed values), and each adds +1 to today's row.

    Sent as plain text so the browser needs no preflight. Only from the app's own site, only events on the
    list, at most 20 per request. No id, no IP and no log: see app/services/metrics.py.
    """
    origin = (request.headers.get("origin") or "").rstrip("/")
    if origin not in origins:
        return Response(status_code=403)
    raw = await request.body()
    if len(raw) > MAX_METRICS_BODY:
        return Response(status_code=413)
    try:
        body = json.loads(raw or b"{}")
    except (ValueError, UnicodeDecodeError):
        return Response(status_code=400)
    pairs = metrics.clean_batch(body.get("events") if isinstance(body, dict) else None)
    await metrics.record(pairs)
    return Response(status_code=204)


@app.get("/")
def read_root():
    return {"message": "Sinfonia API is running"}


def _spotify_config_flags() -> dict:
    from app.services import push_service, spotify_service

    return {
        "spotify_configured": spotify_service.spotify_configured(),
        "push_configured": push_service.push_configured(),
    }


@app.get("/api/health")
def health():
    """Configuration check without calling Gemini: is a key set, and which model will be used."""
    return {
        "status": "ok",
        "gemini_key_configured": bool(os.getenv("GEMINI_API_KEY")),
        "youtube_key_configured": youtube.is_configured(),
        "redis_configured": redis_cache.configured(),
        "supabase_configured": bool(os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_SERVICE_KEY")),
        "lyrica_configured": lyrics_resolver.lyrica_configured(),
        "syncedlyrics_available": lyrics_resolver.syncedlyrics_available(),
        "lyrics_sources": {
            source: lyrics_resolver.source_enabled(source)
            for source in lyrics_resolver.fallback_source_order()
        },
        "search_quality_v2": song_search.quality_search_enabled(),
        "search_metadata_musicbrainz": musicbrainz.enabled(),
        "model": get_model_id(),
        **_spotify_config_flags(),
    }


@app.get("/api/spotify/config")
def spotify_config():
    from app.services import push_service

    flags = _spotify_config_flags()
    return {
        **flags,
        "vapid_public_key": push_service.vapid_public_key() if flags["push_configured"] else None,
    }


@app.get("/api/spotify/auth-url")
async def spotify_auth_url(language: str = Query("Portuguese", max_length=40)):
    from app.services.spotify_service import SpotifyNotConfigured, build_auth_url

    if not _spotify_config_flags().get("spotify_configured"):
        raise HTTPException(status_code=503, detail="Spotify is not configured on this server.")
    try:
        return await build_auth_url(language)
    except SpotifyNotConfigured:
        raise HTTPException(status_code=503, detail="Spotify is not configured on this server.")


@app.get("/api/spotify/callback")
async def spotify_callback(
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    from app.services.spotify_service import (
        SpotifyNotConfigured,
        exchange_code_and_connect,
        redirect_error,
        redirect_success,
    )

    if error or not code or not state:
        return RedirectResponse(redirect_error(error or "cancelled"), status_code=302)
    try:
        connection_id = await exchange_code_and_connect(code, state)
        return RedirectResponse(redirect_success(connection_id), status_code=302)
    except ValueError:
        return RedirectResponse(redirect_error("invalid_state"), status_code=302)
    except SpotifyNotConfigured:
        return RedirectResponse(redirect_error("not_configured"), status_code=302)
    except httpx.HTTPStatusError:
        logger.warning("Spotify token exchange failed")
        return RedirectResponse(redirect_error("token_exchange"), status_code=302)
    except Exception:
        logger.exception("Spotify callback failed")
        return RedirectResponse(redirect_error("unknown"), status_code=302)


@app.get("/api/spotify/now-playing")
async def spotify_now_playing(connection_id: str = Query(..., min_length=8, max_length=80)):
    from app.services.spotify_service import SpotifyNotConfigured, now_playing

    if not _spotify_config_flags().get("spotify_configured"):
        raise HTTPException(status_code=503, detail="Spotify is not configured on this server.")
    try:
        track = await now_playing(connection_id)
    except ValueError as exc:
        if str(exc) == "not_found":
            raise HTTPException(status_code=404, detail="Connection not found.")
        raise
    except SpotifyNotConfigured:
        raise HTTPException(status_code=503, detail="Spotify is not configured on this server.")
    except httpx.HTTPStatusError:
        raise HTTPException(status_code=502, detail="Spotify is not responding. Try again.")
    if not track.playing:
        return {"playing": False}
    return {
        "playing": True,
        "spotify_track_id": track.spotify_track_id,
        "title": track.title,
        "artist": track.artist,
        "duration_ms": track.duration_ms,
        "progress_ms": track.progress_ms,
        "album_art": track.album_art,
        "spotify_url": track.spotify_url,
        "lrclib_id": track.lrclib_id,
        "has_timestamps": track.has_timestamps,
        "meaning_preview": track.meaning_preview,
    }


@app.post("/api/push/subscribe")
async def push_subscribe(body: PushSubscribeRequest):
    from app.services.spotify_store import get_connection, set_notifications_enabled, upsert_push_subscription

    p256dh = (body.keys or {}).get("p256dh") or ""
    auth = (body.keys or {}).get("auth") or ""
    if not p256dh or not auth:
        raise HTTPException(status_code=422, detail="Push keys are required.")
    conn = await get_connection(body.connection_id)
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found.")
    if body.language:
        try:
            lang = require_language(body.language)
        except HTTPException:
            lang = conn.language
    else:
        lang = conn.language
    await upsert_push_subscription(body.connection_id, body.endpoint, p256dh, auth)
    await set_notifications_enabled(body.connection_id, True)
    if lang != conn.language:
        from app.services.spotify_store import upsert_connection

        await upsert_connection(
            connection_id=conn.connection_id,
            spotify_user_id=conn.spotify_user_id,
            display_name=conn.display_name,
            refresh_token_enc=conn.refresh_token_enc,
            language=lang,
        )
    return {"ok": True}


@app.post("/api/push/unsubscribe")
async def push_unsubscribe(body: PushUnsubscribeRequest):
    from app.services.spotify_store import delete_push_subscriptions_for_connection, get_connection

    conn = await get_connection(body.connection_id)
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found.")
    removed = await delete_push_subscriptions_for_connection(body.connection_id, body.endpoint)
    return {"ok": True, "removed": removed}


@app.post("/api/spotify/disconnect")
async def spotify_disconnect(body: SpotifyDisconnectRequest):
    from app.services.spotify_service import disconnect

    await disconnect(body.connection_id)
    return {"ok": True}


@app.post("/api/spotify/poll")
async def spotify_poll(request: Request):
    from app.services.spotify_service import poll_all_connections

    secret = os.getenv("SPOTIFY_POLL_SECRET", "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="Spotify poll is not configured.")
    header = request.headers.get("x-poll-secret") or request.headers.get("X-Poll-Secret") or ""
    if header != secret:
        raise HTTPException(status_code=401, detail="Unauthorized.")
    if not _spotify_config_flags().get("spotify_configured"):
        raise HTTPException(status_code=503, detail="Spotify is not configured on this server.")
    stats = await poll_all_connections()
    return {"ok": True, **stats}
