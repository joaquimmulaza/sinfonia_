"""Normalize a song-name query for comparison without changing the original text.

The original string is kept for display and for the API `query` field.
Comparison uses Unicode NFC. An auxiliary NFKC + diacritic-free key is only a
secondary search/cache key. Japanese and Korean keep their script: we do not
strip kana/kanji/hangul. Version words such as live, remix and acoustic stay,
because they restrict the recording.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

JA_KO_RANGES = (
    (0x3040, 0x30FF),
    (0x3400, 0x9FFF),
    (0xAC00, 0xD7AF),
    (0x1100, 0x11FF),
)

_SPACE = re.compile(r"\s+")
_PUNCT = re.compile(r"[\"'`´’‘“”«»‹›…·•.,;:!?¿¡()\[\]{}<>/\\|~*_+=]+")
_DASH = re.compile(r"[\u2010-\u2015\u2212\-]+")
_FEAT = re.compile(
    r"\b(featuring|feat\.?|ft\.?|part\.|participa[cç][aã]o)\b",
    re.I,
)
_PREFIX = re.compile(
    r"^(?:"
    r"letra(?:s)?\s+(?:de|da|do|das|dos)\s+(?:m[uú]sica\s+)?"
    r"|letra(?:s)?\s+"
    r"|lyrics?\s+(?:of|for|to)\s+"
    r"|lyrics?\s+"
    r"|official\s+(?:audio|video|music\s+video)\s+"
    r"|audio\s+oficial\s+"
    r"|v[ií]deo\s+oficial\s+"
    r"|歌詞\s*"
    r"|가사\s*"
    r")",
    re.I,
)
_SUFFIX_NOISE = re.compile(
    r"\s+(?:lyrics?|letra(?:s)?|official\s+(?:audio|video)|audio\s+oficial|"
    r"v[ií]deo\s+oficial)\s*$",
    re.I,
)
_VERSION = re.compile(
    r"\b(remix|live|ao\s+vivo|acoustic|ac[uú]stic[oa]|cover|karaoke|"
    r"instrumental|sped\s*up|slowed|nightcore|english\s+version|"
    r"vers[aã]o\s+ingl[eê]s|radio\s+edit)\b",
    re.I,
)

# Known catalogue aliases only. Never generate romanizations automatically.
_ALIAS_GROUPS = (
    ("bts", "방탄소년단"),
    ("iu", "아이유"),
    ("good day", "좋은 날", "좋은날"),
    ("blackpink", "블랙핑크"),
    ("psy", "싸이"),
    ("gangnam style", "강남스타일"),
    ("utada hikaru", "hikaru utada", "宇多田ヒカル"),
    ("kenshi yonezu", "米津玄師"),
    ("yoru ni kakeru", "夜に駆ける"),
    ("official hige dandism", "official髭男dism", "official髭男dism"),
    ("kyary pamyu pamyu", "きゃりーぱみゅぱみゅ"),
    ("lemon",),
    ("first love",),
    ("pretender",),
    ("dynamite",),
    ("how you like that",),
)


def has_ja_or_ko(text: str) -> bool:
    for ch in text or "":
        code = ord(ch)
        if any(start <= code <= end for start, end in JA_KO_RANGES):
            return True
    return False


def nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text or "")


def nfkc(text: str) -> str:
    return unicodedata.normalize("NFKC", text or "")


def fold_latin(text: str) -> str:
    """Accent-insensitive helper for Latin text. JA/KO stay unchanged except casefold."""
    raw = nfc(text).strip()
    if has_ja_or_ko(raw):
        return raw.casefold()
    decomposed = unicodedata.normalize("NFKD", raw)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return stripped.casefold()


def collapse(text: str) -> str:
    text = _DASH.sub(" ", text or "")
    text = _PUNCT.sub(" ", text)
    # Auxiliary key only: drop emoji and leftover symbols, keep letters from every script.
    text = "".join(ch if ch.isalnum() or ch.isspace() else " " for ch in text)
    return _SPACE.sub(" ", text).strip()


def strip_noise(text: str) -> str:
    """Auxiliary cleaned query: prefixes and credit spellings only. Version words stay."""
    cleaned = collapse(nfc(text))
    previous = None
    while previous != cleaned:
        previous = cleaned
        cleaned = _PREFIX.sub("", cleaned).strip()
        cleaned = _SUFFIX_NOISE.sub("", cleaned).strip()
    cleaned = _FEAT.sub(" feat ", cleaned)
    return collapse(cleaned)


def version_tokens(text: str) -> set[str]:
    return {fold_latin(match.group(0)) for match in _VERSION.finditer(text or "")}


def alias_query(cleaned: str) -> str:
    """Return at most one parallel query swapping known native/romanized aliases."""
    folded = fold_latin(cleaned)
    replaced = cleaned
    changed = False
    for group in _ALIAS_GROUPS:
        if len(group) < 2:
            continue
        hit = next((alias for alias in group if fold_latin(alias) and fold_latin(alias) in folded), None)
        if not hit:
            continue
        other = next((alias for alias in group if alias != hit), None)
        if not other:
            continue
        pattern = re.compile(re.escape(hit), re.I)
        if pattern.search(replaced):
            replaced = pattern.sub(other, replaced, count=1)
            changed = True
        elif fold_latin(hit) in folded:
            # Native script: replace using the original cleaned slice when possible.
            replaced = replaced.replace(hit, other)
            if replaced == cleaned:
                # Fall back to appending the alias form as a second query string.
                replaced = f"{other} {cleaned}"
            changed = True
        if changed:
            break
    candidate = collapse(replaced)
    if changed and candidate and fold_latin(candidate) != folded:
        return candidate
    return ""


def _split_version_tail(tokens: list[str]) -> tuple[list[str], list[str]]:
    if len(tokens) >= 2 and fold_latin(" ".join(tokens[-2:])) in {"sped up", "ao vivo"}:
        return tokens[:-2], tokens[-2:]
    if tokens and _VERSION.fullmatch(tokens[-1] or ""):
        return tokens[:-1], tokens[-1:]
    return tokens, []


def structured_guesses(cleaned: str) -> list[tuple[str, str]]:
    """At most two artist/title splits. Two-token queries stay unstructured: they may be title-only."""
    text = cleaned or ""
    guesses: list[tuple[str, str]] = []

    def add(artist: str, title: str) -> None:
        artist, title = artist.strip(), title.strip()
        if artist and title and (artist, title) not in guesses:
            guesses.append((artist, title))

    if " - " in text:
        left, right = text.split(" - ", 1)
        add(left, right)
        return guesses[:2]

    tokens = text.split()
    core, version_bits = _split_version_tail(tokens)
    version = " ".join(version_bits)

    def titled(title: str) -> str:
        return f"{title} {version}".strip()

    # "Blinding Lights" / "Adele Hello": do not invent an artist from the first word.
    if len(tokens) == 2 and not version_bits:
        return []
    if len(core) < 2:
        return []
    if len(core) == 2:
        add(core[0], titled(core[1]))
    elif len(core) == 3:
        # "IU Good Day" vs "Johnny Cash Hurt": keep both splits, never dozens of variants.
        if version_bits:
            add(" ".join(core[:2]), titled(core[2]))
            add(core[0], titled(" ".join(core[1:])))
        else:
            add(core[0], titled(" ".join(core[1:])))
            add(" ".join(core[:2]), titled(core[2]))
    else:
        add(" ".join(core[:-2]), titled(" ".join(core[-2:])))
        add(core[0], titled(" ".join(core[1:])))
    return guesses[:2]


def guess_structured(cleaned: str) -> tuple[str, str]:
    """Guess artist + title for a structured LRCLIB lookup. Empty if unsure."""
    guesses = structured_guesses(cleaned)
    return guesses[0] if guesses else ("", "")


@dataclass
class NormalizedQuery:
    original: str
    display: str
    nfc: str
    cleaned: str
    key: str
    folded: str
    asked_versions: set[str] = field(default_factory=set)
    artist_guess: str = ""
    title_guess: str = ""
    alias: str = ""


def normalize_query(query: str) -> NormalizedQuery:
    original = query or ""
    display = original.strip()
    nfc_form = nfc(display)
    cleaned = strip_noise(display) or collapse(nfc_form)
    folded = fold_latin(cleaned or display)
    # Auxiliary key: NFKC so full-width Latin/spaces fold, then diacritics off.
    aux = collapse(fold_latin(nfkc(cleaned or display)))
    artist, title = guess_structured(cleaned)
    return NormalizedQuery(
        original=original,
        display=display,
        nfc=nfc_form,
        cleaned=cleaned,
        key=aux or folded,
        folded=folded,
        asked_versions=version_tokens(display),
        artist_guess=artist,
        title_guess=title,
        alias=alias_query(cleaned),
    )
