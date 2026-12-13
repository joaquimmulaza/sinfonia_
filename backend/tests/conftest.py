import pytest

from app.services import lrclib


@pytest.fixture(autouse=True)
def clear_track_cache():
    lrclib._TRACK_CACHE.clear()
    yield
    lrclib._TRACK_CACHE.clear()
