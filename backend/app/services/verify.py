"""Check a song guess against what was actually sung.

Gemini can name a well-known song for a clip it does not really know (a tone was once "recognised"
as a pop hit). So it writes down the words it hears first, and the guess is accepted only when most
of those words are in that song's lyrics. Like ACRCloud's "no result", saying nothing is better
than a wrong song.
"""
from __future__ import annotations

import re
import unicodedata

# Words shorter than this ("a", "is", "the", "oh") appear in almost any song, so they prove nothing.
MIN_WORD_LENGTH = 4
# At least this many such words must have been heard for a guess to be checkable at all.
MIN_HEARD_WORDS = 3
# Share of the heard words that must be in the lyrics.
MATCH_SHARE = 0.5

_TIMESTAMP = re.compile(r"\[\d+:\d+(?:[.:]\d+)?\]")
_WORD = re.compile(r"[^\W\d_]+", re.UNICODE)


def _words(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", _TIMESTAMP.sub(" ", text or ""))
    plain = "".join(ch for ch in plain if not unicodedata.combining(ch)).lower()
    return _WORD.findall(plain)


def heard_words(text: str) -> list[str]:
    """The words of a transcription that are long enough to tell songs apart."""
    return [w for w in _words(text) if len(w) >= MIN_WORD_LENGTH]


def lyrics_match(heard: str, lyrics: str) -> bool:
    """True when enough of what was heard is in these lyrics."""
    words = heard_words(heard)
    if len(words) < MIN_HEARD_WORDS:
        return False
    vocabulary = set(_words(lyrics))
    if not vocabulary:
        return False
    found = sum(1 for w in words if w in vocabulary)
    return found / len(words) >= MATCH_SHARE
