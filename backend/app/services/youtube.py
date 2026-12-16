"""Find one embeddable YouTube video for a song, with the YouTube Data API v3.

The API key comes from YOUTUBE_API_KEY. Without it, find_video returns None and the app
falls back to lyrics only. Each search costs quota, so results are kept per instance and
the endpoint is cached by the CDN.
"""
import html
import logging
import os
import re
from collections import OrderedDict
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

SEARCH_URL = "https://www.googleapis.com/youtube/v3/search"
TIMEOUT_SECONDS = 8.0
CACHE_SIZE = 500
_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_CACHE: "OrderedDict[str, Optional[dict]]" = OrderedDict()


class VideoServiceError(Exception):
    """YouTube could not be reached or refused the request (bad key, quota)."""


def api_key() -> str:
    return os.getenv("YOUTUBE_API_KEY", "").strip()


def is_configured() -> bool:
    return bool(api_key())


def build_query(title: str, artist: str) -> str:
    return " ".join(part.strip() for part in (artist, title) if part and part.strip())


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=False)


SEARCH_RESULTS = 8
VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos"
# Uploads that change the song itself, so the lyrics' timing would not match.
_ALTERED = re.compile(
    r"\b(8d|slowed|sped ?up|nightcore|reverb|remix|cover|karaoke|instrumental|live|acoustic|lyrics? video|mashup|bass ?boost(ed)?)\b",
    re.IGNORECASE,
)
_ISO_DURATION = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")


def parse_duration(value: str) -> Optional[int]:
    match = _ISO_DURATION.match(value or "")
    if not match:
        return None
    hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return hours * 3600 + minutes * 60 + seconds


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (text or "").lower())


def rank(item: dict, title: str, artist: str, duration: Optional[float]) -> Optional[int]:
    """Lower is better; None drops the upload. Who owns the channel comes first, then audio before video:
    1) the artist's "- Topic" release, 2) audio from the artist's own channel (or its VEVO),
    3) a video from the artist's own channel, 4) an audio upload from anyone else, 5) any other video.
    A re-upload titled "Official Audio" on someone else's channel is not official, so it comes after
    everything the artist published."""
    video_title = item.get("title", "")
    channel = item.get("channel", "")
    if _ALTERED.search(video_title) and not _ALTERED.search(title):
        return None
    core_title = _norm(re.sub(r"\s*[\(\[].*?[\)\]]", "", title or ""))
    title_missing = bool(core_title) and core_title not in _norm(video_title)
    artist_key = _norm(artist)
    channel_key = _norm(re.sub(r"\s*-\s*Topic$", "", channel, flags=re.IGNORECASE))
    from_artist = bool(artist_key) and (artist_key in channel_key or channel_key.replace("vevo", "") == artist_key)
    is_audio = "audio" in video_title.lower()
    if channel.lower().endswith("- topic") and from_artist:
        score = 0
    elif from_artist and is_audio:
        score = 10
    elif from_artist:
        score = 20
    elif is_audio:
        score = 30
    else:
        score = 40
    if title_missing:
        score += 40
    if duration and item.get("seconds"):
        gap = abs(item["seconds"] - duration)
        if gap > 15:
            # Probably another version (extended, radio edit): its timing would not match the lyrics.
            score += 35
        elif gap > 4:
            score += 5
    return score


async def find_video(title: str, artist: str, duration: Optional[float] = None) -> Optional[str]:
    """Return the id of the song's best embeddable upload on YouTube, preferring its audio, or None."""
    item = await find_video_item(title, artist, duration)
    return item["id"] if item else None


async def find_video_item(title: str, artist: str, duration: Optional[float] = None) -> Optional[dict]:
    """Like find_video, with the upload's title and channel: {"id", "title", "channel"} or None."""
    key = api_key()
    query = build_query(title, artist)
    if not key or not query:
        return None
    cache_key = f"{query.lower()}|{round(duration or 0)}"
    if cache_key in _CACHE:
        _CACHE.move_to_end(cache_key)
        return _CACHE[cache_key]
    search_params = {
        "part": "snippet",
        "type": "video",
        "maxResults": SEARCH_RESULTS,
        "videoEmbeddable": "true",
        "videoCategoryId": "10",  # Music
        # "audio" favours the album upload, whose timing matches LRCLIB better than a music video's.
        "q": f"{query} audio",
        "key": key,
    }
    try:
        async with make_client() as client:
            response = await client.get(SEARCH_URL, params=search_params)
            response.raise_for_status()
            items = []
            for item in response.json().get("items") or []:
                video_id = str((item.get("id") or {}).get("videoId") or "")
                if _VIDEO_ID.match(video_id):
                    snippet = item.get("snippet") or {}
                    items.append({
                        "id": video_id,
                        "title": html.unescape(str(snippet.get("title") or "")),
                        "channel": html.unescape(str(snippet.get("channelTitle") or "")),
                    })
            if items and duration:
                # One cheap call for all lengths, so an upload of the same song with a long intro ranks lower.
                details = await client.get(VIDEOS_URL, params={
                    "part": "contentDetails", "id": ",".join(i["id"] for i in items), "key": key,
                })
                details.raise_for_status()
                lengths = {
                    str(v.get("id")): parse_duration(str((v.get("contentDetails") or {}).get("duration") or ""))
                    for v in details.json().get("items") or []
                }
                for item in items:
                    item["seconds"] = lengths.get(item["id"])
    except (httpx.HTTPError, ValueError) as exc:
        # Never log the request URL: it carries the key.
        logger.warning("YouTube search failed: %s", type(exc).__name__)
        raise VideoServiceError("YouTube search failed") from exc
    ranked = []
    for position, item in enumerate(items):
        score = rank(item, title, artist, duration)
        if score is not None:
            ranked.append((score, position))
    best = items[min(ranked)[1]] if ranked else None
    found = {"id": best["id"], "title": best["title"], "channel": best["channel"]} if best else None
    _CACHE[cache_key] = found
    while len(_CACHE) > CACHE_SIZE:
        _CACHE.popitem(last=False)
    return found


async def video_details(video_id: str) -> Optional[dict]:
    """Title, channel, length and whether a video is public, before Gemini is asked to listen to it.

    Returns {} when no key is set (nothing is known, so nothing is refused), None when YouTube has no
    such video, and raises VideoServiceError when YouTube can't be asked.
    """
    key = api_key()
    if not key or not _VIDEO_ID.match(video_id or ""):
        return {}
    try:
        async with make_client() as client:
            response = await client.get(VIDEOS_URL, params={
                "part": "snippet,contentDetails,status", "id": video_id, "key": key,
            })
            response.raise_for_status()
            items = response.json().get("items") or []
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("YouTube video lookup failed: %s", type(exc).__name__)
        raise VideoServiceError("YouTube video lookup failed") from exc
    if not items:
        return None
    item = items[0]
    snippet = item.get("snippet") or {}
    return {
        "title": html.unescape(str(snippet.get("title") or "")),
        "channel": html.unescape(str(snippet.get("channelTitle") or "")),
        "seconds": parse_duration(str((item.get("contentDetails") or {}).get("duration") or "")),
        "public": (item.get("status") or {}).get("privacyStatus") == "public",
    }
