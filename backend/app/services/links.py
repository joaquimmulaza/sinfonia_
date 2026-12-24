"""Turn a Spotify, YouTube or Apple Music link into a search query, using the services' public endpoints
(oEmbed for Spotify and YouTube, the iTunes lookup for Apple Music; none needs a key or a paid account).

Only the track or video id (and Apple's two-letter store) is taken from the user's link; the request URL is always
rebuilt from a fixed host, so a crafted link can't make the server call anywhere else.
"""
import html
import logging
import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import parse_qs, urlparse

import httpx

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 8.0

YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}
SPOTIFY_HOSTS = {"open.spotify.com"}
APPLE_HOSTS = {"music.apple.com"}
APPLE_LOOKUP_URL = "https://itunes.apple.com/lookup"

_YOUTUBE_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_SPOTIFY_ID = re.compile(r"^[A-Za-z0-9]{22}$")
_APPLE_ID = re.compile(r"^[0-9]{5,15}$")
_APPLE_STORE = re.compile(r"^[a-z]{2}$")

# Bracketed parts of a video title that describe the upload, not the song.
_NOISE = re.compile(
    r"[\(\[][^\)\]]*\b(official|video|audio|lyrics?|letra|visuali[sz]er|hd|hq|4k|remaster(ed)?|clipe|videoclip)\b[^\)\]]*[\)\]]",
    re.IGNORECASE,
)
# Bracketed credits that are not part of the song's name: producer and featured artists.
_CREDIT = re.compile(
    r"[\(\[]\s*(prod\b|produced\b|beat\s+by\b|feat\b|ft\b|featuring\b)[^\)\]]*[\)\]]",
    re.IGNORECASE,
)
# The same credits without brackets: a producer credit runs to the end, a featured artist up to the next dash.
_TRAILING_PROD = re.compile(r"\s+\b(prod(uced)?|beat\s+by)\b.*$", re.IGNORECASE)
_INLINE_FEAT = re.compile(r"\s+\b(feat|ft|featuring)\b\.?\s+[^\-–—\(\[|]*", re.IGNORECASE)
# Spotify's version suffix, e.g. "Bohemian Rhapsody - Remastered 2011".
_VERSION_SUFFIX = re.compile(r"\s+-\s+(\d{4}\s+)?remaster(ed)?(\s+\d{4})?(\s+version)?\s*$", re.IGNORECASE)

# The track page's description reads "Artist · Album · Song · Year"; its <title> ends "by Artist | Spotify".
_OG_DESCRIPTION = re.compile(
    r"<meta\s+(?=[^>]*property=[\"']og:description[\"'])[^>]*content=[\"']([^\"']*)[\"']",
    re.IGNORECASE,
)
_PAGE_TITLE_ARTIST = re.compile(r"<title>[^<]*\bby\s+([^<|]+?)\s*\|\s*Spotify\s*</title>", re.IGNORECASE)
MAX_PAGE_BYTES = 512 * 1024


class InvalidLinkError(ValueError):
    """The text is not a Spotify or Apple Music track link or a YouTube video link."""


class LinkLookupError(Exception):
    """The link looked valid but its title could not be read."""


@dataclass(frozen=True)
class ParsedLink:
    provider: str  # "youtube", "spotify" or "apple"
    item_id: str
    store: str = "us"  # Apple Music only: the catalogue differs by country

    @property
    def canonical_url(self) -> str:
        if self.provider == "youtube":
            return f"https://www.youtube.com/watch?v={self.item_id}"
        if self.provider == "apple":
            return f"https://music.apple.com/{self.store}/song/{self.item_id}"
        return f"https://open.spotify.com/track/{self.item_id}"

    @property
    def oembed_url(self) -> str:
        if self.provider == "youtube":
            return "https://www.youtube.com/oembed"
        return "https://open.spotify.com/oembed"


