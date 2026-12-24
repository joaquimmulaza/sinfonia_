import { useSyncExternalStore } from 'react'

// Below this the player's own reading is just as likely to be the late one, so nothing is corrected.
export const DRIFT_TOLERANCE = 0.04
// Past this it is a real jump (someone moved the video), not drift.
export const DRIFT_JUMP = 1.5
// How far the position may be from the player when it stops or starts and still stay where it is.
export const DRIFT_HOLD = 0.5
// The most the clock speeds up or slows down to meet the player: too little to see in the lyrics,
// and never backwards, so words that are already lit don't go dark again.
export const MAX_NUDGE = 0.35
// Seconds for a small drift to be absorbed, more or less.
const NUDGE_SECONDS = 1.25
// A reading reaches us late, by a different amount each time, and never early. So the one that is
// furthest ahead in this time is the one to believe; following each of them would make the words waver.
const READINGS_MS = 1500
const SEEK_SETTLE_MS = 1000
const SEEK_SETTLE_STOPPED_MS = 4000
const SEEK_REACHED = 0.35

// The song's position, kept outside React. Players report it a few times a second; between reports
// subscribers are told about every 16 ms, so the line and the clock stay in step and nothing else
// renders again. The tick is a timer, not requestAnimationFrame: in Chrome a frame callback makes
// every running transform animation recalculate style, even when the yellow is already on the GPU.
//   get()  the position right now, for actions
//   peek() the position last told to subscribers, stable while React renders
export function createPlaybackClock({ now = () => performance.now() } = {}) {
    let base = 0
    let stamp = now()
    let running = false
    let rate = 1
    let drift = 0 // how far the player is ahead of us, absorbed by a small change of speed
    let readings = [] // { at, lead } while running: how far ahead of a steady clock each one was
    let settling = null // { target, at } after a seek the player has not reached yet
    let last = 0
    let frame = 0
    const listeners = new Set()

    const elapsed = () => Math.max(0, (now() - stamp) / 1000)
    const absorbed = (seconds) => {
        const speed = Math.min(Math.abs(drift) / NUDGE_SECONDS, MAX_NUDGE * rate)
        return Math.sign(drift) * Math.min(Math.abs(drift), speed * seconds)
    }
    const get = () => (running ? base + elapsed() * rate + absorbed(elapsed()) : base)
    const anchor = (time, left = 0) => {
        base = time
        stamp = now()
        drift = Math.abs(left) > DRIFT_TOLERANCE ? left : 0
    }
    const loop = () => {
        frame = 0
        if (!running || !listeners.size) return
        emit()
        schedule()
    }
    // 16 ms is one frame at 60 Hz. The sweep itself is a compositor animation and does not wait for this tick.
    const schedule = () => { if (running && listeners.size && !frame) frame = setTimeout(loop, 16) }
    const emit = () => {
        const time = get()
        if (time === last) return
        last = time
        listeners.forEach((listener) => listener())
    }
    // Still on the way to where a seek asked for?
    const seeking = (time, isRunning) => {
        if (!settling) return false
        const waited = now() - settling.at
        const past = time - settling.target
        const reached = past >= -SEEK_REACHED && past <= SEEK_REACHED + waited / 1000
        if (!reached && waited < (isRunning ? SEEK_SETTLE_MS : SEEK_SETTLE_STOPPED_MS)) return true
        settling = null
        if (reached && past > 0) anchor(time)
        return false
    }

    return {
        get,
        peek: () => last,
        isRunning: () => running,
        getRate: () => rate,
        subscribe(listener) {
            listeners.add(listener)
            last = get()
            schedule()
            return () => {
                listeners.delete(listener)
                if (!listeners.size && frame) { clearTimeout(frame); frame = 0 }
            }
        },
        // The position the player reports, and whether it is really moving.
        sample(time, isRunning) {
            if (seeking(time, isRunning)) return
            const current = get()
            const gap = time - current
            const steady = (now() / 1000) * rate
            if (!running || !isRunning || Math.abs(gap) > DRIFT_JUMP) readings = []
            if (isRunning) readings = [...readings.filter((r) => now() - r.at < READINGS_MS), { at: now(), lead: time - steady }]
            if (running && isRunning) {
                if (Math.abs(gap) > DRIFT_JUMP) anchor(time)
                else anchor(current, Math.max(...readings.map((r) => r.lead)) + steady - current)
            } else if (Math.abs(gap) > DRIFT_HOLD) {
                anchor(time)
            } else {
                // Stopping or starting: stay put, and meet the player once it moves.
                anchor(current, gap)
            }
            running = isRunning
            emit()
            schedule()
        },
        // Go to a position. `settle`: hold there until the player has caught up with the jump.
        set(time, { settle = false } = {}) {
            settling = settle ? { target: time, at: now() } : null
            readings = []
            if (settle) running = false
            anchor(time)
            emit()
        },
        run(isRunning) {
            const time = get()
            running = isRunning
            readings = []
            anchor(time)
            emit()
            schedule()
        },
        setRate(next) {
            const left = drift - (running ? absorbed(elapsed()) : 0)
            const time = get()
            readings = []
            rate = next > 0 ? next : 1
            anchor(time, left)
        },
    }
}

// YouTube updates its position in bursts, so a poll often reads the same number twice, and it says
// "playing" for a moment before the sound really starts. Turns each poll into something the clock can
// use: null for a repeated number, and not running once it has stood still for STALL_MS.
export const STALL_MS = 600
export function createPollReader({ now = () => performance.now() } = {}) {
    let seen = null
    let movedAt = -Infinity
    return (time, playing) => {
        const moved = time !== seen
        if (moved) { movedAt = seen === null ? -Infinity : now(); seen = time }
        if (!playing) { movedAt = -Infinity; return { time, running: false } }
        if (moved && movedAt > -Infinity) return { time, running: true }
        return now() - movedAt < STALL_MS ? null : { time, running: false }
    }
}

// The same clock seen from the lyrics: `offset` seconds of video go by before they start.
export function shiftClock(clock, offset) {
    return {
        get: () => clock.get() - offset,
        peek: () => clock.peek() - offset,
        subscribe: clock.subscribe,
        isRunning: () => clock.isRunning?.() ?? false,
        getRate: () => clock.getRate?.() ?? 1,
    }
}

// Renders again only when what `select` takes from the clock changes. It must return a primitive.
export function useClockValue(clock, select) {
    const read = () => select(clock.peek())
    return useSyncExternalStore(clock.subscribe, read, read)
}
