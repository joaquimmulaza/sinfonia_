import { describe, it, expect } from 'vitest'
import { continueFor } from './continueCard'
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
    it('then the song of the week, else nothing', () => {
        expect(continueFor({ progress: emptyProgress(), weekly: { title: 'W' } }).kind).toBe('weekly')
        expect(continueFor({ progress: emptyProgress() })).toBeNull()
    })
})
