import React, { useLayoutEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { lineProgress, tokenFill, tokenSpan } from '@/lib/karaoke'

// A clock step this far from real time is a seek, not ordinary playback.
const SEEK_SECONDS = 0.2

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
// Each word is a pair of compositor animations, started when that word begins. The clock is read
// every frame, but animations are touched only when a word starts, pauses or is sought.
// With reduced motion the words light up whole. jsdom has no Element.animate, so tests keep
// reading the inline transforms.
export function useSweep({ parts, total, timing, clock, started = true }) {
    const reduce = useReducedMotion()
    const ref = useRef(null)
    useLayoutEffect(() => {
        const root = ref.current
        const tokens = parts.flatMap((p) => p.tokens).filter((t) => !t.space)
        const windows = [...root.querySelectorAll('.karaoke-sweep')]
        const side = getComputedStyle(root).direction === 'rtl' ? 1 : -1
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
            const windowAnim = windows[i].animate(frames(side * 100, 0), { duration, fill: 'both', easing: 'linear' })
            const litAnim = windows[i].firstElementChild.animate(frames(-side * 100, 0), { duration, fill: 'both', easing: 'linear' })
            windowAnim.pause()
            litAnim.pause()
            return { span, duration, windowAnim, litAnim, mode: 'wait' }
        })

        const localMs = (track, time) => {
            if (time <= track.span.start) return 0
            if (time >= track.span.end) return track.duration
            return ((time - track.span.start) / (track.span.end - track.span.start)) * track.duration
        }

        const place = (track, time, mode, rate) => {
            const pair = [track.windowAnim, track.litAnim]
            if (track.mode === 'run') pair.forEach((anim) => anim.pause())
            const settled = mode === 'done' && track.mode === 'run'
            if (!settled) {
                const target = localMs(track, time)
                pair.forEach((anim) => { anim.currentTime = target })
            }
            if (mode === 'run') {
                pair.forEach((anim) => {
                    anim.playbackRate = rate
                    anim.play()
                })
            }
            track.mode = mode
        }

        let lastTime = null
        let lastWall = 0
        const sync = () => {
            const time = started ? clock.peek() : -Infinity
            const running = started && Boolean(clock.isRunning?.())
            const rate = clock.getRate?.() || 1
            const wall = performance.now()
            const expected = lastTime == null ? time : lastTime + (running ? ((wall - lastWall) / 1000) * rate : 0)
            const jumped = lastTime != null && Math.abs(time - expected) > SEEK_SECONDS
            lastTime = time
            lastWall = wall
            tracks.forEach((track) => {
                const mode = !Number.isFinite(time) || time <= track.span.start ? 'wait'
                    : time >= track.span.end ? 'done'
                        : running ? 'run' : 'hold'
                if (mode !== track.mode || jumped) place(track, time, mode, rate)
            })
        }
        const stop = clock.subscribe(sync)
        sync()
        return () => {
            stop()
            tracks.forEach((track) => {
                track.windowAnim.cancel()
                track.litAnim.cancel()
            })
        }
    }, [parts, total, timing, clock, started, reduce])
    return ref
}
