import { describe, it, expect } from 'vitest'
import { emptyProgress, levelOf, loadProgress, missedWords, monthSummary, notebookOf, recordPlay, saveProgress, songLevelOf, streakOf, summaryOf, weekIndex } from './progress'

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

describe('song levels and the Caderno', () => {
    const DATA2 = { title: 'Song', artist: 'Artist', lyrics: [{ text: 'Hov did that' }] }
    const items4 = [
        { type: 'listen', answer: 'beef' }, { type: 'listen', answer: 'foul' }, { type: 'listen', answer: 'city' },
        { type: 'meaning', phrase: 'Hov', answer: 'Jay-Z', lineIndex: 0 },
    ]

    it('goes Ouvi, Percebi, then Domino only with a perfect run on another day', () => {
        let out = recordPlay(emptyProgress(), { data: DATA2, items: items4, results: ['first', 'missed', 'missed', 'first'], now: day('2026-12-14') })
        expect(out.song).toEqual({ before: null, after: 'ouvi' })
        out = recordPlay(out.progress, { data: DATA2, items: items4, results: ['first', 'first', 'first', 'first'], now: day('2026-12-14') })
        expect(out.song.after).toBe('percebi') // perfect, but the same day as the only good run
        out = recordPlay(out.progress, { data: DATA2, items: items4, results: ['first', 'second', 'first', 'missed'], now: day('2026-12-15') })
        expect(out.song.after).toBe('percebi') // good again, but not all right
        out = recordPlay(out.progress, { data: DATA2, items: items4, results: ['first', 'second', 'first', 'now'], now: day('2026-12-16') })
        expect(out.song).toEqual({ before: 'percebi', after: 'domino' }) // all right, on a later day
        expect(songLevelOf(out.progress.plays, 'nope|')).toBeNull()
        expect(out.progress.plays[0].playedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    it('does not grant Domino from 23:55 to 00:05, and does after 24 real hours', () => {
        const key = 'song|artist'
        const good = { song: key, at: '2026-12-14', playedAt: '2026-12-14T23:55:00.000Z', correct: 6, total: 8 }
        const tenMin = { song: key, at: '2026-12-15', playedAt: '2026-12-15T00:05:00.000Z', correct: 8, total: 8 }
        const nextDay = { song: key, at: '2026-12-15', playedAt: '2026-12-15T23:55:00.000Z', correct: 8, total: 8 }
        expect(songLevelOf([tenMin, good], key)).toBe('percebi')
        expect(songLevelOf([nextDay, good], key)).toBe('domino')
    })

    it('keeps legacy YYYY-MM-DD plays on calendar days when playedAt is missing', () => {
        const key = 'song|artist'
        const good = { song: key, at: '2026-12-14', correct: 6, total: 8 }
        const sameDay = { song: key, at: '2026-12-14', correct: 8, total: 8 }
        const laterDay = { song: key, at: '2026-12-15', correct: 8, total: 8 }
        expect(songLevelOf([sameDay, good], key)).toBe('percebi')
        expect(songLevelOf([laterDay, good], key)).toBe('domino')
    })

    it('keeps understood expressions with their line, and marks a missed one to review', () => {
        let out = recordPlay(emptyProgress(), { data: DATA2, items: items4, results: ['first', 'first', 'first', 'missed'], language: 'English', now: day('2026-12-14') })
        expect(notebookOf(out.progress)).toEqual([]) // never met right: nothing to keep yet
        out = recordPlay(out.progress, { data: DATA2, items: items4, results: ['first', 'first', 'first', 'first'], language: 'English', now: day('2026-12-15') })
        expect(notebookOf(out.progress)).toMatchObject([{ phrase: 'Hov', meaning: 'Jay-Z', line: 'Hov did that', lang: 'English', toReview: false }])
        out = recordPlay(out.progress, { data: DATA2, items: items4, results: ['first', 'first', 'first', 'missed'], language: 'English', now: day('2026-12-16') })
        expect(notebookOf(out.progress, { review: true })).toHaveLength(1)
        out = recordPlay(out.progress, { data: DATA2, items: items4, results: ['first', 'first', 'first', 'first'], language: 'English', now: day('2026-12-17') })
        expect(notebookOf(out.progress, { review: true })).toHaveLength(0) // right on a second day
        expect(notebookOf(out.progress, { language: 'Spanish' })).toEqual([])
    })
})

describe('Percebeste summary', () => {
    it('counts expressions, languages, the expression of the month and the song played most', () => {
        const D = (t) => ({ title: t, artist: 'A', lyrics: [{ text: 'linha' }] })
        const it2 = [{ type: 'listen', answer: 'beef' }, { type: 'meaning', phrase: 'Hov', answer: 'Jay-Z', lineIndex: 0 }]
        let out = recordPlay(emptyProgress(), { data: D('X'), items: it2, results: ['first', 'first'], language: 'English', now: day('2026-12-14') })
        out = recordPlay(out.progress, { data: D('X'), items: it2, results: ['first', 'first'], language: 'English', now: day('2026-12-15') })
        out = recordPlay(out.progress, { data: D('Y'), items: [{ type: 'listen', answer: 'mar' }], results: ['first'], language: 'Portuguese', now: day('2026-12-16') })
        const m = summaryOf(out.progress, { period: 'month', now: day('2026-12-20') })
        expect(m).toMatchObject({ month: '2026-12', songs: 2, languages: 2, expressions: 1, expression: { phrase: 'Hov', meaning: 'Jay-Z' } })
        expect(m.top.title).toBe('X')
        expect(summaryOf(out.progress, { period: 'year', now: day('2026-12-20') })).toMatchObject({ year: '2026', plays: 3 })
        expect(summaryOf(out.progress, { period: 'month', now: day('2027-01-02') }).plays).toBe(0)
    })
})
