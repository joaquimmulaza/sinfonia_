import { describe, expect, it } from 'vitest'
import { cardOf, historyOf, shortDate } from './challengeHistory'
import { emptyProgress, recordPlay } from './progress'

const data = { title: 'X', artist: 'A', trackId: 7, lyrics: [{ text: 'linha' }] }
const items = [{ type: 'listen', answer: 'beef' }, { type: 'listen', answer: 'mar' }]

describe('Histórico', () => {
    it('keeps each play with its grid and makes the result card again', () => {
        const out = recordPlay(emptyProgress(), { data, items, results: ['first', 'missed'], language: 'English', now: new Date('2026-12-14T12:00:00Z').getTime() })
        expect(out.progress.plays[0]).toMatchObject({ grid: 'fm', trackId: 7 })
        const [entry] = historyOf(out.progress)
        expect(entry).toMatchObject({ title: 'X', correct: 1, total: 2, results: ['first', 'missed'], theirs: null })
        expect(cardOf(entry)).toMatchObject({ big: '1', small: 'de 2', grid: ['first', 'missed'] })
        expect(shortDate(entry.at)).toBe('14 dez')
    })

    it('makes the Encontro card when the friend’s grid was there', () => {
        const out = recordPlay(emptyProgress(), { data, items, results: ['first', 'first'], theirs: ['missed', 'now'], language: 'English' })
        expect(out.progress.plays[0].theirs).toBe('mn')
        const card = cardOf(historyOf(out.progress)[0])
        expect(card).toMatchObject({ big: '1', small: 'de 2 juntos' })
        expect(card.rows).toHaveLength(3)
    })

    it('still lists plays from before the grid was kept', () => {
        const [entry] = historyOf({ plays: [{ at: '2026-12-01', song: 's', title: 'Old', artist: 'B', correct: 6, total: 8, onTime: 0 }] })
        expect(entry.results).toEqual([])
        expect(cardOf(entry)).toMatchObject({ big: '6', small: 'de 8', grid: [] })
    })

    it('lists the first page by default and can open the rest', () => {
        const plays = Array.from({ length: 31 }, (_, i) => ({ at: '2026-12-01', song: `s${i}`, title: `T${i}`, artist: 'B', correct: 6, total: 8, onTime: 0 }))
        expect(historyOf({ plays })).toHaveLength(30)
        expect(historyOf({ plays }, { limit: 31 })).toHaveLength(31)
    })
})
