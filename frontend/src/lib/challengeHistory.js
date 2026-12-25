// The Histórico: every challenge played on this phone, with its card ready to download again
// (Story 9:16 or Feed 4:5). Built from the plays the progress already keeps, so there is no new
// storage and older plays still show; plays from before the grid was kept show their score only.
import { gridFromCode, together } from './challenge'
import { encontroCard, resultCard } from './challengeCard'

export function historyOf(progress, { limit = 30, song = null } = {}) {
    const plays = song ? (progress?.plays || []).filter((p) => p.song === song) : (progress?.plays || [])
    return plays.slice(0, limit).map((play, i) => {
        const results = (play.grid && gridFromCode(play.grid)) || []
        const theirs = (play.theirs && gridFromCode(play.theirs)) || null
        return {
            id: `${play.playedAt || play.at}-${play.song}-${i}`,
            at: play.at,
            song: play.song || '',
            title: play.title || '',
            artist: play.artist || '',
            correct: play.correct,
            total: play.total,
            onTime: play.onTime || 0,
            results,
            theirs,
        }
    })
}

// The card for one entry: the Encontro card when there was a friend's grid, the result card otherwise.
export function cardOf(entry) {
    const data = { title: entry.title, artist: entry.artist }
    if (entry.theirs?.length && entry.results.length === entry.theirs.length) {
        return encontroCard({ data, mine: entry.results, theirs: entry.theirs, together: together(entry.results, entry.theirs) })
    }
    return resultCard({ data, summary: { correct: entry.correct, total: entry.total, onTime: entry.onTime }, results: entry.results })
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export const shortDate = (day = '') => {
    const [y, m, d] = day.split('-').map(Number)
    return y && m && d ? `${d} ${MONTHS[m - 1]}` : ''
}
