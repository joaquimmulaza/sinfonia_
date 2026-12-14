from app.services.verify import heard_words, lyrics_match

QUEEN = """Is this the real life? Is this just fantasy?
Caught in a landslide, no escape from reality"""


def test_heard_words_ignore_case_accents_and_short_words():
    assert heard_words("Coração, É ASSIM a vida!") == ["coracao", "assim", "vida"]


def test_match_when_most_heard_words_are_in_the_lyrics():
    assert lyrics_match("is this the real life, caught in a landslide", QUEEN)


def test_no_match_when_the_heard_words_are_not_in_the_lyrics():
    assert not lyrics_match("tonight we dance until the morning light", QUEEN)


def test_no_match_without_enough_heard_words():
    # A tone, noise or an instrumental: nothing sung, so nothing can confirm the guess.
    assert not lyrics_match("", QUEEN)
    assert not lyrics_match("oh yeah", QUEEN)


def test_no_match_without_lyrics_to_compare():
    assert not lyrics_match("is this the real life caught in a landslide", "")


def test_synced_lyrics_timestamps_are_not_words():
    synced = "[00:05.00] Is this the real life?\n[00:09.00] Caught in a landslide"
    assert lyrics_match("real life caught landslide", synced)
