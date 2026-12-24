"""Listening to a YouTube video when the lyrics are not in LRCLIB (POST /api/analyze with video_id)."""
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.models import AnalysisResponse, LyricLine, Meaning
from app.services import gemini_service, links, lyrics_store, youtube

client = TestClient(app)

VID = "abcdefghijk"
MEANING = Meaning(sentiment="Proud", emoji="🔥", summary="s", context="c", metaphors=[])
LINES = [
    LyricLine(time=f"0:{10 + i:02d}", text=f"Linha {i + 1}")
    for i in range(14)
] + [LyricLine(time="3:00", text="Eu sou real")]
HEARD = AnalysisResponse(lyrics=LINES, translation=LINES, meaning=MEANING, source="gemini_video")
PUBLIC = {"title": "ZeneG - Real Shit (Prod. Edy)", "channel": "ZeneG", "seconds": 190, "public": True}


def post(video_id=VID, lang="Portuguese"):
    return client.post("/api/analyze", data={"video_id": video_id, "target_language": lang})


@pytest.fixture(autouse=True)
def no_store(request, monkeypatch):
    if "store" in request.node.name:
        return
    monkeypatch.setattr(lyrics_store, "get", AsyncMock(return_value=None))
    monkeypatch.setattr(lyrics_store, "put", AsyncMock())


def test_listens_to_the_video_and_keeps_the_lyrics():
    with patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(gemini_service, "analyze_youtube", return_value=HEARD) as listen, \
            patch.object(main, "analyze_youtube", listen):
        response = post()
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "gemini_video"
    assert (body["title"], body["artist"]) == ("Real Shit", "ZeneG")
    listen.assert_called_once_with(VID, "Portuguese", "Real Shit", "ZeneG", 190)
    lyrics_store.put.assert_awaited_once()
    args = lyrics_store.put.await_args.args
    assert args[0] == VID and args[3] == LINES


def test_lyrics_already_heard_are_only_translated():
    stored = lyrics_store.StoredLyrics(title="Real Shit", artist="ZeneG", synced=True, lines=LINES)
    explained = AnalysisResponse(lyrics=LINES, translation=LINES, meaning=MEANING, source="lrclib")
    with patch.object(lyrics_store, "get", AsyncMock(return_value=stored)), \
            patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(main, "analyze_youtube") as listen, \
            patch.object(main, "explain_lyrics", return_value=explained) as explain:
        response = post(lang="English")
    assert response.status_code == 200
    assert response.json()["source"] == "gemini_video"
    listen.assert_not_called()
    explain.assert_called_once_with(LINES, "Real Shit", "ZeneG", "English", True)


@pytest.mark.parametrize("details,detail", [
    ({**PUBLIC, "public": False}, "This video is private or unlisted."),
    ({**PUBLIC, "seconds": 11 * 60}, "This video is longer than 10 minutes."),
    (None, "Video not found."),
])
def test_refuses_before_calling_gemini(details, detail):
    with patch.object(youtube, "video_details", AsyncMock(return_value=details)), \
            patch.object(main, "analyze_youtube") as listen:
        response = post()
    assert response.status_code in (404, 422)
    assert response.json()["detail"] == detail
    listen.assert_not_called()


def test_no_singing_is_said_plainly():
    silent = AnalysisResponse(lyrics=[], translation=[], meaning=MEANING, source="gemini_video")
    with patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(main, "analyze_youtube", return_value=silent):
        response = post()
    assert response.status_code == 422
    assert response.json()["detail"] == "No one sings in this video."
    lyrics_store.put.assert_not_awaited()


def test_video_gemini_cannot_open():
    with patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)), \
            patch.object(main, "analyze_youtube", side_effect=gemini_service.VideoUnavailableError()):
        response = post()
    assert response.status_code == 422
    assert response.json()["detail"] == "Could not listen to this video."


