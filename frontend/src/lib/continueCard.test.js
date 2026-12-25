import { describe, it, expect } from 'vitest'
import { continueFor, readyForDomino } from './continueCard'
import { emptyProgress } from './progress'

const song = { id: 's1', title: 'City Lights', artist: 'A' }
const play = (correct, at) => ({ song: 'city lights|a', correct, total: 8, at })

describe('continueFor', () => {
    it('answering a friend comes first', () => {
        expect(continueFor({ answering: { title: 'X' }, weekly: { title: 'W' } })).toEqual({ kind: 'answer', title: 'X' })
    })
    it('then the expressions to review', () => {
        const progress = { ...emptyProgress(), expressions: { a: { phrase: 'spill the tea', meaning: 'm', title: 'City Lights', toReview: true, days: [] } } }
        const c = continueFor({ progress, recent: [song] })
        expect(c.kind).toBe('review')
        expect(c.phrase).toBe('spill the tea')
    })
    it('then a song one challenge away from Domino', () => {
        const progress = { ...emptyProgress(), plays: [play(6, '2026-12-20')] }
        expect(continueFor({ progress, recent: [song] })).toEqual({ kind: 'domino', id: 's1', title: 'City Lights' })
    })
    it('waits 24 real hours after the last good play before the Domino nudge', () => {
        const now = Date.parse('2026-12-24T21:00:00Z')
        const at = (iso) => ({ song: 'city lights|a', correct: 7, total: 8, at: iso.slice(0, 10), playedAt: iso })
        expect(readyForDomino([at('2026-12-24T00:05:00Z')], 'city lights|a', now)).toBe(false)
        expect(readyForDomino([at('2026-12-23T20:00:00Z')], 'city lights|a', now)).toBe(true)
        // An old play with only the day counts once the day has changed.
        expect(readyForDomino([play(6, '2026-12-24')], 'city lights|a', now)).toBe(false)
        expect(readyForDomino([play(6, '2026-12-23')], 'city lights|a', now)).toBe(true)
        const progress = { ...emptyProgress(), plays: [at('2026-12-24T20:00:00Z')] }
        expect(continueFor({ progress, recent: [song], now })).toBeNull()
    })
    it('then the song of the week, else nothing', () => {
        expect(continueFor({ progress: emptyProgress(), weekly: { title: 'W' } }).kind).toBe('weekly')
        expect(continueFor({ progress: emptyProgress() })).toBeNull()
    })
})
