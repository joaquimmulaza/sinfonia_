"""Turn a Spotify or YouTube link into a search query, using the services' public oEmbed endpoints.

Only the track or video id is taken from the user's link; the oEmbed request URL is always
rebuilt from a fixed host, so a crafted link can't make the server call anywhere else.
"""
import logging
import re
from dataclasses import dataclass
from urllib.parse import parse_qs, urlparse

import httpx

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 8.0

YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}
SPOTIFY_HOSTS = {"open.spotify.com"}

_YOUTUBE_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_SPOTIFY_ID = re.compile(r"^[A-Za-z0-9]{22}$")

# Bracketed parts of a video title that describe the upload, not the song.
_NOISE = re.compile(
    r"[\(\[][^\)\]]*\b(official|video|audio|lyrics?|letra|visuali[sz]er|hd|hq|4k|remaster(ed)?|clipe|videoclip)\b[^\)\]]*[\)\]]",
    re.IGNORECASE,
)


class InvalidLinkError(ValueError):
    """The text is not a Spotify track link or a YouTube video link."""


class LinkLookupError(Exception):
    """The link looked valid but its title could not be read."""


@dataclass(frozen=True)
class ParsedLink:
    provider: str  # "youtube" or "spotify"
    item_id: str

    @property
    def canonical_url(self) -> str:
        if self.provider == "youtube":
            return f"https://www.youtube.com/watch?v={self.item_id}"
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
    else:
        raise InvalidLinkError("Not a Spotify or YouTube link")

    if _YOUTUBE_ID.match(candidate):
        return ParsedLink("youtube", candidate)
    raise InvalidLinkError("Not a YouTube video link")


def clean_title(title: str) -> str:
    title = _NOISE.sub("", title or "")
    title = title.split("|")[0]
    title = re.sub(r"\s+[–—]\s+", " - ", title)
    return re.sub(r"\s{2,}", " ", title).strip(" -–—")


def clean_author(author: str) -> str:
    author = re.sub(r"\s*-\s*Topic$", "", author or "", flags=re.IGNORECASE)
    author = re.sub(r"VEVO$", "", author, flags=re.IGNORECASE)
    author = re.sub(r"\s+Official$", "", author, flags=re.IGNORECASE)
    return author.strip()


def build_query(link: ParsedLink, title: str, author: str) -> str:
    title = clean_title(title)
    if link.provider == "youtube" and " - " not in title:
        author = clean_author(author)
        if author and author.lower() not in title.lower():
            return f"{author} {title}".strip()
    return title.replace(" - ", " ")


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=False)


async def fetch_title(link: ParsedLink) -> tuple[str, str]:
    """Return (title, author) from the provider's oEmbed endpoint."""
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
    return title, str(data.get("author_name") or "").strip()