def test_still_listens_when_youtube_details_are_unavailable():
    with patch.object(youtube, "video_details", AsyncMock(side_effect=youtube.VideoServiceError())), \
            patch.object(main, "analyze_youtube", return_value=HEARD):
        response = post()
    assert response.status_code == 200


@pytest.mark.parametrize("bad", ["short", "../../etc", "abcdefghijk&x=1"])
def test_rejects_ids_that_are_not_video_ids(bad):
    with patch.object(main, "analyze_youtube") as listen:
        response = post(video_id=bad)
    assert response.status_code == 422
    listen.assert_not_called()


def test_needs_a_file_or_a_video():
    response = client.post("/api/analyze", data={"target_language": "Portuguese"})
    assert response.status_code == 422


@pytest.mark.parametrize("title,channel,expected", [
    ("ZeneG Zboy999_Real Shit_(Prod_EdyFxckinGaia666)", "ZeneG", ("ZeneG Zboy999 Real Shit", "ZeneG")),
    ("Adele - Hello (Official Music Video)", "AdeleVEVO", ("Hello", "Adele")),
    ("Hello", "Adele - Topic", ("Hello", "Adele")),
])
def test_split_title(title, channel, expected):
    assert links.split_title(title, channel) == expected


def test_youtube_part_points_at_the_video_with_few_frames():
    part = gemini_service.youtube_part(VID)
    assert part.file_data.file_uri == f"https://www.youtube.com/watch?v={VID}"
    assert part.video_metadata.fps < 1


# --- youtube.video_details ---

@pytest.mark.asyncio
async def test_video_details(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")

    def handler(request):
        assert request.url.host == "www.googleapis.com"
        assert request.url.params["id"] == VID
        return httpx.Response(200, json={"items": [{
            "id": VID,
            "snippet": {"title": "A &amp; B", "channelTitle": "Chan"},
            "contentDetails": {"duration": "PT3M10S"},
            "status": {"privacyStatus": "unlisted"},
        }]})

    monkeypatch.setattr(youtube, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    assert await youtube.video_details(VID) == {"title": "A & B", "channel": "Chan", "seconds": 190, "public": False}


@pytest.mark.asyncio
async def test_video_details_missing_and_without_key(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    monkeypatch.setattr(youtube, "make_client",
                        lambda: httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"items": []}))))
    assert await youtube.video_details(VID) is None
    monkeypatch.delenv("YOUTUBE_API_KEY")
    assert await youtube.video_details(VID) == {}


# --- lyrics_store (Supabase REST) ---

@pytest.mark.asyncio
async def test_store_is_off_without_settings(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)
    lyrics_store._MEMORY.clear()
    assert await lyrics_store.get(VID) is None
    await lyrics_store.put(VID, "t", "a", LINES, True)  # kept in memory only
    assert (await lyrics_store.get(VID)).lines == LINES


@pytest.mark.asyncio
async def test_store_reads_and_writes_supabase(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "secret")
    lyrics_store._MEMORY.clear()
    seen = []

    def handler(request):
        seen.append(request)
        assert request.url.host == "proj.supabase.co"
        assert request.headers["apikey"] == "secret"
        if request.method == "GET":
            return httpx.Response(200, json=[])
        return httpx.Response(201)

    monkeypatch.setattr(lyrics_store, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    assert await lyrics_store.get(VID) is None
    await lyrics_store.put(VID, "Real Shit", "ZeneG", LINES, True)
    post_req = seen[-1]
    assert post_req.method == "POST" and post_req.url.path == "/rest/v1/heard_lyrics"
    assert "merge-duplicates" in post_req.headers["prefer"]
    lyrics_store._MEMORY.clear()

    def found(request):
        return httpx.Response(200, json=[{"video_id": VID, "title": "Real Shit", "artist": "ZeneG", "synced": True,
                                          "lines": [line.model_dump() for line in LINES]}])
    monkeypatch.setattr(lyrics_store, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(found)))
    stored = await lyrics_store.get(VID)
    assert stored.title == "Real Shit" and stored.lines == LINES


