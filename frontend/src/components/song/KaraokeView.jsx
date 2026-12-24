import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useClockValue } from '@/lib/playbackClock'
import { LINES_AHEAD, countdownAt, karaokeParts, lineProgress, lineTiming, tokenFill } from '@/lib/karaoke'
import { ExpressionText, ExpressionNote } from './Expression'

const EASE = [0.23, 1, 0.32, 1]
const HINT_MS = 6000

// The line being sung. The yellow moves through it without stopping: the fill of each word is a CSS
// variable written straight to the page on every frame, so React renders once per line.
function SungLine({ line, timing, clock, started, expressions, openPhrase, onOpen }) {
    const reduce = useReducedMotion()
    const ref = useRef(null)
    const { parts, total } = useMemo(() => karaokeParts(line.text, expressions), [line.text, expressions])

    useLayoutEffect(() => {
        const tokens = parts.flatMap((p) => p.tokens).filter((t) => !t.space)
        const words = ref.current.querySelectorAll('.karaoke-word')
        const painted = []
        const paint = () => {
            const sung = started ? lineProgress(clock.peek(), timing) * total : 0
            tokens.forEach((token, i) => {
                let fill = tokenFill(token, sung)
                if (reduce) fill = Math.ceil(fill)
                if (fill === painted[i]) return
                painted[i] = fill
                words[i]?.style.setProperty('--fill', fill.toFixed(4))
            })
        }
        const stop = clock.subscribe(paint)
        paint()
        return stop
    }, [parts, total, timing, clock, started, reduce])

    return (
        <p ref={ref} dir="auto" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em] sm:text-4xl">
            <ExpressionText text={line.text} expressions={expressions} openPhrase={openPhrase} onOpen={onOpen}
                buttonClassName="-my-1.5 py-1.5"
                renderPart={(_, i) => parts[i]?.tokens.map((token, k) => (
                    token.space ? token.text : <span key={k} className="karaoke-word">{token.text}</span>
                ))} />
        </p>
    )
}

// Three dots that light up one per second before a line comes in. Until then they stay dim, so a
// long pause doesn't look like the app has stopped.
function Countdown({ clock, span, on }) {
    const lit = useClockValue(clock, (time) => (on ? countdownAt(time, span) : null))
    return (
        <span aria-hidden="true" data-testid="countdown" data-lit={lit ?? 'off'}
            className={`flex h-6 items-center justify-center gap-2.5 transition-opacity duration-200 ${lit === null ? 'opacity-0' : 'opacity-100'}`}>
            {[1, 2, 3].map((n) => (
                <span key={n} className={`h-2 w-2 rounded-full transition-[transform,background-color] duration-200 ease-out ${lit >= n ? 'scale-125 bg-under' : 'bg-muted-foreground/40'}`} />
            ))}
        </span>
    )
}

