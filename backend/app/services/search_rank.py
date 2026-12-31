"""Rank search candidates so the original recording wins unless a version was asked for.

Weights were checked against the 84-query corpus failures:
- free LRCLIB search for "Daft Punk Get Lucky" returns remixes first
- "Johnny Cash Hurt live" returns Sevendust covers whose titles contain the artist
- "Utada Hikaru First Love" returns a cover whose title copies the artist name
- "Official Hige Dandism Pretender" returns a LIVE album cut first
Artist match therefore outweighs a title that merely contains the query, and an
unasked remix/live/cover is penalised more than a small title leftover.
"""
from __future__ import annotations

from typing import Iterable, Optional

from app.models import TrackCandidate
from app.services.search_normalize import fold_latin, version_tokens
from app.services.track_key import artists_compatible, titles_compatible

VERSION_LABELS = (
    ("remix", "Remix"),
    ("live", "Ao vivo"),
    ("ao vivo", "Ao vivo"),
    ("acoustic", "Acústica"),
    ("acustico", "Acústica"),
    ("acustica", "Acústica"),
    ("cover", "Cover"),
    ("karaoke", "Karaoke"),
    ("instrumental", "Instrumental"),
    ("sped up", "Sped up"),
    ("slowed", "Slowed"),
    ("english version", "Ver. EN"),
    ("japanese version", "Ver. JA"),
    ("versao ingles", "Ver. EN"),
    ("nightcore", "Nightcore"),
)

# Calibrated on the corpus, not arbitrary defaults.
W_TITLE_EXACT = 12.0
W_TITLE_FUZZY = 7.0
W_TITLE_OVERLAP = 5.0
W_ARTIST_IN_QUERY = 8.0
W_ARTIST_OVERLAP = 4.0
W_FEAT = 2.0
W_ALBUM = 1.5
W_DURATION = 2.0
W_VERSION_ASKED = 6.0
W_VERSION_UNASKED = 8.0
W_COVER_TITLE = 3.0
W_HAS_LYRICS = 1.0
W_SYNCED = 0.3
AMBIGUOUS_GAP = 1.6
STRONG_SCORE = 10.0


def version_label(title: str, album: Optional[str] = None) -> str:
    blob = fold_latin(f"{title} {album or ''}")
    for marker, label in VERSION_LABELS:
        if marker in blob:
            return label
    if "lyrics" in blob or "letra" in blob:
        return "Vídeo"
    return "Original"


def _tokens(text: str) -> set[str]:
    return {tok for tok in fold_latin(text).split() if len(tok) > 1}


def _alias_equal(left: str, right: str) -> bool:
    from app.services.search_normalize import _ALIAS_GROUPS

    a, b = fold_latin(left), fold_latin(right)
    if not a or not b:
        return False
    if a == b or a in b or b in a:
        return True
    for group in _ALIAS_GROUPS:
        folded = {fold_latin(item) for item in group}
        if a in folded and b in folded:
            return True
        if any(item in a for item in folded) and any(item in b for item in folded):
            return True
    return False