@pytest.mark.asyncio
async def test_store_failure_never_breaks_the_request(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "secret")
    lyrics_store._MEMORY.clear()
    monkeypatch.setattr(lyrics_store, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500))))
    assert await lyrics_store.get(VID) is None
    await lyrics_store.put(VID, "t", "a", LINES, True)


def test_spotify_link_gives_title_and_artist_to_find_it_on_youtube():
    from app.services import lrclib
    with patch.object(links, "fetch_title", AsyncMock(return_value=("Hello - Remastered 2011", "Adele"))), \
            patch.object(lrclib, "search", AsyncMock(return_value=[])):
        body = client.post("/api/resolve-link", json={"url": "https://open.spotify.com/track/4sPmO7WMQUAf45kwMOtONw"}).json()
    assert (body["link_title"], body["link_artist"], body["video_id"]) == ("Hello", "Adele", None)


# --- Gemini's YouTube attempts (Dec 16: v1 answered 503 to every video request) ---

from google.genai import errors as genai_errors


class FakeModels:
    def __init__(self, outcomes, calls, name):
        self.outcomes, self.calls, self.name = outcomes, calls, name

    def generate_content(self, model, contents, config):
        self.calls.append((self.name, contents[0].video_metadata is not None, config.media_resolution, model))
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


class FakeClient:
    def __init__(self, outcomes, calls, name):
        self.models = FakeModels(outcomes, calls, name)


class Parsed:
    def __init__(self, value):
        self.parsed = value
        self.candidates = []
        self.usage_metadata = None


def stub_explain(monkeypatch, *, same_language=False, translation=None):
    def explain(lines, title, artist, language, synced):
        trans = translation if translation is not None else [LyricLine(time=l.time, text=l.text) for l in lines]
        if same_language:
            trans = gemini_service.blank_translation(lines)
        return AnalysisResponse(
            lyrics=lines,
            translation=trans,
            meaning=MEANING,
            source="lrclib",
            synced=synced,
            same_language=same_language,
        )

    monkeypatch.setattr(gemini_service, "explain_lyrics", explain)


def heard_parsed():
    from app.models import TranscribedLine, VideoTranscription

    return Parsed(
        VideoTranscription(
            lyrics=[TranscribedLine(time=l.time, text=l.text) for l in LINES],
            song_language="Portuguese",
        )
    )


def server_error():
    return genai_errors.ServerError(503, {"error": {"code": 503, "message": "unavailable", "status": "UNAVAILABLE"}})


def client_error(code=400):
    return genai_errors.ClientError(code, {"error": {"code": code, "message": "bad", "status": "INVALID_ARGUMENT"}})


def fake_clients(monkeypatch, outcomes):
    calls = []
    beta = FakeClient(outcomes, calls, "v1beta")
    default = FakeClient(outcomes, calls, "v1")
    monkeypatch.setattr(gemini_service, "get_video_client", lambda: beta)
    monkeypatch.setattr(gemini_service, "get_client", lambda: default)
    monkeypatch.setattr(
        gemini_service,
        "_video_attempts",
        lambda: [(lambda: beta, "m1"), (lambda: beta, "m2"), (lambda: default, "m3")],
    )
    return calls


def test_youtube_tries_v1beta_first_and_falls_back_after_503(monkeypatch):
    stub_explain(monkeypatch)
    calls = fake_clients(monkeypatch, [server_error(), heard_parsed()])
    result = gemini_service.analyze_youtube(VID, "Portuguese")
    assert result.source == "gemini_video" and result.lyrics == LINES
    assert [c[0] for c in calls] == ["v1beta", "v1beta"]
    assert calls[0][1] is True and calls[0][3] == "m1"
    assert calls[1][3] == "m2"  # no second attempt on the same model after 503


