"""Two-step YouTube transcription, completeness checks, and partial cache guard."""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.models import AnalysisResponse, LyricLine, Meaning, TranscribedLine, VideoTranscription
from app.services import gemini_service, lyrics_store, youtube

client = TestClient(app)
VID = "abcdefghijk"
MEANING = Meaning(sentiment="Proud", emoji="🔥", summary="s", context="c", metaphors=[])
PUBLIC = {"title": "Song", "channel": "Artist", "seconds": 333, "public": True}


def _lines(n: int, last_minute: int = 4, last_second: int = 55) -> list[LyricLine]:
    out = [LyricLine(time=f"0:{i:02d}", text=f"line {i}") for i in range(1, n)]
    out.append(LyricLine(time=f"{last_minute}:{last_second:02d}", text="last"))
    return out


@pytest.mark.parametrize(
    "lines,duration,expected",
    [
        (_lines(11, 2, 31), 333, True),
        ([LyricLine(time="0:16", text="a"), LyricLine(time="0:21", text="b")], 333, True),
        (_lines(40, 4, 55), 333, False),
        ([LyricLine(time="0:05", text="short")], 90, False),
        ([], 333, False),
    ],
)
def test_is_transcription_partial(lines, duration, expected):
    assert gemini_service.is_transcription_partial(lines, duration) is expected


def test_parse_timestamp_seconds():
    assert gemini_service.parse_timestamp_seconds("2:31") == 151
    assert gemini_service.parse_timestamp_seconds("0:21") == 21
    assert gemini_service.parse_timestamp_seconds("10:05") == 605


def test_video_attempts_use_lean_on_every_model(monkeypatch):
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    monkeypatch.delenv("GEMINI_VIDEO_MODELS", raising=False)
    attempts = gemini_service._video_attempts()
    assert len(attempts) == 3
    assert [model for _, model in attempts] == [
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash-lite",
    ]


def test_transcription_prompt_includes_duration():
    prompt = gemini_service.build_video_transcription_prompt("T", "A", 333)
    assert "5:33" in prompt
    assert "through" in prompt.lower()
    assert "Do NOT provide per-word" in prompt


def test_analyze_youtube_two_step_calls_explain(monkeypatch):
    from google.genai import types as genai_types

    transcribed = VideoTranscription(
        lyrics=[
            TranscribedLine(time="0:05", text="Eu sou real"),
            TranscribedLine(time="0:09", text="Sempre fui"),
        ],
        song_language="Portuguese",
    )
    explained = AnalysisResponse(
        lyrics=[
            LyricLine(time="0:05", text="Eu sou real"),
            LyricLine(time="0:09", text="Sempre fui"),
        ],
        translation=[],
        meaning=MEANING,
        source="lrclib",
        synced=True,
    )
    calls = []

    def fake_generate(client, contents, schema, max_output_tokens=None, media_resolution=None, model=None, timeout_seconds=None, deadline=None):
        calls.append(
            {
                "schema": schema,
                "max_output_tokens": max_output_tokens,
                "media_resolution": media_resolution,
                "prompt": contents[1],
            }
        )
        assert schema is VideoTranscription
        assert max_output_tokens == gemini_service.TRANSCRIBE_MAX_OUTPUT_TOKENS
        assert media_resolution == genai_types.MediaResolution.MEDIA_RESOLUTION_LOW
        assert "5:33" in contents[1]
        return transcribed

    monkeypatch.setattr(gemini_service, "_generate", fake_generate)
    monkeypatch.setattr(
        gemini_service,
        "_video_attempts",
        lambda: [(gemini_service.get_video_client, "gemini-3.8-flash")],
    )
    monkeypatch.setattr(gemini_service, "get_video_client", lambda: MagicMock())
    monkeypatch.setattr(gemini_service, "explain_lyrics", lambda *args, **kwargs: explained)

    result = gemini_service.analyze_youtube(VID, "Portuguese", "Song", "Artist", duration_seconds=333)
    assert result.source == "gemini_video"
    assert len(calls) == 1
    assert "Do NOT provide per-word" in calls[0]["prompt"]


