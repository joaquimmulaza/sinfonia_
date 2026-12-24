import { describe, expect, it } from 'vitest'
import { countdownAt, formatShift, karaokeParts, lineProgress, lineTiming, timeAtProgress, tokenFill, tokenSpan } from './karaoke'

const words = ({ parts }) => parts.flatMap((p) => p.tokens).filter((t) => !t.space)

describe('karaokeParts', () => {
    it('gives a line the same words with or without an expression', () => {
        const text = "Alukenn n'golafua mona"
        const plain = karaokeParts(text)
        const marked = karaokeParts(text, [{ phrase: "Alukenn n'golafua" }])
        expect(words(marked)).toEqual(words(plain))
        expect(marked.total).toBe(plain.total)
        expect(marked.parts[0].expression).toBeTruthy()
        expect(marked.parts.flatMap((p) => p.tokens).map((t) => t.text).join('')).toBe(text)
    })

    it('fills one word after another, part by part', () => {
        const [a, b] = words(karaokeParts('mona muene'))
        expect([tokenFill(a, 2), tokenFill(b, 2)]).toEqual([0.5, 0])
        expect([tokenFill(a, 6.5), tokenFill(b, 6.5)]).toEqual([1, 0.5])
    })

    it('copes with an empty line', () => {
        expect(karaokeParts('')).toEqual({ parts: [], total: 0 })
    })
})

describe('lineTiming and lineProgress', () => {
    const line = (chars, more) => ({ text: 'a'.repeat(chars), ...more })

    it('spreads a line over the time until the next one', () => {
        const timing = lineTiming(line(30), 10, 14)
        expect(lineProgress(9, timing)).toBe(0)
        expect(lineProgress(11.84, timing)).toBeCloseTo(0.5)
        expect(lineProgress(13.9, timing)).toBe(1)
    })

    it('does not stretch a short line over a long pause, nor cut a long one at 8 s', () => {
        expect(lineTiming(line(15), 0, 30).end).toBeCloseTo(6)
        expect(lineTiming(line(60), 0, 14).end).toBeCloseTo(12.88)
        expect(lineTiming(line(20), 5).end).toBeCloseTo(9)
    })

    it('uses the time of each word when the lyrics have it', () => {
        const timing = lineTiming({ text: 'ab cd', words: [
            { word: 'ab', start_time: '0:01.0', end_time: '0:01.5' },
            { word: 'cd', start_time: '0:03.0', end_time: '0:04.0' },
        ] }, 1, 10)
        expect(lineProgress(1.25, timing)).toBeCloseTo(0.25)
        expect(lineProgress(2.5, timing)).toBeCloseTo(0.5) // nothing sung between the two
        expect(lineProgress(3.5, timing)).toBeCloseTo(0.75)
        expect(lineProgress(4, timing)).toBe(1)
    })

    it('goes back to the line times when a word has none', () => {
        expect(lineTiming({ text: 'ab', words: [{ word: 'ab', start_time: '' }] }, 0, 4).marks).toBeNull()
    })

    it('turns a sung share back into the song time, including a pause between words', () => {
        const timing = lineTiming({ text: 'ab cd', words: [
            { word: 'ab', start_time: '0:01.0', end_time: '0:01.5' },
            { word: 'cd', start_time: '0:03.0', end_time: '0:04.0' },
        ] }, 1, 10)
        expect(timeAtProgress(0.25, timing)).toBeCloseTo(1.25)
        expect(timeAtProgress(0.5, timing)).toBeCloseTo(1.5)
        expect(timeAtProgress(0.75, timing)).toBeCloseTo(3.5)
        const [ab] = karaokeParts('ab cd').parts.flatMap((p) => p.tokens).filter((t) => !t.space)
        expect(tokenSpan(ab, 4, timing).start).toBeCloseTo(1)
        expect(tokenSpan(ab, 4, timing).end).toBeCloseTo(1.5)
    })
})

describe('countdownAt', () => {
    it('waits, then counts the last three seconds', () => {
        const span = { start: 10, sungAt: 15, next: 30 }
        expect([12, 16, 26.9, 27, 28.5, 29.5, 30].map((t) => countdownAt(t, span))).toEqual([null, 0, 0, 1, 2, 3, null])
    })
    it('counts into the first line, also with a clock below zero', () => {
        expect([-8, 0.5, 2.5].map((t) => countdownAt(t, { next: 3 }))).toEqual([0, 1, 3])
    })
    it('stays out of the way between close lines and after the last one', () => {
        expect(countdownAt(13, { start: 10, sungAt: 12, next: 14 })).toBeNull()
        expect(countdownAt(13, { start: 10, sungAt: 12 })).toBeNull()
    })
})

describe('formatShift', () => {
    it.each([[0.75, '+0,75 s'], [-1, '−1,0 s'], [-12.401, '−12,4 s'], [0, ''], [0.001, '']])('%s -> %s', (n, text) => {
        expect(formatShift(n)).toBe(text)
    })
})
