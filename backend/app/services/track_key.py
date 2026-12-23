"""Stable track keys for lyrics and analysis caches (normalized artist + title + duration bucket)."""
from __future__ import annotations

import hashlib
import re
import unicodedata

_BUCKET_SECONDS = 30


def _fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.lower()
    text = re.sub(r"[^\w\s]", " ", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()


def duration_bucket(duration: float | int | None) -> int:
    if duration is None:
        return 0
    try:
        seconds = float(duration)
    except (TypeError, ValueError):
        return 0
    if seconds <= 0:
        return 0
    return int(round(seconds / _BUCKET_SECONDS)) * _BUCKET_SECONDS


def make_track_key(artist: str, title: str, duration: float | int | None = None) -> str:
    payload = f"{_fold(artist)}\0{_fold(title)}\0{duration_bucket(duration)}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]


def normalize_artist_title(artist: str, title: str) -> tuple[str, str]:
    return _fold(artist), _fold(title)


def _token_set(text: str) -> set[str]:
    return {t for t in _fold(text).split() if len(t) > 1}


def titles_compatible(expected: str, actual: str) -> bool:
    """True when the provider title reasonably matches what we asked for."""
    exp = _fold(expected)
    act = _fold(actual)
    if not exp or not act:
        return bool(act or exp)
    if exp == act or exp in act or act in exp:
        return True
    exp_t, act_t = _token_set(expected), _token_set(actual)
    if not exp_t or not act_t:
        return False
    overlap = len(exp_t & act_t) / max(len(exp_t), 1)
    return overlap >= 0.6


def artists_compatible(expected: str, actual: str) -> bool:
    if not _fold(expected):
        return True
    if not _fold(actual):
        return False
    exp_t, act_t = _token_set(expected), _token_set(actual)
    if not exp_t:
        return True
    return bool(exp_t & act_t) or _fold(expected) in _fold(actual) or _fold(actual) in _fold(expected)


def duration_compatible(expected: float | int | None, actual: float | int | None, *, slack_seconds: float = 45.0) -> bool:
    if expected is None or actual is None:
        return True
    try:
        e, a = float(expected), float(actual)
    except (TypeError, ValueError):
        return True
    if e <= 0 or a <= 0:
        return True
    if duration_bucket(e) == duration_bucket(a):
        return True
    return abs(e - a) <= slack_seconds