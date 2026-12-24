import React, { memo, useMemo, useRef } from 'react'
import { AnimatePresence } from 'framer-motion'
import { parseTime } from '@/lib/time'
import { karaokeParts, lineTiming } from '@/lib/karaoke'
import { SweepTokens, useSweep } from './Sweep'
import { ExpressionText, ExpressionNote } from './Expression'
import { ExplainIcon } from '../icons'

// Lyrics that came with a time for each word: the line being sung fills like the karaoke, and is the
// only one that listens to the clock.
const wordsText = (line) => line.words.map((w) => String(w.word || '').trim()).filter(Boolean).join(' ')
function LiveWords({ line, nextTime, clock, expressions, openPhrase, onOpen }) {
    const timing = useMemo(() => lineTiming(line, parseTime(line.time) ?? 0, parseTime(nextTime)), [line, nextTime])
    const text = wordsText(line) || line.text
    const { parts, total } = useMemo(() => karaokeParts(text, expressions), [text, expressions])
    const ref = useSweep({ parts, total, timing, clock })
    return (
        <span ref={ref}>
            <ExpressionText text={text} expressions={expressions} openPhrase={openPhrase} onOpen={onOpen}
                renderPart={(_, i) => <SweepTokens tokens={parts[i]?.tokens} />} />
        </span>
    )
}

// Word-timed lines that are not being sung still show their expressions, without the yellow sweep.
function TimedWords({ line, expressions, openPhrase, onOpen, sung }) {
    const text = wordsText(line) || line.text
    if (!expressions.length) return <span className={sung ? 'text-under' : undefined}>{text}</span>
    return (
        <span className={sung ? 'text-under' : undefined}>
            <ExpressionText text={text} expressions={expressions} openPhrase={openPhrase} onOpen={onOpen} />
        </span>
    )
}

// The whole song. "stacked": each line with its translation under it, upright serif.
// "side": original on the left, translation on the right, like a bilingual songbook. The two
// layouts are the same list, so changing between them keeps the reader's place.
// Memoised: it renders when the line changes, never with the clock.
function LyricsList({ data, layout, activeLineIndex, clock, expressionsByLine, openExpression,
    onOpenExpression, onCloseExpression, onLineOpen, onLineShare, lineRefs }) {
    const { lyrics = [], translation = [] } = data
    const pending = data.pending || {}
    const side = layout === 'side'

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
            const openPhrase = openExpression?.lineIndex === idx ? openExpression.phrase : null
            const onOpen = (expr) => onOpenExpression(expr, idx)
            if (idx === activeLineIndex) {
                return <LiveWords line={line} nextTime={lyrics[idx + 1]?.time} clock={clock}
                    expressions={lineExpressions} openPhrase={openPhrase} onOpen={onOpen} />
            }
            return <TimedWords line={line} expressions={lineExpressions} openPhrase={openPhrase} onOpen={onOpen} sung={idx < activeLineIndex} />
        }
        return (
            <ExpressionText text={line.text} expressions={lineExpressions}
                openPhrase={openExpression?.lineIndex === idx ? openExpression.phrase : null}
                onOpen={(expr) => onOpenExpression(expr, idx)} />
        )
    }

    return (
        <section aria-label="Letra e tradução" className="flex flex-col gap-0.5 overflow-x-clip">
            {side && (
                <div aria-hidden="true" className="grid grid-cols-2 gap-3 px-3 pb-1 text-xs text-muted-foreground">
                    <span>Original</span><span>Tradução</span>
                </div>
            )}
            {lyrics.map((line, idx) => {
                const active = idx === activeLineIndex
                // A line with word times is lit word by word instead of all at once.
                const lit = active && !line.words?.length
                const translated = translation[idx]?.text
                const openHere = openExpression?.lineIndex === idx
                const tr = translated
                    ? <p dir="auto" lang={data.language || undefined} className={`font-serif text-[1.1875rem] leading-[1.35] text-tongue transition-opacity duration-200 ${active ? '' : 'opacity-70'}`}>{translated}</p>
                    : pending.translation ? <div aria-hidden="true" className="mt-1 h-3 w-3/5 rounded-full bg-card motion-safe:animate-pulse" /> : null
                return (
                    <div key={idx} ref={(el) => { lineRefs.current[idx] = el }}
                        aria-current={active ? 'true' : undefined}
                        onClick={() => { if (press.current.fired) { press.current.fired = false; return } onLineOpen(idx) }}
                        onPointerDown={(e) => startPress(e, idx)} onPointerMove={movePress} onPointerUp={endPress} onPointerCancel={endPress}
                        onContextMenu={onLineShare ? (e) => e.preventDefault() : undefined}
                        className="group relative cursor-pointer rounded-voice [-webkit-touch-callout:none] [@media(pointer:coarse)]:select-none py-2.5 pl-3 pr-12 text-left isolate">
                        <span aria-hidden="true" className={`absolute inset-0 -z-10 rounded-[inherit] bg-card transition-opacity duration-200 ease-out ${active ? '' : 'opacity-0 group-hover:opacity-50'}`} />
                        {/* The whole line opens "Este verso" on tap; this button does the same for keyboards and screen readers. */}
                        <button type="button" aria-label={`Abrir este verso: ${line.text}`}
                            onClick={(e) => { e.stopPropagation(); onLineOpen(idx) }}
                            className={`absolute right-1 top-1.5 grid h-11 w-11 place-items-center rounded-full text-muted-foreground transition-opacity duration-150 focus-visible:opacity-100 group-hover:opacity-100 ${active ? 'opacity-100' : 'opacity-0'}`}>
                            <ExplainIcon size={20} accent={active} />
                        </button>
                        {side ? (
                            <div className="grid grid-cols-2 gap-3">
                                <p dir="auto" className={`text-[15px] font-medium leading-snug ${lit ? 'text-under' : ''}`}>{original(line, idx)}</p>
                                <div>{tr}</div>
                            </div>
                        ) : (
                            <>
                                <p dir="auto" className={`text-[17px] font-medium leading-snug ${lit ? 'text-under' : ''}`}>{original(line, idx)}</p>
                                {tr}
                            </>
                        )}
                        <AnimatePresence>
                            {openHere && <ExpressionNote key={openExpression.phrase} expression={openExpression} onClose={onCloseExpression} />}
                        </AnimatePresence>
                    </div>
                )
            })}
        </section>
    )
}

export default memo(LyricsList)
