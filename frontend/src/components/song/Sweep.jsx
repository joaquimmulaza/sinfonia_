import React, { useLayoutEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { lineProgress, tokenFill, tokenSpan } from '@/lib/karaoke'

// A clock step this far from real time is a seek, not ordinary playback.
const SEEK_SECONDS = 0.2

const readingDir = (root) => {
    const named = root.closest('[dir]')
    return (named?.getAttribute('dir') || document.documentElement.getAttribute('dir') || 'ltr').toLowerCase()
}

// The words of a line, each with its yellow copy on top (see .karaoke-word in index.css). The copy is
// CSS content of a hidden element, so the line is still read, copied and wrapped as one text.
export function SweepTokens({ tokens = [] }) {
    return tokens.map((token, i) => (token.space ? token.text : (
        <span key={i} className="karaoke-word">
            {token.text}
            <span aria-hidden="true" className="karaoke-sweep"><span className="karaoke-lit" data-text={token.text} /></span>
        </span>
    )))
}

const fillOf = (token, time, timing, total, reduce) => {
    let fill = tokenFill(token, lineProgress(time, timing) * total)
    if (reduce) fill = Math.ceil(fill)
    return fill
}

const writeFill = (windowEl, fill, side) => {
    const away = side * (1 - fill) * 100
    windowEl.style.transform = `translate3d(${away.toFixed(3)}%, 0, 0)`
    windowEl.firstElementChild.style.transform = `translate3d(${(-away).toFixed(3)}%, 0, 0)`
}

// Moves the yellow through the words inside the returned ref as the line is sung.
// Each word owns a pair of compositor animations that stay paused until that word starts.
// Delayed animations left running still recalculate style in Chromium, so a timer starts
// only the word being sung. The clock is watched for pause, rate and seek, never to paint.
// With reduced motion the words light up whole. jsdom has no Element.animate, so tests keep
// reading the inline transforms.
export function useSweep({ parts, total, timing, clock, started = true }) {
    const reduce = useReducedMotion()
    const ref = useRef(null)
    useLayoutEffect(() => {
        const root = ref.current
        const tokens = parts.flatMap((p) => p.tokens).filter((t) => !t.space)
        const windows = [...root.querySelectorAll('.karaoke-sweep')]
        const side = readingDir(root) === 'rtl' ? 1 : -1
        const animated = !reduce && windows.length > 0 && typeof windows[0].animate === 'function'

        if (!animated) {
            const painted = []
            const paint = () => {
                const time = started ? clock.peek() : -Infinity
                tokens.forEach((token, i) => {
                    const fill = started ? fillOf(token, time, timing, total, reduce) : 0
                    if (fill === painted[i] || !windows[i]) return
                    painted[i] = fill
                    writeFill(windows[i], fill, side)
                })
            }
            const stop = clock.subscribe(paint)
            paint()
            return stop
        }

        const tracks = tokens.map((token, i) => {
            const span = tokenSpan(token, total, timing)
            const duration = Math.max(1, (span.end - span.start) * 1000)
            const frames = (from, to) => [{ transform: `translate3d(${from}%, 0, 0)` }, { transform: `translate3d(${to}%, 0, 0)` }]
            const options = { duration, fill: 'both', easing: 'linear' }
            const windowAnim = windows[i].animate(frames(side * 100, 0), options)
            const litAnim = windows[i].firstElementChild.animate(frames(-side * 100, 0), options)
            windowAnim.pause()
            litAnim.pause()
            return { span, duration, windowAnim, litAnim }
        })

        const eachAnim = (fn) => {
            tracks.forEach((track) => {
                fn(track.windowAnim)
                fn(track.litAnim)
            })
        }
        const setRate = (rate) => eachAnim((anim) => { anim.playbackRate = rate })
        const localMs = (track, time) => {
            if (!Number.isFinite(time) || time <= track.span.start) return 0
            if (time >= track.span.end) return track.duration
            return ((time - track.span.start) / (track.span.end - track.span.start)) * track.duration
        }
        const placeTrack = (track, time, running, rate) => {
            const pair = [track.windowAnim, track.litAnim]
            pair.forEach((anim) => {
                anim.pause()
                anim.currentTime = localMs(track, time)
                anim.playbackRate = rate
            })
            if (running && Number.isFinite(time) && time >= track.span.start && time < track.span.end) {
                pair.forEach((anim) => anim.play())
            }
        }

        let timers = []
        let lastTime = null
        let lastWall = 0
        let playing = false
        let lastRate = 1
        const clearTimers = () => {
            timers.forEach((id) => clearTimeout(id))
            timers = []
        }
        const schedule = (time, rate) => {
            clearTimers()
            const arm = (track, at, start) => {
                const wait = Math.max(0, ((at - time) / rate) * 1000)
                timers.push(setTimeout(() => {
                    if (start && !clock.isRunning?.()) return
                    const now = clock.peek()
                    const nextRate = clock.getRate?.() || 1
                    // A timer can fire a few milliseconds early. Wait for the clock instead of
                    // leaving the word paused at the start, or cutting the fill short.
                    if (now + 0.012 < at) {
                        time = now
                        rate = nextRate
                        arm(track, at, start)
                        return
                    }
                    if (start) {
                        const pair = [track.windowAnim, track.litAnim]
                        pair.forEach((anim) => {
                            anim.playbackRate = nextRate
                            anim.play()
                        })
                    } else {
                        placeTrack(track, Math.max(now, track.span.end), false, nextRate)
                    }
                }, wait))
            }
            tracks.forEach((track) => {
                if (time < track.span.start) arm(track, track.span.start, true)
                if (time < track.span.end) arm(track, track.span.end, false)
            })
        }
        const applyAll = (time, running, rate) => {
            tracks.forEach((track) => placeTrack(track, time, running, rate))
        }

        const sync = () => {
            const time = started ? clock.peek() : -Infinity
            const running = started && Boolean(clock.isRunning?.()) && Number.isFinite(time)
            const rate = clock.getRate?.() || 1
            const wall = performance.now()
            const expected = lastTime == null ? time : lastTime + (playing ? ((wall - lastWall) / 1000) * lastRate : 0)
            const jumped = lastTime != null && Math.abs(time - expected) > SEEK_SECONDS
            const rateChanged = rate !== lastRate
            lastTime = time
            lastWall = wall
            if (rateChanged) {
                setRate(rate)
                lastRate = rate
            }
            if (!running) {
                clearTimers()
                applyAll(time, false, rate)
                playing = false
                return
            }
            if (!playing || jumped || rateChanged) {
                applyAll(time, true, rate)
                schedule(time, rate)
                playing = true
            }
        }
        const stop = clock.subscribe(sync)
        sync()
        return () => {
            stop()
            clearTimers()
            eachAnim((anim) => anim.cancel())
        }
    }, [parts, total, timing, clock, started, reduce])
    return ref
}
