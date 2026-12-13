import httpx
import pytest

from app.services import links

YT_ID = "fJ9rUzIMcZQ"
SP_ID = "7tFiyTwD0nx5a1eklYtX2J"


@pytest.mark.parametrize("url", [
    f"https://www.youtube.com/watch?v={YT_ID}",
    f"https://youtube.com/watch?v={YT_ID}&t=42s&list=abc",
    f"https://m.youtube.com/watch?v={YT_ID}",
    f"https://music.youtube.com/watch?v={YT_ID}",
    f"https://youtu.be/{YT_ID}?si=xyz",
    f"https://www.youtube.com/shorts/{YT_ID}",
    f"youtube.com/watch?v={YT_ID}",
])
def test_parse_youtube_links(url):
    link = links.parse_link(url)
    assert link.provider == "youtube" and link.item_id == YT_ID
    assert link.canonical_url == f"https://www.youtube.com/watch?v={YT_ID}"


@pytest.mark.parametrize("url", [
    f"https://open.spotify.com/track/{SP_ID}",
    f"https://open.spotify.com/track/{SP_ID}?si=abc",
    f"https://open.spotify.com/intl-pt/track/{SP_ID}",
])
def test_parse_spotify_links(url):
    link = links.parse_link(url)
    assert link.provider == "spotify" and link.item_id == SP_ID
    assert link.canonical_url == f"https://open.spotify.com/track/{SP_ID}"


@pytest.mark.parametrize("url", [
    "",
    "bohemian rhapsody",
    "https://evil.example.com/watch?v=fJ9rUzIMcZQ",
    "https://youtube.com.evil.example/watch?v=fJ9rUzIMcZQ",
    "https://www.youtube.com/watch?v=short",
    f"https://open.spotify.com/album/{SP_ID}",
    "https://open.spotify.com/track/../../oembed",
    "http://169.254.169.254/latest/meta-data",
])
def test_rejects_other_links(url):
    with pytest.raises(links.InvalidLinkError):
        links.parse_link(url)


@pytest.mark.parametrize("title,author,provider,expected", [
    ("Queen – Bohemian Rhapsody (Official Video Remastered)", "Queen Official", "youtube", "Queen Bohemian Rhapsody"),
    ("Queen - Bohemian Rhapsody (Official Video)", "Queen Official", "youtube", "Queen Bohemian Rhapsody"),
    ("Bohemian Rhapsody [HD]", "Queen - Topic", "youtube", "Queen Bohemian Rhapsody"),
    ("Hello | Lyrics", "AdeleVEVO", "youtube", "Adele Hello"),
    ("Bohemian Rhapsody", "Queen Official", "youtube", "Queen Bohemian Rhapsody"),
    ("Bohemian Rhapsody - Remastered 2011", "", "spotify", "Bohemian Rhapsody Remastered 2011"),
])
def test_build_query(title, author, provider, expected):
    link = links.ParsedLink(provider, YT_ID if provider == "youtube" else SP_ID)
    assert links.build_query(link, title, author) == expected


@pytest.mark.asyncio
async def test_fetch_title_calls_fixed_oembed_host(monkeypatch):
    seen = {}

    def handler(request):
        seen["host"] = request.url.host
        seen["url"] = request.url.params["url"]
        return httpx.Response(200, json={"title": "Bohemian Rhapsody", "author_name": "Queen Official"})

    monkeypatch.setattr(links, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    title, author = await links.fetch_title(links.ParsedLink("youtube", YT_ID))

    assert seen == {"host": "www.youtube.com", "url": f"https://www.youtube.com/watch?v={YT_ID}"}
    assert (title, author) == ("Bohemian Rhapsody", "Queen Official")


@pytest.mark.asyncio
async def test_fetch_title_error(monkeypatch):
    monkeypatch.setattr(links, "make_client",
                        lambda: httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(404))))
    with pytest.raises(links.LinkLookupError):
        await links.fetch_title(links.ParsedLink("spotify", SP_ID))