def test_youtube_gemini_busy_on_every_attempt_says_try_later(monkeypatch):
    fake_clients(monkeypatch, [server_error(), server_error(), server_error()])
    with pytest.raises(gemini_service.GeminiAPIFailure) as info:
        gemini_service.analyze_youtube(VID, "Portuguese")
    assert info.value.status_code == 503


def test_youtube_refused_on_every_attempt_is_a_video_it_cannot_open(monkeypatch):
    # Each model may retry once without lean settings after a 400.
    fake_clients(
        monkeypatch,
        [
            client_error(),
            client_error(),
            client_error(),
            client_error(),
            client_error(),
            client_error(404),
        ],
    )
    with pytest.raises(gemini_service.VideoUnavailableError):
        gemini_service.analyze_youtube(VID, "Portuguese")


def test_youtube_quota_on_one_model_tries_the_next(monkeypatch):
    stub_explain(monkeypatch)
    calls = fake_clients(monkeypatch, [client_error(429), heard_parsed()])
    result = gemini_service.analyze_youtube(VID, "Portuguese")
    assert result.lyrics == LINES and [c[3] for c in calls] == ["m1", "m2"]


def test_youtube_quota_on_every_model_says_so(monkeypatch):
    fake_clients(monkeypatch, [client_error(429), client_error(429), client_error(429)])
    with pytest.raises(gemini_service.GeminiAPIFailure) as info:
        gemini_service.analyze_youtube(VID, "Portuguese")
    assert info.value.status_code == 503 and "quota" in info.value.detail