def test_partial_transcription_not_cached():
    partial_lines = [LyricLine(time=f"1:{i:02d}", text=f"L{i}") for i in range(11)]
    partial = AnalysisResponse(lyrics=partial_lines, translation=[], meaning=MEANING, source="gemini_video")
    with (
        patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)),
        patch.object(main, "analyze_youtube", return_value=partial),
        patch.object(lyrics_store, "get", AsyncMock(return_value=None)),
        patch.object(lyrics_store, "put", AsyncMock()) as put,
        patch.object(main.cache_coordinator, "store_lyrics_layers", AsyncMock()) as store_layers,
        patch.object(main.cache_coordinator, "write_full_analysis", AsyncMock()) as write_analysis,
    ):
        response = client.post("/api/analyze", data={"video_id": VID, "target_language": "Portuguese"})
    assert response.status_code == 200
    put.assert_not_awaited()
    store_layers.assert_not_awaited()
    write_analysis.assert_not_awaited()


def test_full_transcription_still_cached():
    full_lines = _lines(40, 4, 55)
    full = AnalysisResponse(lyrics=full_lines, translation=[], meaning=MEANING, source="gemini_video")
    with (
        patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)),
        patch.object(main, "analyze_youtube", return_value=full),
        patch.object(lyrics_store, "get", AsyncMock(return_value=None)),
        patch.object(lyrics_store, "put", AsyncMock()) as put,
        patch.object(main.cache_coordinator, "store_lyrics_layers", AsyncMock()) as store_layers,
        patch.object(main.cache_coordinator, "write_full_analysis", AsyncMock()) as write_analysis,
    ):
        response = client.post("/api/analyze", data={"video_id": VID, "target_language": "Portuguese"})
    assert response.status_code == 200
    put.assert_awaited_once()
    store_layers.assert_awaited_once()
    write_analysis.assert_awaited_once()


@pytest.fixture
def clear_lyrics_memory():
    from app.services import cache_store

    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    yield


def _partial_stale_lines() -> list[LyricLine]:
    return [LyricLine(time=f"1:{i:02d}", text=f"L{i}") for i in range(11)] + [
        LyricLine(time="2:31", text="last partial")
    ]


@pytest.mark.asyncio
async def test_lyrics_lookup_ignores_stale_partial_gemini_l2(clear_lyrics_memory, caplog):
    import logging

    from app.services import cache_coordinator, cache_store
    from app.services.track_key import make_track_key

    caplog.set_level(logging.INFO)
    track_key = make_track_key("Artist", "Song", 333)
    partial = _partial_stale_lines()
    await cache_store.save_lyrics(
        track_key=track_key,
        title="Song",
        artist="Artist",
        lines=partial,
        synced=True,
        source="gemini",
        video_id=VID,
        duration=333,
    )
    hit = await cache_coordinator.lyrics_lookup(
        track_key=track_key, video_id=VID, duration_seconds=333
    )
    assert hit is None
    assert "lyrics_cache outcome=ignore_partial_gemini" in caplog.text


@pytest.mark.asyncio
async def test_lyrics_lookup_keeps_complete_gemini_cache(clear_lyrics_memory):
    from app.services import cache_coordinator, cache_store
    from app.services.track_key import make_track_key

    track_key = make_track_key("Artist", "Song", 357)
    full = _lines(44, 4, 41)
    await cache_store.save_lyrics(
        track_key=track_key,
        title="Song",
        artist="Artist",
        lines=full,
        synced=True,
        source="gemini_video",
        video_id=VID,
        duration=357,
    )
    hit = await cache_coordinator.lyrics_lookup(
        track_key=track_key, video_id=VID, duration_seconds=357
    )
    assert hit is not None
    assert len(hit.lines) == 44


@pytest.mark.asyncio
async def test_lyrics_lookup_does_not_reject_lrclib_source(clear_lyrics_memory):
    from app.services import cache_coordinator, cache_store
    from app.services.track_key import make_track_key

    track_key = make_track_key("Artist", "Song", 333)
    short_catalog = _partial_stale_lines()
    await cache_store.save_lyrics(
        track_key=track_key,
        title="Song",
        artist="Artist",
        lines=short_catalog,
        synced=True,
        source="lrclib",
        lrclib_id=99,
        duration=333,
    )
    hit = await cache_coordinator.lyrics_lookup(
        track_key=track_key, duration_seconds=333
    )
    assert hit is not None
    assert hit.source == "lrclib"


