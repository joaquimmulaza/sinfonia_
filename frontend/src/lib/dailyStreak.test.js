import { describe, expect, it } from 'vitest'
import { currentDailyStreak, loadDailyStreak, recordDailyStreak } from './dailyStreak'

const memory = () => {
    const store = new Map()
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)) },
    }
}

const day = (s) => new Date(`${s}T12:00:00`).getTime()

describe('daily streak', () => {
    it('starts at 1, grows on the next local day, and does not double on the same day', () => {
        const storage = memory()
        expect(recordDailyStreak(day('2026-12-14'), storage)).toMatchObject({ streak: 1, increased: true })
        expect(recordDailyStreak(day('2026-12-14'), storage)).toMatchObject({ streak: 1, increased: false })
        expect(recordDailyStreak(day('2026-12-15'), storage)).toMatchObject({ streak: 2, increased: true })
        expect(loadDailyStreak(storage)).toEqual({ lastDay: '2026-12-15', streak: 2 })
    })

    it('resets after a skipped day and reports a broken streak as zero', () => {
        const storage = memory()
        recordDailyStreak(day('2026-12-14'), storage)
        recordDailyStreak(day('2026-12-15'), storage)
        expect(currentDailyStreak(day('2026-12-17'), storage)).toMatchObject({ streak: 0, alive: false })
        expect(recordDailyStreak(day('2026-12-17'), storage)).toMatchObject({ streak: 1 })
    })
})
