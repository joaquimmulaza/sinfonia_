import React from 'react'
import ExpressionText from './ExpressionText'

// Big, centred view: the line being sung, its translation right under it, and the next line.
export default function KaraokeMode({ data, activeLineIndex, expressionsByLine, openExpression, onOpenExpression, onLineTap }) {
    const { lyrics = [], translation = [] } = data
    const index = Math.max(0, activeLineIndex)
    const started = activeLineIndex >= 0
    const current = lyrics[index]
    const next = lyrics[index + 1]
    const previous = started ? lyrics[index - 1] : null

    if (!current) return null

    return (
        <section aria-label="Modo karaoke" aria-live="polite" className="flex flex-col items-center justify-center text-center gap-4 py-10 px-4 min-h-[360px]">
            <p className="text-base text-muted-foreground/60 min-h-[1.5rem]">{previous?.text || ''}</p>
            <div className={`space-y-3 transition-opacity ${started ? 'opacity-100' : 'opacity-60'}`}>
                <p className="text-3xl md:text-4xl font-bold leading-tight text-primary">
                    <ExpressionText
                        text={current.text}
                        expressions={expressionsByLine.get(index) || []}
                        openPhrase={openExpression?.phrase}
                        onOpen={(expr) => onOpenExpression(expr, index)}
                    />
                </p>
                <p className="text-xl md:text-2xl text-foreground/80">{translation[index]?.text || ''}</p>
            </div>
            {next ? (
                <button type="button" onClick={() => onLineTap?.(index + 1)}
                    className="text-lg text-muted-foreground min-h-[44px] px-2 rounded-md hover:bg-primary/5"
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