def parse_link(url: str) -> ParsedLink:
    text = (url or "").strip()
    if not re.match(r"^https?://", text, re.IGNORECASE):
        text = "https://" + text
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower()
    parts = [p for p in parsed.path.split("/") if p]

    if host == "youtu.be" and parts:
        candidate = parts[0]
    elif host in YOUTUBE_HOSTS:
        if parts[:1] == ["watch"]:
            candidate = (parse_qs(parsed.query).get("v") or [""])[0]
        elif len(parts) >= 2 and parts[0] in ("shorts", "embed", "live"):
            candidate = parts[1]
        else:
            candidate = ""
        if _YOUTUBE_ID.match(candidate):
            return ParsedLink("youtube", candidate)
        raise InvalidLinkError("Not a YouTube video link")
    elif host in SPOTIFY_HOSTS:
        # /track/<id> or /intl-pt/track/<id>
        if parts and parts[0].startswith("intl-"):
            parts = parts[1:]
        if len(parts) >= 2 and parts[0] == "track" and _SPOTIFY_ID.match(parts[1]):
            return ParsedLink("spotify", parts[1])
        raise InvalidLinkError("Only Spotify track links are supported")
    elif host in APPLE_HOSTS:
        # /pt/album/<name>/<album id>?i=<track id> or /pt/song/<name>/<track id>
        store = parts.pop(0).lower() if parts and _APPLE_STORE.match(parts[0].lower()) else "us"
        if parts[:1] == ["song"] and len(parts) >= 2:
            candidate = parts[-1]
        else:
            candidate = (parse_qs(parsed.query).get("i") or [""])[0]
        if _APPLE_ID.match(candidate):
            return ParsedLink("apple", candidate, store)
        raise InvalidLinkError("Only Apple Music track links are supported")
    else:
        raise InvalidLinkError("Not a Spotify, YouTube or Apple Music link")

    if _YOUTUBE_ID.match(candidate):
        return ParsedLink("youtube", candidate)
    raise InvalidLinkError("Not a YouTube video link")


def clean_title(title: str) -> str:
    # Invisible direction marks (U+200E, U+2068...) come with some titles and break the patterns below.
    title = "".join(ch for ch in (title or "") if unicodedata.category(ch) != "Cf")
    # Uploads often use underscores for spaces ("Real_Shit_(Prod_X)").
    title = title.replace("_", " ")
    title = _NOISE.sub("", title)
    title = _CREDIT.sub("", title)
    title = _INLINE_FEAT.sub(" ", title)
    title = _TRAILING_PROD.sub("", title)
    title = _VERSION_SUFFIX.sub("", title)
    title = title.split("|")[0]
    title = re.sub(r"\s+[–—]\s+", " - ", title)
    return re.sub(r"\s{2,}", " ", title).strip(" -–—")


def clean_author(author: str) -> str:
    author = re.sub(r"\s*-\s*Topic$", "", author or "", flags=re.IGNORECASE)
    author = re.sub(r"VEVO$", "", author, flags=re.IGNORECASE)
    author = re.sub(r"\s+Official$", "", author, flags=re.IGNORECASE)
    return author.strip()


_FEAT_SPLIT = re.compile(r"\s+\b(feat(?:uring)?|ft)\b\.?\s+", re.IGNORECASE)
_COLLAB_X = re.compile(r"\s+x\s+", re.IGNORECASE)


def primary_artist(artist: str) -> str:
    """First billed artist when a credit lists several (for LRCLIB search retries)."""
    text = (artist or "").strip()
    if not text:
        return ""
    if "," in text:
        return text.split(",", 1)[0].strip()
    without_feat = _FEAT_SPLIT.split(text, maxsplit=1)[0].strip()
    if without_feat != text:
        return without_feat
    if _COLLAB_X.search(text):
        return _COLLAB_X.split(text, maxsplit=1)[0].strip()
    # "Simon & Garfunkel" — one ampersand, no comma: treat as a single act, not a feature list.
    if "&" in text and "," not in text:
        parts = [p.strip() for p in text.split("&")]
        if len(parts) == 2 and all(parts):
            return text
        return parts[0] if parts else text
    if "&" in text:
        return text.split("&", 1)[0].strip()
    return text


