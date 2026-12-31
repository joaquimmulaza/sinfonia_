from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class WordTimestamp(BaseModel):
    word: str = Field(description="The word itself")
    start_time: str = Field(description="Start time of the word, e.g., '0:15.2'")
    end_time: str = Field(description="End time of the word, e.g., '0:15.8'")


class LyricLine(BaseModel):
    time: str = Field(description="Start timestamp of the lyric line, e.g., '0:15'")
    text: str = Field(description="Full text of the lyric line")
    words: List[WordTimestamp] = Field(description="List of words in the line with detailed timestamps", default_factory=list)


class Metaphor(BaseModel):
    text: str = Field(description="The metaphor text")
    explanation: str = Field(description="Explanation of the metaphor")


class Meaning(BaseModel):
    sentiment: str = Field(description="Overall mood of the song in two to four words, written in the target language")
    emoji: str = Field(description="Emoji representing the song's vibe")
    summary: str = Field(description="Brief summary of the song's meaning")
    context: str = Field(description="Contextual background of the song")
    metaphors: List[Metaphor] = Field(description="List of metaphors found in the song")
    song_language: str = Field(
        default="",
        description="The language most of the lyrics are sung in, as its English name (e.g. Portuguese, English, Spanish)",
    )


class Expression(BaseModel):
    """An idiom, slang term or cultural reference in one lyric line, as Gemini returns it."""
    line_number: int = Field(description="1-based number of the lyric line that contains the phrase")
    phrase: str = Field(description="The phrase copied exactly as it appears in that line, in the original language")
    explanation: str = Field(description="What it means here, in plain words, in the target language")


class ExpressionNote(BaseModel):
    """An expression placed on a lyric line, as the API returns it."""
    line_index: int
    phrase: str
    explanation: str


class ChallengeWord(BaseModel):
    """A lyric word worth asking in the language challenge."""
    line_index: int
    word_index: int
    word: str
    rank: int = 2


# --- Schemas sent to Gemini as response_schema ---

class TranscribedLine(BaseModel):
    """One lyric line from a video-only transcription (no per-word timestamps)."""
    time: str = Field(description="Start timestamp of the line, e.g. '0:15' or '2:31'")
    text: str = Field(description="Exact words sung on this line")


class VideoTranscription(BaseModel):
    """Line-level lyrics heard on a YouTube video (step 1 of the video pipeline)."""
    lyrics: List[TranscribedLine] = Field(description="Every sung line from start to end, in order")
    song_language: str = Field(
        default="",
        description="Language most of the lyrics are sung in, English name (e.g. Portuguese)",
    )


class AudioAnalysis(BaseModel):
    """What Gemini returns when it listens to the whole song (fallback path)."""
    lyrics: List[LyricLine] = Field(description="Original lyrics with timestamps")
    translation: List[LyricLine] = Field(description="Translated lyrics with timestamps")
    meaning: Meaning = Field(description="Detailed analysis of the song")
    expressions: List[Expression] = Field(default_factory=list, description="Idioms, slang and cultural references in the lyrics")


class SongIdentification(BaseModel):
    """What Gemini returns when asked to recognise a short audio clip.

    heard_lyrics comes first so the model writes what it hears before it names a song; the app then
    checks the name against those words (app.services.verify).
    """
    heard_lyrics: str = Field(
        default="",
        description="One line of sung words you can clearly hear in the excerpt, word for word in their own language, at most 12 words. Empty if no words are sung or you cannot make them out.",
    )
    recognized: bool = Field(description="True only if you are sure which recorded song this is")
    title: str = Field(default="", description="Song title, empty if not recognized")
    artist: str = Field(default="", description="Main artist, empty if not recognized")


class LyricsTranslation(BaseModel):
    """What Gemini returns when asked only to translate numbered lines."""
    translated_lines: List[str] = Field(description="One translated line for each numbered input line, same order and count")


