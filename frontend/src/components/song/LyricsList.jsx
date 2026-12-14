import React, { useRef } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { parseTime } from '@/lib/time'
import { ExpressionText, ExpressionNote } from './Expression'
import { ExplainIcon } from '../icons'

const EASE = [0.23, 1, 0.32, 1]

// The whole song. "stacked": each line with its translation under it, upright serif.
// "side": original on the left, translation on the right, like a bilingual songbook; the two
// columns arrive from opposite sides and meet in the middle (250 ms), like the two shapes.
export default function LyricsList({ data, layout, activeLineIndex, currentTime, expressionsByLine, openExpression,
    onOpenExpression, onCloseExpression, onLineOpen, onLineShare, lineRefs }) {
    const { lyrics = [], translation = [] } = data
    const pending = data.pending || {}
    const reduce = useReducedMotion()
    const side = layout === 'side'
    const slide = (dir) => (reduce || !side ? false : { opacity: 0, x: 12 * dir })

    // A long press on a line goes straight to sharing it (the button in "Este verso" does the same).
    const press = useRef({ timer: 0, x: 0, y: 0, fired: false })
    const startPress = (e, idx) => {
        if (!onLineShare || e.pointerType === 'mouse') return
        clearTimeout(press.current.timer)
        press.current = { x: e.clientX, y: e.clientY, fired: false, timer: setTimeout(() => {
            press.current.fired = true
            try { navigator.vibrate?.(10) } catch { /* not supported */ }
            onLineShare(idx)
        }, 550) }
    }
    const movePress = (e) => {
        if (Math.abs(e.clientX - press.current.x) > 10 || Math.abs(e.clientY - press.current.y) > 10) clearTimeout(press.current.timer)
    }
    const endPress = () => clearTimeout(press.current.timer)

    const original = (line, idx) => {
        const lineExpressions = expressionsByLine.get(idx) || []
        if (line.words?.length) {
            return line.words.map((w, i) => {
                const start = parseTime(w.start_time) ?? Infinity
                return <span key={i} className={`transition-colors duration-150 ${currentTime >= start ? 'text-under' : ''}`}>{w.word} </span>
            })
        }
        return (
            <ExpressionText text={line.text} expressions={lineExpressions}
                openPhrase={openExpression?.lineIndex === idx ? openExpression.phrase : null}
                onOpen={(expr) => onOpenExpression(expr, idx)} />
        )
    }

    return (
        <section aria-label="Letra e tradução" className="flex flex-col gap-0.5">
            {side && (
                <div aria-hidden="true" className="grid grid-cols-2 gap-3 px-3 pb-1 text-xs text-muted-foreground">
                    <span>Original</span><span>Tradução</span>
                </div>
            )}
            {lyrics.map((line, idx) => {
                const active = idx === activeLineIndex
                const translated = translation[idx]?.text
                const openHere = openExpression?.lineIndex === idx
                const tr = translated
                    ? <p dir="auto" lang={data.language || undefined} className={`font-serif text-[1.1875rem] leading-[1.35] transition-colors duration-200 ${active ? 'text-tongue' : 'text-tongue/70'}`}>{translated}</p>
                    : pending.translation ? <div aria-hidden="true" className="mt-1 h-3 w-3/5 rounded-full bg-card" /> : null
                return (
                    <div key={idx} ref={(el) => { lineRefs.current[idx] = el }}
                        aria-current={active ? 'true' : undefined}
                        onClick={() => { if (press.current.fired) { press.current.fired = false; return } onLineOpen(idx) }}
                        onPointerDown={(e) => startPress(e, idx)} onPointerMove={movePress} onPointerUp={endPress} onPointerCancel={endPress}
                        onContextMenu={onLineShare ? (e) => e.preventDefault() : undefined}
                        className={`group relative cursor-pointer rounded-voice [-webkit-touch-callout:none] [@media(pointer:coarse)]:select-none py-2.5 pl-3 pr-12 text-left transition-colors duration-200 ease-out ${active ? 'bg-card' : 'hover:bg-card/50'}`}>
                        {/* The whole line opens "Este verso" on tap; this button does the same for keyboards and screen readers. */}
                        <button type="button" aria-label={`Abrir este verso: ${line.text}`}
                            onClick={(e) => { e.stopPropagation(); onLineOpen(idx) }}
                            className={`absolute right-1 top-1.5 grid h-11 w-11 place-items-center rounded-full text-muted-foreground transition-opacity duration-150 focus-visible:opacity-100 group-hover:opacity-100 ${active ? 'opacity-100' : 'opacity-0'}`}>
                            <ExplainIcon size={20} accent={active} />
                        </button>
                        {side ? (
                            <div className="grid grid-cols-2 gap-3">
                                <motion.p dir="auto" initial={slide(-1)} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25, ease: EASE }}
                                    className={`text-[15px] font-medium leading-snug ${active ? 'text-under' : ''}`}>{original(line, idx)}</motion.p>
                                <motion.div initial={slide(1)} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25, ease: EASE }}>{tr}</motion.div>
                            </div>
                        ) : (
                            <>
                                <p dir="auto" className={`text-[17px] font-medium leading-snug transition-colors duration-200 ${active ? 'text-under' : ''}`}>{original(line, idx)}</p>
                                {tr}
                            </>
                        )}
                        {openHere && <ExpressionNote expression={openExpression} onClose={onCloseExpression} />}
                    </div>
                )
            })}
        </section>
    )
}
