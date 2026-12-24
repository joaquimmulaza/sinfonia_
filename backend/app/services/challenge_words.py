"""Pick the words a language challenge can ask for.

The challenge itself is built in the browser from lyrics the app already has, so this
module is the server-side copy of the same filter: useful vocabulary first, proper names
and isolated noise left out, and a graceful fallback so a short lyric still yields a game.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Iterable, List, Optional, Sequence

FILLERS = {
    "yeah", "ooh", "oooh", "uh", "huh", "woah", "whoa", "hey", "baby", "nah", "yeh",
    "gonna", "wanna", "gotta", "lemme", "ima",
}

# Function words long enough to pass the old four-letter rule, but poor quiz targets.
STOPWORDS = {
    "that", "this", "with", "from", "they", "them", "have", "been", "were", "what",
    "when", "then", "than", "just", "like", "your", "will", "would", "could", "should",
    "there", "their", "about", "into", "over", "after", "before", "because", "while",
    "where", "which", "whose", "these", "those", "some", "more", "most", "only", "also",
    "even", "still", "well", "very", "much", "many", "such", "both", "each", "other",
    "here", "once", "onto", "upon", "does", "didn", "dont", "cant", "wont", "isnt",
    "aint", "youre", "theyre", "weve", "theyve", "thats", "whats", "lets", "been",
    "have", "has", "had", "was", "were", "are", "will", "shall",
}

# Isolated slang that is rarely useful on its own when the lyric has better words.
OBSCURE_SLANG = {
    "thot", "thots", "simp", "simps", "yeet", "rizz", "gyatt", "skibidi", "bussin",
    "noob", "pwned", "lmao", "lmfao", "omg", "wtf", "idk", "imo",
}

PARTICLES = {
    "up", "out", "off", "on", "in", "away", "down", "over", "back", "through",
    "along", "around", "about", "into",
}

WORD_RE = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)?", re.UNICODE)


def normalize(text: str = "") -> str:
    decomposed = unicodedata.normalize("NFD", text or "")
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    cleaned = re.sub(r"[’'`]", "", stripped.lower())
    return re.sub(r"[^\w]+", " ", cleaned, flags=re.UNICODE).strip()


def line_tokens(text: str = "") -> List[str]:
    return WORD_RE.findall(text or "")


def _name_keys(title: str = "", artist: str = "") -> set[str]:
    keys = set()
    for chunk in (title, artist):
        for token in line_tokens(chunk):
            key = normalize(token)
            if len(key) >= 3:
                keys.add(key)
    return keys


def is_proper_name(word: str, index_in_line: int, names: Optional[set[str]] = None) -> bool:
    """A capitalised name in the middle of a line, or a token from the title or artist."""
    raw = (word or "").strip()
    if not raw:
        return False
    key = normalize(raw)
    if names and key in names:
        return True
    letters = re.sub(r"[^A-Za-zÀ-ÿ]", "", raw)
    if index_in_line > 0 and letters[:1].isupper() and (letters[1:].islower() or letters.isupper()) and len(letters) >= 3:
        return True
    return False


def is_good_word(word: str, *, min_length: int = 4) -> bool:
    key = normalize(word)
    if len(key) < min_length or any(ch.isdigit() for ch in word or ""):
        return False
    if key in FILLERS:
        return False
    if re.fullmatch(r"(.)\1+", key or ""):
        return False
    return True


def _phrasal_heads(tokens: Sequence[str]) -> set[str]:
    heads = set()
    for i, token in enumerate(tokens[:-1]):
        head = normalize(token)
        if normalize(tokens[i + 1]) in PARTICLES and not head.endswith("ly"):
            heads.add(head)
    return heads


def _expression_keys(expressions: Optional[Iterable] = None) -> set[str]:
    keys = set()
    for item in expressions or []:
        phrase = item.phrase if hasattr(item, "phrase") else (item or {}).get("phrase", "")
        for token in normalize(phrase).split():
            if token:
                keys.add(token)
    return keys


def _rank(key: str, *, expression_keys: set[str], phrasal: set[str], missed: set[str]) -> int:
    if key in expression_keys or key in phrasal:
        return 0
    if key in missed:
        return 1
    if key in STOPWORDS or key in OBSCURE_SLANG:
        return 3
    return 2


def select_challenge_words(
    lyrics: Sequence,
    expressions: Optional[Iterable] = None,
    *,
    title: str = "",
    artist: str = "",
    missed: Optional[Iterable[str]] = None,
    limit: int = 24,
) -> List[dict]:
    """Rank useful lyric words. Falls back to weaker filters so a short song still works."""
    names = _name_keys(title, artist)
    expression_keys = _expression_keys(expressions)
    missed_keys = {normalize(w) for w in (missed or []) if w}
    candidates: List[dict] = []

    def collect(min_length: int, allow_names: bool, allow_noise: bool) -> None:
        seen = {(c["line_index"], c["word_index"]) for c in candidates}
        for line_index, line in enumerate(lyrics or []):
            text = line.text if hasattr(line, "text") else (line or {}).get("text", "")
            tokens = line_tokens(text)
            phrasal = _phrasal_heads(tokens)
            for word_index, word in enumerate(tokens):
                if (line_index, word_index) in seen:
                    continue
                if not is_good_word(word, min_length=min_length):
                    continue
                key = normalize(word)
                name = is_proper_name(word, word_index, names)
                noise = key in STOPWORDS or key in OBSCURE_SLANG
                if name and not allow_names:
                    continue
                if noise and not allow_noise and key not in expression_keys:
                    continue
                candidates.append({
                    "line_index": line_index,
                    "word_index": word_index,
                    "word": word,
                    "key": key,
                    "rank": _rank(key, expression_keys=expression_keys, phrasal=phrasal, missed=missed_keys),
                    "name": name,
                })

    collect(4, allow_names=False, allow_noise=False)
    unique = {c["key"] for c in candidates}
    if len(unique) < 8:
        collect(4, allow_names=False, allow_noise=True)
        unique = {c["key"] for c in candidates}
    if len(unique) < 8:
        collect(3, allow_names=False, allow_noise=True)
        unique = {c["key"] for c in candidates}
    if len(unique) < 4:
        collect(3, allow_names=True, allow_noise=True)

    candidates.sort(key=lambda c: (c["rank"], c["line_index"], c["word_index"]))
    picked: List[dict] = []
    used = set()
    for item in candidates:
        if item["key"] in used:
            continue
        used.add(item["key"])
        picked.append({
            "line_index": item["line_index"],
            "word_index": item["word_index"],
            "word": item["word"],
            "rank": item["rank"],
        })
        if len(picked) >= limit:
            break
    return picked


def attach_challenge_words(payload, lines=None, title: str = "", artist: str = ""):
    """Fill challenge_words on a meaning or analysis response, without a new model call."""
    lyrics = lines if lines is not None else getattr(payload, "lyrics", []) or []
    song_title = title or getattr(payload, "title", "") or ""
    song_artist = artist or getattr(payload, "artist", "") or ""
    words = select_challenge_words(
        lyrics,
        getattr(payload, "expressions", []) or [],
        title=song_title,
        artist=song_artist,
    )
    from app.models import ChallengeWord
    return payload.model_copy(update={"challenge_words": [ChallengeWord.model_validate(item) for item in words]})
