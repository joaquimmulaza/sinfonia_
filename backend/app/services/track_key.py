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