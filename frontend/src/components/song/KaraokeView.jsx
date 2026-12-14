import React, { useMemo } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { parseTime } from '@/lib/time'
import { ExpressionText, ExpressionNote } from './Expression'

// The wow moment: one line at a time, large, each word turning yellow as it is sung, with the
// translation in italic under it. When the lyrics only time whole lines, the words share the
// line's time. A new line rises 10 px in half a beat (250 ms); the previous one stays at 45%.
export default function KaraokeView({ data, activeLineIndex, currentTime, lineTimings, expressionsByLine, openExpression,
    onOpenExpression, onCloseExpression, onLineTap }) {
    const { lyrics = [], translation = [] } = data
    const reduce = useReducedMotion()
    const started = activeLineIndex >= 0
    const index = Math.max(0, activeLineIndex)
    const current = lyrics[index]
    const next = lyrics[index + 1]
    const previous = started ? lyrics[index - 1] : null
    const lineExpressions = expressionsByLine.get(index) || []

    // How many words of the current line have been sung.
    const sung = useMemo(() => {
        if (!started || !current) return 0
        const words = (current.text || '').split(/\s+/).filter(Boolean)
        const start = lineTimings[index] ?? 0
        const nextStart = lineTimings[index + 1]
        const end = nextStart != null && nextStart > start ? Math.min(nextStart, start + 8) : start + 4
        const share = Math.max(0, Math.min(1, (currentTime - start) / ((end - start) * 0.85)))
        return Math.ceil(share * words.length)
    }, [started, current, currentTime, lineTimings, index])

    if (!current) return null
    const words = (current.text || '').split(/(\s+)/)
    let wordCount = 0

    return (
        <section aria-label="Modo karaoke" className="flex min-h-full flex-col items-center justify-center gap-5 px-2 py-8 text-center">
            <p dir="auto" className="min-h-[1.5rem] text-base text-muted-foreground opacity-45">{previous?.text || ''}</p>
            <motion.div key={index} initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }} className="flex flex-col gap-3">
                <p dir="auto" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em] sm:text-4xl">
                    {lineExpressions.length ? (
                        <span className={started ? 'text-under' : ''}>
                            <ExpressionText text={current.text} expressions={lineExpressions}
                                openPhrase={openExpression?.lineIndex === index ? openExpression.phrase : null}
                                onOpen={(expr) => onOpenExpression(expr, index)} />
                        </span>
                    ) : words.map((part, i) => {
                        if (/^\s+$/.test(part) || !part) return part
                        wordCount += 1
                        return <span key={i} className={`transition-colors duration-100 ${wordCount <= sung ? 'text-under' : ''}`}>{part}</span>
                    })}
                </p>
                <p dir="auto" className="font-serif text-2xl italic leading-snug text-tongue sm:text-3xl">{translation[index]?.text || ''}</p>
                {openExpression?.lineIndex === index && (
                    <div className="mx-auto w-full max-w-md"><ExpressionNote expression={openExpression} onClose={onCloseExpression} /></div>
                )}
            </motion.div>
            {next ? (
                <button type="button" onClick={() => onLineTap?.(index + 1)} aria-label={`Está a começar: ${next.text}`}
                    className="min-h-[44px] rounded-full px-3 text-lg text-muted-foreground transition-colors duration-150 hover:bg-card">
                    {next.text}
                </button>
            ) : <p className="min-h-[44px]" />}
            {!started && (
                <button type="button" onClick={() => onLineTap?.(0)}
                    className="min-h-[48px] rounded-full bg-primary px-6 font-semibold text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97]">
                    Toca aqui quando começar a cantar
                </button>
            )}
            {started && <p className="text-sm text-muted-foreground">Fora de tempo? Toca na próxima linha quando ela começar.</p>}
        </section>
    )
}
