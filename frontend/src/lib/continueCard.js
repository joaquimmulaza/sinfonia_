// The one «Continuar» card on the start screen (proposal B). It shows only the first thing that
// applies, in this order: answering a friend, reviewing what was missed, a song one challenge away
// from Domino, the song of the week. One choice instead of several (Iyengar and Lepper, 2000);
// closeness to a goal moves people (Kivetz et al., 2006). Nothing here pulses or counts days.
import { notebookOf, songKey, songLevelOf } from './progress'

const DAY_MS = 24 * 60 * 60 * 1000

// Domino needs a perfect challenge at least 24 hours after a good one, so the nudge waits until the
// last good play of the song is that old. Plays with playedAt use real time; older plays keep only
// the day, and count once the day has changed (the same fallback as the Domino rule).
export function readyForDomino(plays = [], key, now = Date.now()) {
    const good = plays.filter((x) => x.song === key && x.total > 0 && x.correct / x.total >= 0.75)
    if (!good.length) return false
    const last = good.reduce((a, b) => (playTime(b) > playTime(a) ? b : a))
    if (last.playedAt) return now - Date.parse(last.playedAt) >= DAY_MS
    return Boolean(last.at) && last.at < new Date(now).toISOString().slice(0, 10)
}
const playTime = (x) => (x.playedAt ? Date.parse(x.playedAt) : Date.parse(`${x.at}T00:00:00Z`) || 0)

export function continueFor({ answering = null, progress = null, recent = [], weekly = null, now = Date.now(), layer = 3 } = {}) {
    if (answering?.title) return { kind: 'answer', title: answering.title }
    // The Continuar card waits for a real reason, and never on the first visit or the first song.
    if (layer < 2) return null
    const toReview = progress ? notebookOf(progress, { review: true }) : []
    if (toReview.length) {
        const first = toReview[0]
        return { kind: 'review', count: Math.min(3, toReview.length), phrase: first.phrase, song: first.title || '' }
    }
    if (progress) {
        const near = recent.find((r) => songLevelOf(progress.plays, songKey(r)) === 'percebi' && readyForDomino(progress.plays, songKey(r), now))
        if (near) return { kind: 'domino', id: near.id, title: near.title }
    }
    // The song of the week only from the habit layer, even if the list is filled later.
    if (weekly && layer >= 3) return { kind: 'weekly', weekly }
    return null
}