def lrclib_search_queries(link: ParsedLink, title: str, author: str) -> list[str]:
    """Search strings for LRCLIB, longest credit first then primary-artist fallback."""
    primary_query = build_query(link, title, author)
    queries = [primary_query]
    if link.provider == "youtube":
        song_title, artist = split_title(title, author)
    else:
        song_title = clean_title(title)
        artist = (author or "").strip()
    if artist and song_title:
        short = f"{primary_artist(artist)} {song_title}".strip()
        if short.lower() != primary_query.strip().lower():
            queries.append(short)
    seen: set[str] = set()
    ordered: list[str] = []
    for query in queries:
        key = query.casefold()
        if key not in seen:
            seen.add(key)
            ordered.append(query)
    return ordered


def build_query(link: ParsedLink, title: str, author: str) -> str:
    title = clean_title(title)
    # A YouTube title with a dash already names the artist; a Spotify or Apple title never does.
    if link.provider != "youtube" or " - " not in title:
        author = clean_author(author) if link.provider == "youtube" else (author or "").strip()
        if author and author.lower() not in title.lower():
            return f"{author} {title.replace(' - ', ' ')}".strip()
    return title.replace(" - ", " ")


def spotify_artist_from_page(page: str) -> str:
    """The track's (first) artist from a Spotify track page, or "" when the page doesn't say."""
    match = _OG_DESCRIPTION.search(page or "")
    if match:
        first = html.unescape(match.group(1)).split("·")[0].strip()
        if first:
            return first.split(", ")[0].strip()
    match = _PAGE_TITLE_ARTIST.search(page or "")
    if match:
        return html.unescape(match.group(1)).split(", ")[0].strip()
    return ""


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=False)


async def fetch_title(link: ParsedLink) -> tuple[str, str]:
    """Return (title, author) from the provider's public endpoint."""
    if link.provider == "apple":
        return await fetch_apple_track(link)
    params = {"url": link.canonical_url}
    if link.provider == "youtube":
        params["format"] = "json"
    try:
        async with make_client() as client:
            response = await client.get(link.oembed_url, params=params)
            response.raise_for_status()
            data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("oEmbed lookup failed for %s: %s", link.provider, exc)
        raise LinkLookupError("Could not read the link") from exc
    title = str(data.get("title") or "").strip()
    if not title:
        raise LinkLookupError("The link has no title")
    if link.provider == "spotify":
        # Spotify's oEmbed has no artist, and a title alone ("Hello") finds other people's songs.
        return title, await fetch_spotify_artist(link)
    return title, str(data.get("author_name") or "").strip()


async def fetch_apple_track(link: ParsedLink) -> tuple[str, str]:
    """Title and artist from the public iTunes lookup, which needs no key."""
    params = {"id": link.item_id, "country": link.store, "entity": "song"}
    try:
        async with make_client() as client:
            response = await client.get(APPLE_LOOKUP_URL, params=params)
            response.raise_for_status()
            results = response.json().get("results") or []
    except (httpx.HTTPError, ValueError, AttributeError) as exc:
        logger.warning("iTunes lookup failed: %s", exc)
        raise LinkLookupError("Could not read the link") from exc
    track = next((item for item in results if isinstance(item, dict) and item.get("trackName")), None)
    if not track:
        raise LinkLookupError("The link has no title")
    return str(track["trackName"]).strip(), str(track.get("artistName") or "").strip()


async def fetch_spotify_artist(link: ParsedLink) -> str:
    """Read the artist from the public track page. Best effort: "" when it can't be read.

    The URL is rebuilt from the track id on a fixed host, and redirects are not followed.
    """
    try:
        async with make_client() as client:
            response = await client.get(link.canonical_url, headers={"Accept-Language": "en"})
            if response.status_code != 200:
                return ""
            page = response.content[:MAX_PAGE_BYTES].decode("utf-8", errors="replace")
    except httpx.HTTPError as exc:
        logger.warning("Spotify track page lookup failed: %s", exc)
        return ""
    return spotify_artist_from_page(page)


def split_title(title: str, channel: str) -> tuple[str, str]:
    """(song title, artist) from a YouTube video's title and channel, for a song Gemini listened to."""
    cleaned = clean_title(title)
    if " - " in cleaned:
        artist, song = cleaned.split(" - ", 1)
        return song.strip(), artist.strip()
    return cleaned, clean_author(channel)
