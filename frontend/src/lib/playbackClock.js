import { useSyncExternalStore } from 'react'

// Below this the player's own reading is just as likely to be the late one, so nothing is corrected.
export const DRIFT_TOLERANCE = 0.08
// Past this it is a jump (a seek, a stall), not drift.
export const DRIFT_JUMP = 0.5
const SEEK_SETTLE_MS = 1000

// The song's position, kept outside React. Players report it a few times a second; between reports
// it is worked out on every animation frame, so whoever subscribes moves at the screen's pace and
// nothing else renders again.
//   get()  the position right now, for actions
//   peek() the position last told to subscribers, stable while React renders
export function createPlaybackClock({ now = () => performance.now() } = {}) {
    let base = 0
    let stamp = now()
    let running = false
    let rate = 1
    let correction = 0 // drift still to be absorbed, spread over `slew` seconds
    let slew = 0
    let settling = null // { target, until } after a seek the player has not reached yet
    let last = 0
    let frame = 0
    const listeners = new Set()

    const get = () => {
        if (!running) return base
        const elapsed = Math.max(0, (now() - stamp) / 1000)
        return base + elapsed * rate + (slew ? correction * Math.min(1, elapsed / slew) : 0)
    }
    const anchor = (time, drift = 0) => {
        base = time
        stamp = now()
        correction = drift
        // Never slower than half speed: words that are already lit must not go dark again.
        slew = drift ? Math.max(0.3, (Math.abs(drift) * 2) / rate) : 0
    }
    const loop = () => {
        frame = 0
        if (!running || !listeners.size) return
        emit()
        schedule()
    }
    const schedule = () => { if (running && listeners.size && !frame) frame = requestAnimationFrame(loop) }
    const emit = () => {
        const time = get()
        if (time === last) return
        last = time
        listeners.forEach((listener) => listener())
    }

    return {
        get,
        peek: () => last,
        subscribe(listener) {
            listeners.add(listener)
            last = get()
            schedule()
            return () => {
                listeners.delete(listener)
                if (!listeners.size && frame) { cancelAnimationFrame(frame); frame = 0 }
            }
        },
        // The position the player reports, and whether it is really moving.
        sample(time, isRunning) {
            if (settling) {
                if (now() < settling.until && Math.abs(time - settling.target) > 1) return
                settling = null
            }
            if (!isRunning) {
                running = false
                anchor(time)
            } else if (!running) {
                running = true
                anchor(time)
            } else {
                const current = get()
                const drift = time - current
                if (Math.abs(drift) > DRIFT_JUMP) anchor(time)
                else anchor(current, Math.abs(drift) > DRIFT_TOLERANCE ? drift : 0)
            }
            emit()
            schedule()
        },
        // Go to a position. `settle`: hold there until the player has caught up with the jump.
        set(time, { settle = false } = {}) {
            if (settle) {
                running = false
                settling = { target: time, until: now() + SEEK_SETTLE_MS }
            }
            anchor(time)
            emit()
        },
        run(isRunning) {
            const time = get()
            running = isRunning
            anchor(time)
            emit()
            schedule()
        },
        setRate(next) {
            const time = get()
            rate = next > 0 ? next : 1
            anchor(time)
        },
    }
}

// The same clock seen from the lyrics: `offset` seconds of video go by before they start.
export function shiftClock(clock, offset) {
    return {
        get: () => clock.get() - offset,
        peek: () => clock.peek() - offset,
        subscribe: clock.subscribe,
    }
}

// Renders again only when what `select` takes from the clock changes. It must return a primitive.
export function useClockValue(clock, select) {
    const read = () => select(clock.peek())
    return useSyncExternalStore(clock.subscribe, read, read)
}

// Position in steps, for readings that don't need every frame.
export const inSteps = (step) => (time) => Math.round(Math.floor(time / step + 1e-6) * step * 1000) / 1000
