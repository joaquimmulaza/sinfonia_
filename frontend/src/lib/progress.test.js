import { describe, it, expect } from 'vitest'
import { emptyProgress, levelOf, loadProgress, missedWords, monthSummary, recordPlay, saveProgress, streakOf, weekIndex } from './progress'

const DATA = { title: 'Song', artist: 'Artist' }
const items = [
    { type: 'listen', answer: 'beef' }, { type: 'listen', answer: 'foul' }, { type: 'meaning', phrase: 'Hov', answer: 'Jay-Z' },
]
const day = (s) => new Date(`${s}T12:00:00`).getTime()

describe('progress', () => {
    it('counts weeks in a row, forgives one empty week, not two', () => {
        const now = day('2026-12-14')
        const w = weekIndex(now)
        expect(streakOf([w, w - 1, w - 2], now).weeks).toBe(3)
        expect(streakOf([w - 1, w - 2], now).weeks).toBe(2) // this week not played yet: still alive
        expect(streakOf([w, w - 2, w - 3], now)).toMatchObject({ weeks: 3, freeWeekUsed: true })
        expect(streakOf([w, w - 3, w - 4], now).weeks).toBe(1)
        expect(streakOf([w - 3], now).weeks).toBe(0)
    })

    it('masters a word only when it is right on two different days', () => {
        let p = emptyProgress()
        let out = recordPlay(p, { data: DATA, items, results: ['first', 'missed', 'first'], now: day('2026-12-14') })
        expect(out.newlyMastered).toEqual([])
        expect(levelOf(out.progress.words)).toMatchObject({ mastered: 0, onTheWay: 1 })
        out = recordPlay(out.progress, { data: DATA, items, results: ['now', 'first', 'first'], now: day('2026-12-14') })
        expect(out.newlyMastered).toEqual([]) // same day again
        out = recordPlay(out.progress, { data: DATA, items, results: ['now', 'missed', 'first'], now: day('2026-12-16') })
        expect(out.newlyMastered).toEqual(['beef'])
        expect(missedWords(out.progress)).toEqual(['foul'])
    })

    it('keeps the best score per song and gives each badge once', () => {
        const all = Array(8).fill({ type: 'listen', answer: 'word' }).map((x, i) => ({ ...x, answer: `word${i}` }))
        let out = recordPlay(emptyProgress(), { data: DATA, items: all, results: Array(8).fill('now'), source: 'friend', now: day('2026-12-14') })
        expect(out.earned).toEqual(expect.arrayContaining(['first', 'perfect', 'onTime5', 'friend']))
        expect(out.isBest).toBe(true)
        out = recordPlay(out.progress, { data: DATA, items: all, results: Array(8).fill('missed'), now: day('2026-12-14') })
        expect(out.earned).toEqual([])
        expect(out.isBest).toBe(false)
        expect(out.prevBest.correct).toBe(8)
    })

    it('counts words right once as half, toward the next level', () => {
        const words = { a: { days: ['2026-12-01', '2026-12-02'] }, b: { days: ['2026-12-01'] }, c: { days: ['2026-12-01'] } }
        expect(levelOf(words)).toMatchObject({ level: 1, mastered: 1, onTheWay: 2, points: 2, toGo: 3 })
    })

    it('sums up the month', () => {
        const out = recordPlay(emptyProgress(), { data: DATA, items, results: ['first', 'missed', 'first'], now: day('2026-12-14') })
        expect(monthSummary(out.progress, day('2026-12-20'))).toMatchObject({ month: '2026-12', plays: 1, songs: 1, rate: 67 })
    })

    it('survives a storage that fails', () => {
        const broken = { getItem: () => { throw new Error('no') }, setItem: () => { throw new Error('no') } }
        expect(loadProgress(broken)).toEqual(emptyProgress())
        expect(() => saveProgress(emptyProgress(), broken)).not.toThrow()
    })
})