def score_candidate(
    candidate: TrackCandidate,
    query: str,
    asked_versions: set[str],
    *,
    expected_duration: Optional[float] = None,
    album_hint: str = "",
    artist_hint: str = "",
) -> float:
    title = candidate.title or ""
    artist = candidate.artist or ""
    q = fold_latin(query)
    title_f = fold_latin(title)
    artist_f = fold_latin(artist)
    score = 0.0

    if title_f and (title_f == q or _alias_equal(title, query)):
        score += W_TITLE_EXACT
    elif titles_compatible(query, title) or _alias_equal(title, query) or (title_f and title_f in q) or (q and q in title_f):
        score += W_TITLE_FUZZY
    else:
        q_tok, t_tok = _tokens(query), _tokens(title)
        if q_tok and t_tok:
            score += W_TITLE_OVERLAP * (len(q_tok & t_tok) / max(len(t_tok), 1))

    if artist_f and (artist_f in q or _alias_equal(artist, query)):
        score += W_ARTIST_IN_QUERY
    elif artists_compatible(query, artist) or (_tokens(query) & _tokens(artist)):
        score += W_ARTIST_OVERLAP
    elif artist_hint and (
        artists_compatible(artist_hint, artist) or fold_latin(artist_hint) in artist_f or artist_f in fold_latin(artist_hint)
    ):
        score += W_ARTIST_IN_QUERY
    elif artist_f and artist_f == title_f:
        score -= 2  # artist field copied from the title, often a lyric video channel
    elif title_f and artist_f and title_f in artist_f and title_f != artist_f:
        score -= 4  # channel/upload name that repeats the song title

    # Featured artists named in the query or in the candidate credit.
    if " feat " in f" {fold_latin(query)} " or " feat " in f" {artist_f} ":
        q_feat = _tokens(query)
        a_feat = _tokens(artist)
        if q_feat & a_feat:
            score += W_FEAT

    if album_hint and candidate.album and fold_latin(album_hint) in fold_latin(candidate.album):
        score += W_ALBUM
    elif candidate.album and _tokens(query) & _tokens(candidate.album):
        score += 0.4

    if expected_duration and candidate.duration:
        try:
            delta = abs(float(candidate.duration) - float(expected_duration))
        except (TypeError, ValueError):
            delta = 999
        if delta <= 8:
            score += W_DURATION
        elif delta <= 20:
            score += W_DURATION / 2

    q_tok = _tokens(query)
    leftover_title = _tokens(title) - q_tok - _tokens(artist)
    if leftover_title:
        score -= min(2.0, 0.4 * len(leftover_title))

    got_versions = version_tokens(f"{title} {candidate.album or ''}")
    extra = {fold_latin(v) for v in got_versions} - {fold_latin(v) for v in asked_versions}
    missing = {fold_latin(v) for v in asked_versions} - {fold_latin(v) for v in got_versions}
    if extra:
        score -= W_VERSION_UNASKED
    if asked_versions and not missing:
        score += W_VERSION_ASKED
    if asked_versions and missing:
        score -= 1.5

    title_and_artist = fold_latin(f"{title} {artist}")
    if artist_f and artist_f not in q and not (_tokens(query) & _tokens(artist)):
        # Cover whose title copies the real artist, e.g. "First Love - Utada Hikaru" by someone else.
        if any(tok in title_f for tok in q_tok if len(tok) > 3):
            score -= W_COVER_TITLE

    if "lyrics" in title_and_artist or "official video" in title_and_artist:
        score -= 1.0

    if candidate.has_lyrics:
        score += W_HAS_LYRICS
    else:
        score -= 0.4
    if candidate.synced:
        score += W_SYNCED
    return score


def rank_candidates(
    candidates: Iterable[TrackCandidate],
    query: str,
    asked_versions: Optional[set[str]] = None,
    *,
    expected_duration: Optional[float] = None,
    album_hint: str = "",
    artist_hint: str = "",
) -> list[TrackCandidate]:
    asked = asked_versions or set()
    decorated = []
    for index, candidate in enumerate(candidates):
        label = version_label(candidate.title, candidate.album)
        updated = candidate.model_copy(update={"version_label": label})
        decorated.append(
            (
                score_candidate(
                    updated,
                    query,
                    asked,
                    expected_duration=expected_duration,
                    album_hint=album_hint,
                    artist_hint=artist_hint,
                ),
                index,
                updated,
            )
        )
    decorated.sort(key=lambda row: (-row[0], row[1]))
    ranked = [row[2] for row in decorated]
    with_lyrics = [c for c in ranked if c.has_lyrics]
    without = [c for c in ranked if not c.has_lyrics]
    return with_lyrics + without


def is_ambiguous(
    ranked: list[TrackCandidate],
    query: str,
    asked_versions: set[str],
    *,
    expected_duration: Optional[float] = None,
) -> bool:
    if len(ranked) < 2:
        return False
    top = score_candidate(ranked[0], query, asked_versions, expected_duration=expected_duration)
    second = score_candidate(ranked[1], query, asked_versions, expected_duration=expected_duration)
    if abs(top - second) > AMBIGUOUS_GAP:
        return False
    same_song = titles_compatible(ranked[0].title, ranked[1].title) and artists_compatible(
        ranked[0].artist, ranked[1].artist
    )
    different_version = (ranked[0].version_label or "") != (ranked[1].version_label or "")
    different_artist = not artists_compatible(ranked[0].artist, ranked[1].artist)
    return (not same_song) or different_version or different_artist


def is_strong_match(
    ranked: list[TrackCandidate],
    query: str,
    asked_versions: set[str],
    *,
    expected_duration: Optional[float] = None,
) -> bool:
    if not ranked:
        return False
    top = ranked[0]
    if score_candidate(top, query, asked_versions, expected_duration=expected_duration) < STRONG_SCORE:
        return False
    if len(ranked) == 1:
        return True
    return not is_ambiguous(ranked, query, asked_versions, expected_duration=expected_duration)
