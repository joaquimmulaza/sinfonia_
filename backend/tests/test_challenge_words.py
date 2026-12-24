from app.models import ExpressionNote, LyricLine, Meaning, MeaningResponse
from app.services.challenge_words import (
    attach_challenge_words,
    is_proper_name,
    select_challenge_words,
)


LINES = [
    LyricLine(time="0:10", text="Intro sounds here tonight"),
    LyricLine(time="0:16", text="Call me Larry when the city sleeps"),
    LyricLine(time="0:22", text="Started from the bottom with nothing"),
    LyricLine(time="0:28", text="Never gonna give up on the promise"),
    LyricLine(time="0:34", text="Diamonds dancing brightly on my wrist"),
    LyricLine(time="0:40", text="Remember every promise that we made"),
]


def test_skips_proper_names_in_the_middle_of_a_line():
    words = select_challenge_words(LINES, title="Night Drive", artist="Larry June")
    keys = {item["word"].lower() for item in words}
    assert "larry" not in keys
    assert "promise" in keys or "bottom" in keys
    assert is_proper_name("Larry", 2, set())
    assert not is_proper_name("Started", 0, set())


def test_prefers_phrasal_verbs_and_explained_expressions():
    expressions = [ExpressionNote(line_index=3, phrase="give up", explanation="desistir")]
    words = select_challenge_words(LINES, expressions)
    top = [item["word"].lower() for item in words if item["rank"] == 0]
    assert "give" in top or "up" in top


def test_short_lyrics_still_return_words():
    short = [LyricLine(time="0:01", text="Go now"), LyricLine(time="0:04", text="Stay gold")]
    words = select_challenge_words(short)
    assert words
    assert all(item["word"] for item in words)


def test_attach_challenge_words_on_a_meaning_payload():
    payload = MeaningResponse(
        meaning=Meaning(sentiment="calmo", emoji="🎵", summary="s", context="c", metaphors=[]),
        expressions=[],
    )
    filled = attach_challenge_words(payload, LINES, "Night Drive", "Ada")
    assert filled.challenge_words
    assert filled.challenge_words[0].word
