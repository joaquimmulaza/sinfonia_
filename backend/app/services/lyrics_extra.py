"""YouTube Music and Lrcmux lyric lookups.

YouTube Music uses ytmusicapi: search songs, read the watch-playlist lyrics
browseId, then get_lyrics with timestamps. That public flow is the same one
documented by Lyrica (https://github.com/Wilooper/Lyrica), MIT License,
Copyright (c) 2026 Wilooper & thinkely(shaurya singh). This module does not
run Lyrica as a server and does not use Lyrica's Groq translation.

Lrcmux is the free API at https://api.lrcmux.dev. Requests send a stable
User-Agent. Word-level and line-level timestamps are both accepted.
"""
from __future__ import annotations

import logging
from typing import Optional

import httpx

from app.services import lrclib
from app.services.track_key import artists_compatible, titles_compatible

_EAST_ASIAN = (
    (0x3040, 0x30FF),
    (0x3400, 0x9FFF),
    (0xAC00, 0xD7AF),
    (0x1100, 0x11FF),
)


def _has_east_asian(text: str) -> bool:
    for ch in text or "":
        code = ord(ch)
        if any(start <= code <= end for start, end in _EAST_ASIAN):
            return True
    return False

logger = logging.getLogger(__name__)

OUTCOME_FOUND = "found"
OUTCOME_NO_LYRICS = "no_lyrics"
OUTCOME_RATE_LIMITED = "rate_limited"
OUTCOME_ERROR = "error"

LRCMUX_BASE_URL = "https://api.lrcmux.dev"


def ms_to_lrc_stamp(ms: int | float) -> str:
    total = max(0, int(ms))
    minutes = total // 60000
    seconds = (total % 60000) / 1000.0
    return f"[{minutes:02d}:{seconds:05.2f}]"


def lines_to_lrc(lines: list[tuple[int, str]]) -> str:
    rows = []
    for start_ms, text in lines:
        cleaned = (text or "").strip()
        if not cleaned:
            continue
        rows.append(f"{ms_to_lrc_stamp(start_ms)} {cleaned}")
    return "\n".join(rows)


def _parse_retry_after(value: Optional[str]) -> float:
    if not value:
        return 1.0
    try:
        return max(0.0, float(value.strip()))
    except ValueError:
        return 1.0


def _ytmusic_client():
    from ytmusicapi import YTMusic

    return YTMusic()


def _pick_ytmusic_video(results: list, artist: str, title: str) -> Optional[str]:
    title_only = []
    for item in results or []:
        video_id = item.get("videoId")
        if not video_id:
            continue
        item_title = str(item.get("title") or "")
        item_artists = " ".join(
            str(a.get("name") or "") for a in (item.get("artists") or []) if isinstance(a, dict)
        )
        if not titles_compatible(title, item_title):
            continue
        if artists_compatible(artist, item_artists):
            return video_id
        # 아이유 and IU are the same artist in different scripts. Same-script
        # names still have to match, so a short title cannot pick another song.
        if _has_east_asian(artist) != _has_east_asian(item_artists):
            title_only.append(video_id)
    if title_only:
        return title_only[0]
    return None


