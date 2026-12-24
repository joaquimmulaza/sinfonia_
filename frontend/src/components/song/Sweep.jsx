import React, { useLayoutEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { lineProgress, tokenFill } from '@/lib/karaoke'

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

// Moves the yellow through the words inside the returned ref as the line is sung, writing two
// transforms per frame to the word being sung. React renders once per line. With reduced motion the
// words light up whole, one at a time.
export function useSweep({ parts, total, timing, clock, started = true }) {
    const reduce = useReducedMotion()
    const ref = useRef(null)
    useLayoutEffect(() => {
        const tokens = parts.flatMap((p) => p.tokens).filter((t) => !t.space)
        const windows = [...ref.current.querySelectorAll('.karaoke-sweep')]
        const side = getComputedStyle(ref.current).direction === 'rtl' ? 1 : -1
        const painted = []
        const paint = () => {
            const sung = started ? lineProgress(clock.peek(), timing) * total : 0
            tokens.forEach((token, i) => {
                let fill = tokenFill(token, sung)
                if (reduce) fill = Math.ceil(fill)
                if (fill === painted[i] || !windows[i]) return
                painted[i] = fill
                const away = side * (1 - fill) * 100
                windows[i].style.transform = `translate3d(${away.toFixed(3)}%, 0, 0)`
                windows[i].firstElementChild.style.transform = `translate3d(${(-away).toFixed(3)}%, 0, 0)`
            })
        }
        const stop = clock.subscribe(paint)
        paint()
        return stop
    }, [parts, total, timing, clock, started, reduce])
    return ref
}
