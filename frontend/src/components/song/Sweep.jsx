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
// Each word is a pair of compositor animations, scheduled once for the whole line. Playback then
// only starts, pauses or seeks that shared timeline: words no longer start and stop one by one.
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

        const origin = timing.start
        const tracks = tokens.map((token, i) => {
            const span = tokenSpan(token, total, timing)
            const duration = Math.max(1, (span.end - span.start) * 1000)
            const delay = Math.max(0, (span.start - origin) * 1000)
            const frames = (from, to) => [{ transform: `translate3d(${from}%, 0, 0)` }, { transform: `translate3d(${to}%, 0, 0)` }]
            const options = { duration, delay, fill: 'both', easing: 'linear' }
            const windowAnim = windows[i].animate(frames(side * 100, 0), options)
            const litAnim = windows[i].firstElementChild.animate(frames(-side * 100, 0), options)
            windowAnim.pause()
            litAnim.pause()
            return { windowAnim, litAnim }
        })

        const eachAnim = (fn) => {
            tracks.forEach((track) => {
                fn(track.windowAnim)
                fn(track.litAnim)
            })
        }
        const timeMs = (time) => (!Number.isFinite(time) ? 0 : Math.max(0, (time - origin) * 1000))
        const applyTime = (time) => eachAnim((anim) => { anim.currentTime = timeMs(time) })
        const setRate = (rate) => eachAnim((anim) => { anim.playbackRate = rate })
        const setRunning = (on) => eachAnim((anim) => { if (on) anim.play(); else anim.pause() })

        let lastTime = null
        let lastWall = 0
        let playing = false
        let lastRate = 1
        const sync = () => {
            const time = started ? clock.peek() : -Infinity
            const running = started && Boolean(clock.isRunning?.()) && Number.isFinite(time)
            const rate = clock.getRate?.() || 1
            const wall = performance.now()
            const expected = lastTime == null ? time : lastTime + (playing ? ((wall - lastWall) / 1000) * lastRate : 0)
            const jumped = lastTime != null && Math.abs(time - expected) > SEEK_SECONDS
            lastTime = time
            lastWall = wall
            if (rate !== lastRate) {
                setRate(rate)
                lastRate = rate
            }
            if (!running) {
                if (playing || jumped || lastTime === time) applyTime(time)
                if (playing) setRunning(false)
                playing = false
                return
            }
            if (!playing || jumped) {
                applyTime(time)
                setRunning(true)
                playing = true
            }
        }
        const stop = clock.subscribe(sync)
        sync()
        return () => {
            stop()
            eachAnim((anim) => anim.cancel())
        }
    }, [parts, total, timing, clock, started, reduce])
    return ref
}