def fetch_ytmusic(artist: str, title: str) -> tuple[Optional[str], str, Optional[float]]:
    """Return (lyrics text, outcome, retry_after) from YouTube Music."""
    try:
        ytmusic = _ytmusic_client()
        query = f"{title} {artist}".strip()
        results = ytmusic.search(query, filter="songs", limit=5)
        video_id = _pick_ytmusic_video(results, artist, title)
        if not video_id:
            return None, OUTCOME_NO_LYRICS, None
        watch = ytmusic.get_watch_playlist(videoId=video_id)
        browse_id = (watch or {}).get("lyrics")
        if not browse_id:
            return None, OUTCOME_NO_LYRICS, None
        payload = ytmusic.get_lyrics(browseId=browse_id, timestamps=True)
    except Exception as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        if status == 429:
            headers = getattr(getattr(exc, "response", None), "headers", {}) or {}
            retry_after = _parse_retry_after(headers.get("Retry-After") if hasattr(headers, "get") else None)
            return None, OUTCOME_RATE_LIMITED, retry_after
        message = str(exc).lower()
        if "429" in message or "too many" in message:
            return None, OUTCOME_RATE_LIMITED, 1.0
        logger.info("lyrics_source source=ytmusic outcome=error error=%s", type(exc).__name__)
        return None, OUTCOME_ERROR, None

    if not payload:
        return None, OUTCOME_NO_LYRICS, None
    raw = payload.get("lyrics")
    if payload.get("hasTimestamps") and isinstance(raw, list):
        timed = []
        for line in raw:
            text = getattr(line, "text", None)
            start = getattr(line, "start_time", None)
            if text is None and isinstance(line, dict):
                text = line.get("text")
                start = line.get("start_time", line.get("startTime"))
            if start is None or not str(text or "").strip():
                continue
            timed.append((int(start), str(text)))
        lrc = lines_to_lrc(timed)
        if lrc:
            return lrc, OUTCOME_FOUND, None
    if isinstance(raw, str) and raw.strip():
        return raw.strip(), OUTCOME_FOUND, None
    if isinstance(raw, list):
        plain = "\n".join(
            str(getattr(line, "text", None) or (line.get("text") if isinstance(line, dict) else line) or "").strip()
            for line in raw
        ).strip()
        if plain:
            return plain, OUTCOME_FOUND, None
    return None, OUTCOME_NO_LYRICS, None


def lrcmux_json_to_text(payload: dict) -> Optional[str]:
    """Turn a Lrcmux JSON body into LRC when timestamps exist, otherwise plain text."""
    lines = payload.get("lines") or []
    meta = payload.get("meta") or {}
    level = str(meta.get("level") or "none")
    timed = []
    plain = []
    for line in lines:
        if not isinstance(line, dict):
            continue
        text = str(line.get("text") or "").strip()
        if not text:
            continue
        plain.append(text)
        start = line.get("start")
        if start is not None and level in ("word", "line"):
            timed.append((int(start), text))
    if timed:
        return lines_to_lrc(timed)
    if plain:
        return "\n".join(plain)
    return None


def fetch_lrcmux(
    artist: str,
    title: str,
    duration: Optional[float] = None,
    *,
    timeout: float = 4.0,
    base_url: str = LRCMUX_BASE_URL,
) -> tuple[Optional[str], str, Optional[float]]:
    """Return (lyrics text, outcome, retry_after) from Lrcmux."""
    params = {
        "artist": artist,
        "title": title,
        "format": "json",
        "level": "word",
    }
    if duration:
        params["duration"] = int(duration)
    url = f"{base_url.rstrip('/')}/get"
    try:
        with httpx.Client(timeout=timeout, headers={"User-Agent": lrclib.USER_AGENT}) as client:
            response = client.get(url, params=params)
    except httpx.TimeoutException:
        return None, "timeout", None
    except httpx.HTTPError as exc:
        logger.info("lyrics_source source=lrcmux outcome=error error=%s", type(exc).__name__)
        return None, OUTCOME_ERROR, None

    if response.status_code == 429:
        return None, OUTCOME_RATE_LIMITED, _parse_retry_after(response.headers.get("Retry-After"))
    if response.status_code in (400, 404):
        return None, OUTCOME_NO_LYRICS, None
    if response.status_code >= 500:
        return None, OUTCOME_ERROR, None
    if response.status_code != 200:
        return None, OUTCOME_ERROR, None
    try:
        payload = response.json()
    except ValueError:
        return None, OUTCOME_ERROR, None
    if not isinstance(payload, dict):
        return None, OUTCOME_ERROR, None
    track = payload.get("track") or {}
    got_artist = str(track.get("artist") or "")
    got_title = str(track.get("title") or "")
    if got_artist and got_title:
        if not titles_compatible(title, got_title) or not artists_compatible(artist, got_artist):
            return None, OUTCOME_NO_LYRICS, None
    text = lrcmux_json_to_text(payload)
    if not text:
        return None, OUTCOME_NO_LYRICS, None
    return text, OUTCOME_FOUND, None