class SongMeaning(BaseModel):
    """What Gemini returns when asked only to explain a song."""
    meaning: Meaning = Field(description="Detailed analysis of the song")
    expressions: List[Expression] = Field(default_factory=list, description="Idioms, slang and cultural references in the lyrics")


class LyricsExplanation(BaseModel):
    """What Gemini returns when given known lyrics as text."""
    translated_lines: List[str] = Field(description="One translated line for each numbered input line, same order and count")
    meaning: Meaning = Field(description="Detailed analysis of the song")
    expressions: List[Expression] = Field(default_factory=list, description="Idioms, slang and cultural references in the lyrics")


# --- API responses and requests ---

LyricsSource = Literal[
    "lrclib",
    "lyrica",
    "syncedlyrics",
    "musixmatch",
    "ytmusic",
    "netease",
    "megalobiz",
    "lrcmux",
    "genius",
    "gemini_audio",
    "gemini_video",
]


class AnalysisResponse(BaseModel):
    lyrics: List[LyricLine]
    translation: List[LyricLine]
    meaning: Meaning
    expressions: List[ExpressionNote] = Field(default_factory=list)
    source: LyricsSource = "gemini_audio"
    title: Optional[str] = None
    artist: Optional[str] = None
    synced: bool = True
    # The song is already in the language the user asked for: no translation, slang explained instead.
    same_language: bool = False
    challenge_words: List[ChallengeWord] = Field(default_factory=list)


class LyricsResponse(BaseModel):
    track_id: int
    title: str
    artist: str
    synced: bool
    lyrics: List[LyricLine]
    source: Optional[str] = None
    has_timestamps: Optional[bool] = None


class TranslationResponse(BaseModel):
    translation: List[LyricLine]
    same_language: bool = False


class MeaningResponse(BaseModel):
    meaning: Meaning
    expressions: List[ExpressionNote] = Field(default_factory=list)
    same_language: bool = False
    challenge_words: List[ChallengeWord] = Field(default_factory=list)


class TrackCandidate(BaseModel):
    id: int
    title: str
    artist: str
    album: Optional[str] = None
    duration: Optional[float] = None
    synced: bool = False
    # False when LRCLIB has the track but no lyrics: the fallback chain still runs after the pick.
    has_lyrics: bool = True
    version_label: Optional[str] = None


class CandidatesResponse(BaseModel):
    query: str
    candidates: List[TrackCandidate]
    identified_title: Optional[str] = None
    identified_artist: Optional[str] = None
    # Set when the user pasted a YouTube link: play that exact video.
    video_id: Optional[str] = None
    # Only for a sent clip: False when the song could not be recognised with certainty.
    recognized: Optional[bool] = None
    # Only for a Spotify link: the track and artist, to find the same song on YouTube.
    link_title: Optional[str] = None
    link_artist: Optional[str] = None
    # Search outcome for the name query: ok, ambiguous, not_found, no_lyrics.
    status: Optional[str] = None
    message: Optional[str] = None


class SearchConfirmRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    track_id: int
    title: str = Field(default="", max_length=200)
    artist: str = Field(default="", max_length=200)
    duration: Optional[float] = None


class VideoResponse(BaseModel):
    video_id: Optional[str] = None
    # What the found video is called and whose channel it is on, so the app can show it before listening.
    title: Optional[str] = None
    channel: Optional[str] = None


class LinkRequest(BaseModel):
    url: str = Field(max_length=500)


class LyricsAnalysisRequest(BaseModel):
    track_id: int = Field(gt=0)
    target_language: str = Field(max_length=40)


class PushSubscribeRequest(BaseModel):
    connection_id: str = Field(min_length=8, max_length=80)
    endpoint: str = Field(min_length=10, max_length=2000)
    keys: dict[str, str]
    language: Optional[str] = Field(default=None, max_length=40)


class PushUnsubscribeRequest(BaseModel):
    connection_id: str = Field(min_length=8, max_length=80)
    endpoint: Optional[str] = Field(default=None, max_length=2000)


class SpotifyDisconnectRequest(BaseModel):
    connection_id: str = Field(min_length=8, max_length=80)
