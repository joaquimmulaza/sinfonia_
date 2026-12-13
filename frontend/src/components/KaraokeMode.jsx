import React from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import ExpressionText from './ExpressionText'

// Big, centred view: the line being sung, its translation right under it, and the next line.
export default function KaraokeMode({ data, activeLineIndex, expressionsByLine, openExpression, onOpenExpression, onLineTap }) {
    const { lyrics = [], translation = [] } = data
    const index = Math.max(0, activeLineIndex)
    const started = activeLineIndex >= 0
    const current = lyrics[index]
    const next = lyrics[index + 1]
    const previous = started ? lyrics[index - 1] : null
    const reduce = useReducedMotion()

    if (!current) return null

    return (
        <section aria-label="Modo karaoke" aria-live="polite" className="flex flex-col items-center justify-center text-center gap-4 py-10 px-4 min-h-[360px]">
            <p className="text-base text-muted-foreground/60 min-h-[1.5rem]">{previous?.text || ''}</p>
            {/* Each new line rises half a beat (250 ms) into place. */}
            <motion.div key={index}
                initial={{ opacity: 0, y: reduce ? 0 : 10 }}
                animate={{ opacity: started ? 1 : 0.6, y: 0 }}
                transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
                className="space-y-3">
                <p dir="auto" className="text-3xl md:text-4xl font-semibold leading-tight tracking-[-0.01em] text-under">
                    <ExpressionText
                        text={current.text}
                        expressions={expressionsByLine.get(index) || []}
                        openPhrase={openExpression?.phrase}
                        onOpen={(expr) => onOpenExpression(expr, index)}
                    />
                </p>
                <p dir="auto" className="font-serif italic text-2xl md:text-3xl leading-snug text-tongue">{translation[index]?.text || ''}</p>
            </motion.div>
            {next ? (
                <button type="button" onClick={() => onLineTap?.(index + 1)}
                    className="text-lg text-muted-foreground min-h-[44px] px-2 rounded-full hover:bg-card"
                    aria-label={`Está a começar: ${next.text}`}>
                    {next.text}
                </button>
            ) : <p className="min-h-[1.75rem]" />}
            {!started && (
                <button type="button" onClick={() => onLineTap?.(0)}
                    className="mt-2 min-h-[44px] rounded-full bg-primary px-6 text-primary-foreground font-medium">
                    Toca aqui quando começar a cantar
                </button>
            )}
            {started && <p className="text-xs text-muted-foreground">Fora de tempo? Toca na próxima linha quando ela começar.</p>}
        </section>
    )
}