def test_stale_partial_gemini_cache_triggers_fresh_transcription(clear_lyrics_memory, caplog):
    import logging

    from app.services import cache_coordinator, cache_store
    from app.services.track_key import make_track_key

    caplog.set_level(logging.INFO)
    track_key = make_track_key("Artist", "Song", PUBLIC["seconds"])
    partial = _partial_stale_lines()

    async def _seed():
        await cache_store.save_lyrics(
            track_key=track_key,
            title="Song",
            artist="Artist",
            lines=partial,
            synced=True,
            source="gemini",
            video_id=VID,
            duration=PUBLIC["seconds"],
        )

    asyncio.run(_seed())

    stale_analysis = AnalysisResponse(
        lyrics=partial,
        translation=partial,
        meaning=MEANING,
        source="gemini_video",
    )
    refreshed = AnalysisResponse(
        lyrics=_lines(40, 4, 55),
        translation=[],
        meaning=MEANING,
        source="gemini_video",
    )
    with (
        patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)),
        patch.object(lyrics_store, "get", AsyncMock(return_value=None)),
        patch.object(main.cache_coordinator, "read_full_analysis", AsyncMock(return_value=stale_analysis)),
        patch.object(main, "analyze_youtube", return_value=refreshed) as listen,
        patch.object(main, "explain_lyrics") as explain,
    ):
        response = client.post("/api/analyze", data={"video_id": VID, "target_language": "Portuguese"})
    assert response.status_code == 200
    listen.assert_called_once()
    explain.assert_not_called()
    assert "ignore_partial_gemini" in caplog.text


def test_complete_gemini_cache_served_without_relisten(clear_lyrics_memory):
    from app.services import cache_store
    from app.services.track_key import make_track_key

    track_key = make_track_key("Artist", "Song", PUBLIC["seconds"])
    full = _lines(40, 4, 55)

    async def _seed():
        await cache_store.save_lyrics(
            track_key=track_key,
            title="Song",
            artist="Artist",
            lines=full,
            synced=True,
            source="gemini",
            video_id=VID,
            duration=PUBLIC["seconds"],
        )

    asyncio.run(_seed())

    cached = AnalysisResponse(
        lyrics=full,
        translation=full,
        meaning=MEANING,
        source="gemini_video",
    )
    with (
        patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)),
        patch.object(lyrics_store, "get", AsyncMock(return_value=None)),
        patch.object(main.cache_coordinator, "read_full_analysis", AsyncMock(return_value=cached)),
        patch.object(main, "analyze_youtube") as listen,
    ):
        response = client.post("/api/analyze", data={"video_id": VID, "target_language": "Portuguese"})
    assert response.status_code == 200
    listen.assert_not_called()
    assert len(response.json()["lyrics"]) == len(full)


def test_heard_lyrics_partial_ignored_on_read(caplog):
    import logging

    caplog.set_level(logging.INFO)
    partial = _partial_stale_lines()
    stored = lyrics_store.StoredLyrics(title="Song", artist="Artist", synced=True, lines=partial)
    refreshed = AnalysisResponse(
        lyrics=_lines(40, 4, 55),
        translation=[],
        meaning=MEANING,
        source="gemini_video",
    )
    with (
        patch.object(youtube, "video_details", AsyncMock(return_value=PUBLIC)),
        patch.object(lyrics_store, "get", AsyncMock(return_value=stored)),
        patch.object(main.cache_coordinator, "lyrics_lookup", AsyncMock(return_value=None)),
        patch.object(main, "analyze_youtube", return_value=refreshed) as listen,
    ):
        response = client.post("/api/analyze", data={"video_id": VID, "target_language": "Portuguese"})
    assert response.status_code == 200
    listen.assert_called_once()
    assert "source=heard_lyrics" in caplog.text