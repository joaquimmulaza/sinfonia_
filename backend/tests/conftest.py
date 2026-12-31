import pytest

from app.services import cache_store, lrclib, youtube


@pytest.fixture(autouse=True)
def clear_track_cache():
    lrclib._TRACK_CACHE.clear()
    lrclib.reset_catalog_client()
    yield
    lrclib._TRACK_CACHE.clear()
    lrclib.reset_catalog_client()


@pytest.fixture(autouse=True)
def clear_video_cache(monkeypatch):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    youtube._CACHE.clear()
    yield
    youtube._CACHE.clear()


@pytest.fixture(autouse=True)
def clear_spotify_memory():
    from app.services import redis_cache
    from app.services.spotify_store import clear_memory_store

    clear_memory_store()
    redis_cache.clear_spotify_memory()
    yield
    clear_memory_store()
    redis_cache.clear_spotify_memory()


@pytest.fixture(autouse=True)
def clear_search_cache_memory(monkeypatch):
    from app.services import musicbrainz, search_cache

    monkeypatch.setenv("SEARCH_QUALITY_V2", "1")
    monkeypatch.setenv("SEARCH_METADATA_MUSICBRAINZ", "0")
    search_cache.clear_memory()
    musicbrainz.clear_memory()
    yield
    search_cache.clear_memory()
    musicbrainz.clear_memory()


@pytest.fixture(autouse=True)
def clear_persistent_cache_memory():
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    cache_store._MEMORY_ANALYSIS.clear()
    yield
    cache_store._MEMORY_LYRICS.clear()
    cache_store._MEMORY_BY_LRCLIB.clear()
    cache_store._MEMORY_BY_VIDEO.clear()
    cache_store._MEMORY_ANALYSIS.clear()
