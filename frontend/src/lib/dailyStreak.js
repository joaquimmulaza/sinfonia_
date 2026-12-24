// Consecutive local days with at least one finished challenge. Same day does not add twice;
// a skipped day starts again at 1. Dates are the device's own calendar, not UTC.

import { dayId } from './progress'

export const DAILY_STREAK_KEY = 'sinfonia:desafio:diario'

const empty = () => ({ lastDay: '', streak: 0 })

export function previousDayId(now = Date.now()) {
    const d = new Date(now)
    d.setDate(d.getDate() - 1)
    return dayId(d)
}

export function loadDailyStreak(storage = globalThis.localStorage) {
    try {
        const raw = JSON.parse(storage?.getItem(DAILY_STREAK_KEY) || 'null')
        if (!raw || typeof raw !== 'object') return empty()
        const streak = Number.isInteger(raw.streak) && raw.streak > 0 ? raw.streak : 0
        const lastDay = typeof raw.lastDay === 'string' ? raw.lastDay : ''
        return { lastDay, streak }
    } catch {
        return empty()
    }
}

export function saveDailyStreak(value, storage = globalThis.localStorage) {
    try { storage?.setItem(DAILY_STREAK_KEY, JSON.stringify(value)) } catch { /* full or blocked */ }
}

// What the result screen should show today: the stored streak if it is still alive, otherwise 0.
export function currentDailyStreak(now = Date.now(), storage = globalThis.localStorage) {
    const stored = loadDailyStreak(storage)
    const today = dayId(now)
    if (!stored.lastDay || stored.streak <= 0) return { ...empty(), alive: false }
    if (stored.lastDay === today || stored.lastDay === previousDayId(now)) {
        return { ...stored, alive: true }
    }
    return { lastDay: stored.lastDay, streak: 0, alive: false }
}

// One finished challenge. Returns the streak after recording today.
export function recordDailyStreak(now = Date.now(), storage = globalThis.localStorage) {
    const today = dayId(now)
    const stored = loadDailyStreak(storage)
    if (stored.lastDay === today && stored.streak > 0) {
        return { lastDay: today, streak: stored.streak, alive: true, increased: false }
    }
    const streak = stored.lastDay === previousDayId(now) && stored.streak > 0 ? stored.streak + 1 : 1
    const next = { lastDay: today, streak }
    saveDailyStreak(next, storage)
    return { ...next, alive: true, increased: true }
}
