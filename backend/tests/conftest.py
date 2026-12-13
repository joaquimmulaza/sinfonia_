import pytest

from app.services import lrclib, youtube


@pytest.fixture(autouse=True)
def clear_track_cache():
    lrclib._TRACK_CACHE.clear()
    yield
    lrclib._TRACK_CACHE.clear()


@pytest.fixture(autouse=True)
def clear_video_cache(monkeypatch):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    youtube._CACHE.clear()
    yield
    youtube._CACHE.clear()
