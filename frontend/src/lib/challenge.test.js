import { describe, it, expect } from 'vitest'
import { buildChallenge, decodeChallenge, encodeChallenge, gridText, isRight, lineWords, normalize, pickListenItems, pickMeaningItems, resultFor, summarize } from './challenge'

const LINES = [
    'Intro sounds here tonight', 'I want all of the beef, I am not vegan', 'Call me Baby Hov, I control the rock',
    "I'ma shoot by myself, like a technical foul", 'Started from the bottom with nothing', 'Money coming quickly through the door',
    'Never ever sleeping when the city calls', 'Diamonds dancing brightly on my wrist', 'Everybody watching while the engine roars',
    'Remember every promise that we made',
]
const DATA = {
    title: 'Sum 2 Prove', artist: 'Lil Baby',
    lyrics: LINES.map((text, i) => ({ time: `0:${String(i * 6).padStart(2, '0')}.00`, text })),
    translation: LINES.map((_, i) => ({ text: `tradução ${i}` })),
    expressions: [
        { line_index: 1, phrase: 'beef', explanation: 'Conflito ou rivalidade. Trocadilho com carne.' },
        { line_index: 2, phrase: 'Hov', explanation: 'Alcunha de Jay-Z.' },
        { line_index: 3, phrase: 'technical foul', explanation: 'Falta técnica do basquete.' },
    ],
}

describe('challenge questions', () => {
    it('normalizes case, accents and punctuation', () => {
        expect(normalize("  Coração, I'ma! ")).toBe('coracao ima')
        expect(isRight({ answer: 'foul' }, 'FOUL.')).toBe(true)
    })

    it('keeps punctuation out of the word', () => {
        expect(lineWords('beef, I am')[0]).toEqual({ raw: 'beef,', before: '', word: 'beef', after: ',' })
    })

    it('is the same for the same seed, and different for another', () => {
        const a = buildChallenge(DATA, { seed: 7 })
        expect(buildChallenge(DATA, { seed: 7 })).toEqual(a)
        expect(a).toHaveLength(8)
        const b = buildChallenge(DATA, { seed: 8 })
        expect(b.map((q) => q.answer)).not.toEqual(a.map((q) => q.answer))
    })

    it('asks one word per line, never repeats a word, skips the first seconds and offers four options', () => {
        const items = pickListenItems(DATA, { seed: 3, count: 5 })
        expect(new Set(items.map((q) => q.lineIndex)).size).toBe(items.length)
        expect(new Set(items.map((q) => normalize(q.answer))).size).toBe(items.length)
        items.forEach((q) => {
            expect(q.start).toBeGreaterThanOrEqual(8)
            expect(q.options).toHaveLength(4)
            expect(q.options).toContain(q.answer)
            expect(q.answer.length).toBeGreaterThanOrEqual(4)
            expect(q.sungAt).toBeGreaterThanOrEqual(q.start)
            expect(q.sungAt).toBeLessThanOrEqual(q.end)
        })
    })

    it('puts the explained expressions and the missed words first', () => {
        // "beef" is sung in the first seconds, so the explained word asked is from "technical foul".
        const items = pickListenItems(DATA, { seed: 3, count: 2, missed: ['Diamonds'] })
        expect(items.map((q) => q.answer)).toContain('Diamonds')
        expect(items.some((q) => ['technical', 'foul'].includes(q.answer))).toBe(true)
        const more = pickListenItems({ ...DATA, expressions: [] }, { seed: 3, count: 1, missed: ['Diamonds'] })
        expect(more[0].answer).toBe('Diamonds')
    })

    it('reads the lines without times when there is no sound', () => {
        const items = pickListenItems({ ...DATA, lyrics: LINES.map((text) => ({ text })) }, { seed: 1, timed: false })
        expect(items.length).toBe(5)
        expect(items[0].start).toBeNull()
    })

    it('asks about meanings only with three explained expressions or more', () => {
        const meaning = pickMeaningItems(DATA, { seed: 2 })
        expect(meaning).toHaveLength(3)
        meaning.forEach((q) => { expect(q.options).toHaveLength(3); expect(q.options).toContain(q.answer) })
        expect(meaning.find((q) => q.phrase === 'beef').answer).toBe('Conflito ou rivalidade.')
        expect(pickMeaningItems({ ...DATA, expressions: DATA.expressions.slice(0, 2) })).toEqual([])
        expect(buildChallenge({ ...DATA, expressions: [] }, { seed: 2 }).every((q) => q.type === 'listen')).toBe(true)
    })

    it('marks "na hora" only for a first answer before the word is sung', () => {
        const item = { type: 'listen', sungAt: 20 }
        expect(resultFor({ right: true, tries: 1, answeredAt: 19, item })).toBe('now')
        expect(resultFor({ right: true, tries: 1, answeredAt: 21, item })).toBe('first')
        expect(resultFor({ right: true, tries: 2, answeredAt: 10, item })).toBe('second')
        expect(resultFor({ right: false, tries: 2, answeredAt: 10, item })).toBe('missed')
        expect(summarize(['now', 'first', 'second', 'missed'])).toEqual({ correct: 3, total: 4, onTime: 1 })
        expect(gridText(['now', 'second', 'missed'])).toBe('🟨🟦⬜')
    })
})

describe('challenge links', () => {
    it('round-trips the song, seed and score to beat', () => {
        const code = encodeChallenge({ trackId: 42, language: 'Portuguese', seed: 99, correct: 7, total: 8, onTime: 3, title: 'Canção ção', artist: 'Lil Baby' })
        expect(code).not.toMatch(/[+/=]/)
        expect(decodeChallenge(code)).toEqual({ trackId: '42', language: 'Portuguese', seed: 99, correct: 7, total: 8, onTime: 3, title: 'Canção ção', artist: 'Lil Baby' })
    })

    it('refuses broken or odd links', () => {
        expect(decodeChallenge('nonsense')).toBeNull()
        expect(decodeChallenge('')).toBeNull()
        const bad = encodeChallenge({ trackId: '../x', language: 'Portuguese', seed: 1 })
        expect(decodeChallenge(bad)).toBeNull()
    })
})
