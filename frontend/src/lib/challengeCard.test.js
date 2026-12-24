import { describe, expect, it } from 'vitest'
import { monthCard } from './challengeCard'

describe('monthCard', () => {
    it('leads with the expressions understood in the month', () => {
        const c = monthCard({ period: 'month', month: '2026-12', songs: 3, languages: 2, expressions: 4, mastered: 9, expression: { phrase: 'Hov', meaning: 'Jay-Z' }, top: { title: 'X', artist: 'A' } })
        expect(c.kicker).toMatch(/^Percebi em /)
        expect(c).toMatchObject({ big: '4', small: 'expressões percebidas', title: 'X' })
        expect(c.lines).toEqual(['3 músicas · 2 línguas', '«Hov»: Jay-Z'])
    })
    it('falls back to mastered words and names the year', () => {
        const c = monthCard({ period: 'year', year: '2026', songs: 1, languages: 1, expressions: 0, mastered: 1, words: ['mar'] })
        expect(c).toMatchObject({ kicker: 'O meu 2026 em versos · Sinfonia', big: '1', small: 'palavra dominada' })
        expect(c.lines).toEqual(['1 música', 'mar'])
    })
})