def test_video_client_uses_v1beta(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    gemini_service.get_video_client.cache_clear()
    client = gemini_service.get_video_client()
    assert client._api_client._http_options.api_version == "v1beta"
    gemini_service.get_video_client.cache_clear()


def test_invisible_marks_in_titles_are_dropped():
    title = "ZeneG Zboy999_Real Shit_(‎⁨Prod_EdyFxckinGaia666⁩)"
    assert links.clean_title(title) == "ZeneG Zboy999 Real Shit"


def test_busy_main_model_hands_over_to_the_fallback(monkeypatch):
    stub_explain(monkeypatch)
    calls = fake_clients(monkeypatch, [server_error(), heard_parsed()])
    result = gemini_service.analyze_youtube(VID, "Portuguese")
    assert result.lyrics == LINES
    assert [c[3] for c in calls] == ["m1", "m2"]


def test_video_attempts_order(monkeypatch):
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    monkeypatch.delenv("GEMINI_VIDEO_MODELS", raising=False)
    attempts = gemini_service._video_attempts()
    assert [model for _, model in attempts] == [
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash-lite",
    ]
    assert all(factory is gemini_service.get_video_client for factory, _ in attempts)
    monkeypatch.setenv("GEMINI_VIDEO_MODELS", "gemini-x, gemini-3.8-flash")
    assert gemini_service.video_models() == ["gemini-3.8-flash", "gemini-x"]


# --- Songs already in the chosen language ---

def test_song_already_in_the_language_comes_without_translation(monkeypatch):
    stub_explain(monkeypatch, same_language=True)
    fake_clients(monkeypatch, [heard_parsed()])
    result = gemini_service.analyze_youtube(VID, "Portuguese")
    assert result.same_language is True
    assert all(line.text == "" for line in result.translation)
    assert [line.time for line in result.translation] == [line.time for line in result.lyrics]


def test_song_in_another_language_keeps_its_translation(monkeypatch):
    other = [LyricLine(time="0:05", text="I am real"), LyricLine(time="0:09", text="Always was")]
    stub_explain(monkeypatch, translation=other)
    fake_clients(monkeypatch, [heard_parsed()])
    result = gemini_service.analyze_youtube(VID, "English")
    assert result.same_language is False
    assert result.translation == other


def test_named_language_alone_marks_the_song_as_same_language(monkeypatch):
    stub_explain(monkeypatch, same_language=True)
    fake_clients(monkeypatch, [heard_parsed()])
    assert gemini_service.analyze_youtube(VID, "Portuguese").same_language is True


def test_video_prompt_names_the_song_and_asks_for_the_meaning_in_the_language():
    prompt = gemini_service.build_video_prompt("Portuguese", "Real Shit", "ZeneG Zboy999")
    assert "Title: Real Shit" in prompt and "Channel: ZeneG Zboy999" in prompt
    assert "do not invent another name" in prompt
    assert "Write the mood, summary, context and metaphors in Portuguese" in prompt
    assert "copied unchanged" in prompt
    assert "Title:" not in gemini_service.build_video_prompt("Portuguese")


def test_youtube_deadline_says_it_took_too_long(monkeypatch):
    from google.genai import errors as genai_errors
    slow = genai_errors.ServerError(504, {"error": {"code": 504, "message": "Deadline expired", "status": "DEADLINE_EXCEEDED"}})
    monkeypatch.setattr(gemini_service, "VIDEO_ATTEMPT_BUDGET_SECONDS", -1)  # the deadline used up the time
    fake_clients(monkeypatch, [slow])
    with pytest.raises(gemini_service.GeminiAPIFailure) as info:
        gemini_service.analyze_youtube(VID, "Portuguese")
    assert info.value.status_code == 504 and "too long" in info.value.detail


# --- The whole listen fits inside Vercel's 120 s (Dec 16: a third attempt ran on until Vercel cut it) ---

class TimedModels:
    def __init__(self, outcomes, timeouts, clock=None, spend=0):
        self.outcomes, self.timeouts, self.clock, self.spend = outcomes, timeouts, clock, spend

    def generate_content(self, model, contents, config):
        self.timeouts.append(config.http_options.timeout if config.http_options else None)
        if self.clock is not None:
            self.clock[0] += self.spend
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def timed_clients(monkeypatch, outcomes, spend=0):
    timeouts, clock = [], [1000.0]
    client = type("C", (), {})()
    client.models = TimedModels(outcomes, timeouts, clock, spend)
    monkeypatch.setattr(gemini_service.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(
        gemini_service, "_video_attempts", lambda: [(lambda: client, "m1"), (lambda: client, "m2")]
    )
    return timeouts


def test_each_attempt_only_gets_the_time_left(monkeypatch):
    stub_explain(monkeypatch)
    monkeypatch.setenv("GEMINI_TIMEOUT_SECONDS", "120")
    timeouts = timed_clients(monkeypatch, [server_error(), heard_parsed()], spend=53)
    gemini_service.analyze_youtube(VID, "Portuguese")
    assert timeouts[0] == 50_000
    assert timeouts[1] == 47_000  # second attempt uses time left after the first spent 53 s


def test_no_attempt_starts_after_70_seconds(monkeypatch):
    monkeypatch.setenv("GEMINI_TIMEOUT_SECONDS", "120")
    timeouts = timed_clients(monkeypatch, [server_error(), server_error()], spend=45)
    with pytest.raises(gemini_service.GeminiAPIFailure) as info:
        gemini_service.analyze_youtube(VID, "Portuguese")
    assert len(timeouts) == 2 and info.value.status_code == 503  # 90 s spent: stop before a late attempt


def test_503_on_main_model_uses_tight_timeout_for_fallback(monkeypatch):
    stub_explain(monkeypatch)
    timeouts = timed_clients(monkeypatch, [server_error(), heard_parsed()])
    gemini_service.analyze_youtube(VID, "Portuguese")
    assert timeouts[0] == gemini_service.VIDEO_ATTEMPT_TIMEOUT_SECONDS * 1000


def test_attempt_that_runs_out_of_time_says_it_took_too_long(monkeypatch):
    import httpx
    timed_clients(monkeypatch, [httpx.ReadTimeout("timed out")])
    with pytest.raises(gemini_service.GeminiAPIFailure) as info:
        gemini_service.analyze_youtube(VID, "Portuguese")
    assert info.value.status_code == 504 and "too long" in info.value.detail
