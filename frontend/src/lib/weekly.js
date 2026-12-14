// The challenge of the week: the same song and the same questions for everyone that week, like
// Wordle's word of the day. The list lives here, with no server; the seed is the week's number,
// so every phone builds the same eight questions. Add songs by their LRCLIB track id.
import { weekIndex } from './progress'

export const WEEKLY_SONGS = [
    // { trackId: '123456', title: 'Música', artist: 'Artista', language: 'Portuguese' },
]

export function weeklyChallenge(now = Date.now(), songs = WEEKLY_SONGS) {
    if (!songs.length) return null
    const week = weekIndex(now)
    const song = songs[((week % songs.length) + songs.length) % songs.length]
    return { ...song, trackId: String(song.trackId), language: song.language || 'Portuguese', seed: week, week }
}