// The wow moment: one line at a time, large, turning yellow as it is sung, with the translation in
// italic under it. The lines are one strip: when a new one starts, the one that was sung moves up
// to the top, the next takes its place and another comes in below.
function KaraokeView({ data, activeLineIndex, clock, lineTimings, expressionsByLine, openExpression, playing, hasSound,
    canStart = true, onStart, onOpenExpression, onCloseExpression, onLineTap }) {
    const { lyrics = [], translation = [] } = data
    const reduce = useReducedMotion()
    const started = activeLineIndex >= 0
    const index = Math.max(0, activeLineIndex)
    const current = lyrics[index]
    const start = lineTimings[index] ?? 0
    const nextStart = lineTimings[index + 1]
    const timing = useMemo(() => lineTiming(current, start, nextStart), [current, start, nextStart])

    // How to fix the timing, said once when the singing starts and then out of the way.
    const [hint, setHint] = useState(true)
    useEffect(() => {
        if (!started) return undefined
        const timer = setTimeout(() => setHint(false), HINT_MS)
        return () => clearTimeout(timer)
    }, [started])

    if (!current) return null
    const openHere = openExpression?.lineIndex === index ? openExpression : null

    const content = (i) => {
        const line = lyrics[i]
        if (i < index) return <p dir="auto" className="min-h-[1.5rem] text-base text-muted-foreground">{line.text}</p>
        if (i === index) {
            return (
                <div className="flex flex-col gap-3">
                    <SungLine line={line} timing={timing} clock={clock} started={started} expressions={expressionsByLine.get(i)}
                        openPhrase={openHere?.phrase ?? null} onOpen={(expr) => onOpenExpression(expr, i)} />
                    <p dir="auto" className="font-serif text-2xl italic leading-snug text-tongue sm:text-3xl">{translation[i]?.text || ''}</p>
                    <AnimatePresence>
                        {openHere && (
                            <div key={openHere.phrase} className="mx-auto w-full max-w-md"><ExpressionNote expression={openHere} onClose={onCloseExpression} /></div>
                        )}
                    </AnimatePresence>
                    <Countdown clock={clock} on={started && playing} span={{ start, sungAt: timing.end, next: nextStart }} />
                </div>
            )
        }
        if (i === index + 1) {
            return (
                <button type="button" onClick={() => onLineTap?.(i)} aria-label={`Está a começar: ${line.text}`}
                    className="pressable min-h-[44px] rounded-full px-3 text-lg text-muted-foreground hover:bg-card">
                    {line.text}
                </button>
            )
        }
        return <p dir="auto" className="px-3 text-lg text-muted-foreground">{line.text}</p>
    }

    const strip = []
    for (let i = Math.max(0, started ? index - 1 : index); i <= Math.min(lyrics.length - 1, index + LINES_AHEAD); i++) strip.push(i)

    return (
        <section aria-label="Modo karaoke" className="relative flex min-h-full flex-col items-center justify-center gap-4 px-2 py-6 text-center">
            {index === 0 && (
                <div className="min-h-[1.5rem]">
                    {!started && <Countdown clock={clock} on={playing} span={{ next: lineTimings[0] }} />}
                </div>
            )}
            <AnimatePresence mode="popLayout" initial={false}>
                {strip.map((i) => (
                    <motion.div key={i} layout={reduce ? false : 'position'}
                        initial={{ opacity: 0, y: reduce ? 0 : 16 }}
                        animate={{ opacity: i < index ? 0.65 : i > index + 1 ? 0.35 : 1, y: 0 }}
                        exit={{ opacity: 0, y: reduce ? 0 : -16 }}
                        transition={{ duration: 0.35, ease: EASE }}
                        // The second line ahead only shows where the stage is tall enough for it.
                        className={`w-full ${i > index + 1 ? 'hidden [@media(min-height:740px)]:block' : ''}`}>
                        {content(i)}
                    </motion.div>
                ))}
            </AnimatePresence>
            <div className="flex min-h-[48px] items-center justify-center">
                {!started && !playing && hasSound && (
                    <button type="button" onClick={onStart} disabled={!canStart}
                        className="pressable min-h-[48px] rounded-full bg-primary px-6 font-semibold text-primary-foreground disabled:opacity-50">
                        Começar o karaoke
                    </button>
                )}
                {!started && (playing || !hasSound) && (
                    <button type="button" onClick={() => onLineTap?.(0)}
                        className={`pressable min-h-[48px] rounded-full px-6 font-semibold ${playing ? 'shadow-[inset_0_0_0_1.5px_hsl(var(--border))] hover:bg-card' : 'bg-primary text-primary-foreground'}`}>
                        Toca aqui quando começar a cantar
                    </button>
                )}
                <AnimatePresence>
                    {started && hint && (
                        <motion.p key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
                            className="text-sm text-muted-foreground">
                            Fora de tempo? Toca na próxima linha quando ela começar.
                        </motion.p>
                    )}
                </AnimatePresence>
            </div>
        </section>
    )
}

export default memo(KaraokeView)
