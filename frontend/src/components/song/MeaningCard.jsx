import React, { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { EncontroMark } from '../brand/Encontro'

// A part that is still on its way, or that failed with a way to try again. No pulsing dots.
export function PartStatus({ pending, error, onRetry, pendingText }) {
    if (pending) {
        return (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <EncontroMark size={16} /> {pendingText}
            </p>
        )
    }
    if (error) {
        return (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
                <span>{error}</span>
                {onRetry && (
                    <button type="button" onClick={onRetry}
                        className="pressable min-h-[44px] rounded-full px-4 font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] hover:bg-card">
                        Tentar outra vez
                    </button>
                )}
            </div>
        )
    }
    return null
}

// What the song means, before the lyrics. On a phone the details fold away.
export default function MeaningCard({ meaning, pending, error, onRetry, compact }) {
    const reduce = useReducedMotion()
    const [expanded, setExpanded] = useState(!compact)
    useEffect(() => setExpanded(!compact), [compact])

    if (!meaning) {
        return (
            <div className="rounded-voice bg-card p-4">
                <PartStatus pending={pending} error={error} onRetry={onRetry} pendingText="A explicar o significado e as expressões..." />
            </div>
        )
    }
    const hasMore = Boolean(meaning.context) || (meaning.metaphors || []).length > 0
    return (
        <section aria-label="Significado" className="rounded-voice bg-card p-4 sm:p-5">
            <p className="text-sm text-muted-foreground">
                <span aria-hidden="true">{meaning.emoji} </span>O sentido{meaning.sentiment ? ` · ${meaning.sentiment}` : ''}
            </p>
            <p className="mt-1 font-serif text-[1.375rem] leading-snug">{meaning.summary}</p>
            {hasMore && (
                // Height snaps once; the reveal itself is opacity, transform and clip-path on the compositor.
                <div inert={!expanded} aria-hidden={expanded ? undefined : true}
                    className={`meaning-fold ${expanded ? 'is-open' : ''} ${reduce ? 'is-reduced' : ''}`}>
                    <div className="meaning-fold-inner">
                        {meaning.context && <p className="pt-3 text-[15px] leading-relaxed text-muted-foreground">{meaning.context}</p>}
                        {(meaning.metaphors || []).length > 0 && (
                            <ul className="flex flex-col gap-2 pt-3">
                                {meaning.metaphors.map((m, i) => (
                                    <li key={i} className="rounded-voice bg-background/60 p-3">
                                        <span className="block font-medium text-under">{m.text}</span>
                                        <span className="text-sm text-muted-foreground">{m.explanation}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            )}
            {compact && hasMore && (
                <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}
                    className="pressable mt-2 min-h-[44px] text-sm font-medium text-tongue underline underline-offset-4">
                    {expanded ? 'Ver menos' : 'Ver contexto e metáforas'}
                </button>
            )}
        </section>
    )
}
