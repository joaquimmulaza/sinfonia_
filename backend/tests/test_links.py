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
    ("Bohemian Rhapsody - Remastered 2011", "", "spotify", "Bohemian Rhapsody"),
    ("Bohemian Rhapsody - Remastered 2011", "Queen", "spotify", "Queen Bohemian Rhapsody"),
    ("Hello", "Adele", "spotify", "Adele Hello"),
    # Upload-style titles: underscores for spaces and a producer credit.
    ("ZeneG Zboy999_Real Shit_(Prod_EdyFxckinGaia666)", "ZeneG", "youtube", "ZeneG Zboy999 Real Shit"),
    ("Real_Shit (prod. by Edy)", "ZeneG", "youtube", "ZeneG Real Shit"),
    ("Real Shit [Prod. Edy]", "ZeneG", "youtube", "ZeneG Real Shit"),
    ("Real Shit prod by Edy", "ZeneG", "youtube", "ZeneG Real Shit"),
    ("Juice WRLD - Real Shit (feat. benny blanco)", "Juice WRLD", "youtube", "Juice WRLD Real Shit"),
    ("Juice WRLD ft. benny blanco - Real Shit", "Juice WRLD", "youtube", "Juice WRLD Real Shit"),
    ("Product of Love", "Some Band", "youtube", "Some Band Product of Love"),
    ("Remix Me (Remix)", "Some Band", "youtube", "Some Band Remix Me (Remix)"),
])
def test_build_query(title, author, provider, expected):
    link = links.ParsedLink(provider, YT_ID if provider == "youtube" else SP_ID)
    assert links.build_query(link, title, author) == expected


@pytest.mark.parametrize("artist,expected", [
    ("JAZZWRLD, Thatohatsi & Thukuthela", "JAZZWRLD"),
    ("Drake feat. Future", "Drake"),
    ("Cardi B x Megan Thee Stallion", "Cardi B"),
    ("Simon & Garfunkel", "Simon & Garfunkel"),
    ("Queen", "Queen"),
])
def test_primary_artist(artist, expected):
    assert links.primary_artist(artist) == expected


def test_lrclib_search_queries_falls_back_to_primary_youtube_artist():
    link = links.ParsedLink("youtube", YT_ID)
    title = "JAZZWRLD, Thatohatsi & Thukuthela - Ningikhonzele"
    queries = links.lrclib_search_queries(link, title, "JAZZWRLD")
    assert queries[0] == "JAZZWRLD, Thatohatsi & Thukuthela Ningikhonzele"
    assert queries[1] == "JAZZWRLD Ningikhonzele"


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


SPOTIFY_PAGE = """<html><head><title>Bohemian Rhapsody - Remastered 2011 - song and lyrics by Queen | Spotify</title>
<meta property="og:title" content="Bohemian Rhapsody - Remastered 2011"/>
<meta property="og:description" content="Queen · A Night At The Opera (Deluxe Remastered Version) · Song · 1975"/>
</head></html>"""


@pytest.mark.parametrize("page,expected", [
    (SPOTIFY_PAGE, "Queen"),
    ('<meta property="og:description" content="Juice WRLD, benny blanco · Real Shit · Song · 2019">', "Juice WRLD"),
    ('<meta content="Beyonc&#233; · Lemonade · Song · 2016" property="og:description" />', "Beyoncé"),
    ("<title>Hello - song and lyrics by Adele | Spotify</title>", "Adele"),
    ("<html>nothing here</html>", ""),
])
def test_spotify_artist_from_page(page, expected):
    assert links.spotify_artist_from_page(page) == expected


def spotify_handler(page_status=200, page=SPOTIFY_PAGE, seen=None):
    def handler(request):
        if seen is not None:
            seen.append((request.url.host, request.url.path))
        if request.url.path == "/oembed":
            return httpx.Response(200, json={"title": "Bohemian Rhapsody - Remastered 2011"})
        return httpx.Response(page_status, text=page)
    return handler


@pytest.mark.asyncio
async def test_fetch_title_reads_spotify_artist_from_the_track_page(monkeypatch):
    seen = []
    monkeypatch.setattr(links, "make_client",
                        lambda: httpx.AsyncClient(transport=httpx.MockTransport(spotify_handler(seen=seen))))
    title, author = await links.fetch_title(links.ParsedLink("spotify", SP_ID))

    assert (title, author) == ("Bohemian Rhapsody - Remastered 2011", "Queen")
    assert ("open.spotify.com", f"/track/{SP_ID}") in seen
    assert all(host == "open.spotify.com" for host, _ in seen)


@pytest.mark.asyncio
async def test_spotify_title_still_works_when_the_track_page_fails(monkeypatch):
    monkeypatch.setattr(links, "make_client",
                        lambda: httpx.AsyncClient(transport=httpx.MockTransport(spotify_handler(page_status=500))))
    title, author = await links.fetch_title(links.ParsedLink("spotify", SP_ID))
    assert (title, author) == ("Bohemian Rhapsody - Remastered 2011", "")


@pytest.mark.asyncio
async def test_spotify_track_page_redirect_elsewhere_is_not_followed(monkeypatch):
    def handler(request):
        if request.url.path == "/oembed":
            return httpx.Response(200, json={"title": "Hello"})
        if request.url.host == "open.spotify.com":
            return httpx.Response(302, headers={"location": "https://evil.example/track"})
        raise AssertionError("followed a redirect off Spotify")

    monkeypatch.setattr(links, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    assert await links.fetch_title(links.ParsedLink("spotify", SP_ID)) == ("Hello", "")


@pytest.mark.parametrize("url,store", [
    ("https://music.apple.com/pt/album/hello/1544494115?i=1544494392", "pt"),
    ("https://music.apple.com/us/album/hello/1544494115?i=1544494392&uo=4", "us"),
    ("https://music.apple.com/ao/song/hello/1544494392", "ao"),
    ("https://music.apple.com/song/1544494392", "us"),
])
def test_parse_apple_music_links(url, store):
    assert links.parse_link(url) == links.ParsedLink("apple", "1544494392", store)


@pytest.mark.parametrize("url", [
    "https://music.apple.com/pt/album/25/1544494115",
    "https://music.apple.com/pt/playlist/top/pl.abc",
    "https://music.apple.com/pt/song/hello/../../lookup",
    "https://music.apple.com/",
])
def test_apple_music_links_that_are_not_a_track(url):
    with pytest.raises(links.InvalidLinkError):
        links.parse_link(url)


def mock_apple(monkeypatch, body, seen=None):
    def handler(request):
        if seen is not None:
            seen.append(request.url)
        return httpx.Response(200, json=body)
    monkeypatch.setattr(links, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))


@pytest.mark.asyncio
async def test_fetch_title_reads_apple_track_from_the_itunes_lookup(monkeypatch):
    seen = []
    mock_apple(monkeypatch, {"results": [{"trackName": "Hello", "artistName": "Adele"}]}, seen)
    link = links.ParsedLink("apple", "1544494392", "pt")
    assert await links.fetch_title(link) == ("Hello", "Adele")
    assert seen[0].host == "itunes.apple.com" and seen[0].params["country"] == "pt"
    assert links.lrclib_search_queries(link, "Hello", "Adele") == ["Adele Hello"]


@pytest.mark.asyncio
async def test_apple_track_missing_from_the_store(monkeypatch):
    mock_apple(monkeypatch, {"results": []})
    with pytest.raises(links.LinkLookupError):
        await links.fetch_title(links.ParsedLink("apple", "1544494392", "pt"))
