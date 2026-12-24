// The one «Continuar» card on the start screen (proposal B). It shows only the first thing that
// applies, in this order: answering a friend, reviewing what was missed, a song one challenge away
// from Domino, the song of the week. One choice instead of several (Iyengar and Lepper, 2000);
// closeness to a goal moves people (Kivetz et al., 2006). Nothing here pulses or counts days.
import { notebookOf, songKey, songLevelOf } from './progress'

export function continueFor({ answering = null, progress = null, recent = [], weekly = null } = {}) {
    if (answering?.title) return { kind: 'answer', title: answering.title }
    const toReview = progress ? notebookOf(progress, { review: true }) : []
    if (toReview.length) {
        const first = toReview[0]
        return { kind: 'review', count: Math.min(3, toReview.length), phrase: first.phrase, song: first.title || '' }
    }
    if (progress) {
        const near = recent.find((r) => songLevelOf(progress.plays, songKey(r)) === 'percebi')
        if (near) return { kind: 'domino', id: near.id, title: near.title }
    }
    if (weekly) return { kind: 'weekly', weekly }
    return null
}
