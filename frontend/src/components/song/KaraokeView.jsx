import React, { memo, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useClockValue } from '@/lib/playbackClock'
import { LINES_AHEAD, countdownAt, karaokeParts, lineTiming } from '@/lib/karaoke'
import { ExpressionText, ExpressionNote } from './Expression'
import { SweepTokens, useSweep } from './Sweep'

const HINT_MS = 6000

// The line being sung. The yellow moves through it without stopping, and React renders once per line.
function SungLine({ line, timing, clock, started, expressions, openPhrase, onOpen }) {
    const { parts, total } = useMemo(() => karaokeParts(line.text, expressions), [line.text, expressions])
    const ref = useSweep({ parts, total, timing, clock, started })
    return (
        <p ref={ref} dir="auto" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em] sm:text-4xl">
            <ExpressionText text={line.text} expressions={expressions} openPhrase={openPhrase} onOpen={onOpen}
                buttonClassName="-my-1.5 py-1.5" renderPart={(_, i) => <SweepTokens tokens={parts[i]?.tokens} />} />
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
// italic under it. When a new line starts, the one that was sung moves up to the top, the next takes
// its place and another comes in below. Each place is a new element with a CSS animation (.verse-*),
// so changing verse measures nothing and keeps moving even if the page is busy.
function KaraokeView({ data, activeLineIndex, clock, lineTimings, expressionsByLine, openExpression, playing, hasSound,
    canStart = true, onStart, onOpenExpression, onCloseExpression, onLineTap }) {
    const { lyrics = [], translation = [] } = data
    const started = activeLineIndex >= 0
    const index = Math.max(0, activeLineIndex)
    const current = lyrics[index]
    const start = lineTimings[index] ?? 0
    const nextStart = lineTimings[index + 1]
    const timing = useMemo(() => lineTiming(current, start, nextStart), [current, start, nextStart])

    // How the stage got to this line: 1 for the next one, 0 when it opened here, else a jump.
    const [move, setMove] = useState({ index, step: 0 })
    if (move.index !== index) setMove({ index, step: index - move.index })
    const enter = (name) => (move.step === 0 ? '' : move.step === 1 ? name : 'verse-jump')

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
        <section aria-label="Modo karaoke" className="relative flex min-h-full flex-col gap-4 overflow-x-clip px-2 py-6 text-center">
            <div className="flex flex-1 flex-col items-center justify-center gap-4">
                {index === 0 && (
                    <div className="min-h-[1.5rem]">
                        {!started && <Countdown clock={clock} on={playing} span={{ next: lineTimings[0] }} />}
                    </div>
                )}
                {strip.map((i) => {
                    const place = i < index ? 'sung' : i === index ? 'now' : 'next'
                    return (
                        // The second line ahead only shows where the stage is tall enough for it.
                        <div key={`${i}-${i - index}`}
                            className={`relative w-full ${i > index + 1 ? 'hidden [@media(min-height:740px)]:block' : ''}`}>
                            {place === 'sung' && move.step === 1 && lyrics[i - 1] && (
                                <p aria-hidden="true" dir="auto" className="verse-gone absolute inset-x-0 bottom-[calc(100%+1rem)] text-base text-muted-foreground">{lyrics[i - 1].text}</p>
                            )}
                            <div className={i < index ? 'opacity-65' : i > index + 1 ? 'opacity-35' : ''}>
                                <div className={enter(`verse-${place}`)}>{content(i)}</div>
                            </div>
                        </div>
                    )
                })}
            </div>
            {/* Held at the foot of what is on screen, so verses of other heights never move it. */}
            <div className="pointer-events-none sticky bottom-6 grid min-h-[48px] w-full shrink-0 place-items-center [&>*]:pointer-events-auto [&>*]:[grid-area:1/1]">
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
                            className="rounded-2xl bg-background px-3 py-1 text-sm shadow-[0_-8px_12px_4px_hsl(var(--background))] text-muted-foreground">
                            Fora de tempo? Toca na próxima linha quando ela começar.
                        </motion.p>
                    )}
                </AnimatePresence>
            </div>
        </section>
    )
}

export default memo(KaraokeView)
