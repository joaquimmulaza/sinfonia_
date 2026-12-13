import React, { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { parseTime } from '@/lib/time'
import { useMediaQuery, MOBILE_QUERY } from '@/lib/useMediaQuery'
import ExpressionText, { ExpressionNote } from './ExpressionText'

const LAYOUT_KEY = 'sinfonia:layout'
const LAYOUTS = [
    { id: 'stacked', label: 'Linha a linha' },
    { id: 'side', label: 'Lado a lado' },
]
const readLayout = () => {
    try {
        return localStorage.getItem(LAYOUT_KEY) === 'side' ? 'side' : 'stacked'
    } catch {
        return 'stacked'
    }
}

function MeaningCard({ meaning, compact }) {
    const [expanded, setExpanded] = useState(!compact)
    useEffect(() => setExpanded(!compact), [compact])
    const hasMore = Boolean(meaning.context) || (meaning.metaphors || []).length > 0

    return (
        <Card>
            <CardHeader className={compact ? 'p-4 pb-2' : undefined}>
                <CardTitle className="flex items-center gap-2 text-xl md:text-2xl">
                    <span aria-hidden="true">{meaning.emoji}</span>
                    <span>Significado e contexto</span>
                </CardTitle>
                <CardDescription>{meaning.sentiment}</CardDescription>
            </CardHeader>
            <CardContent className={`space-y-4 ${compact ? 'p-4 pt-0' : ''}`}>
                <p className="font-serif italic text-xl md:text-2xl leading-snug">{meaning.summary}</p>
                {expanded && (
                    <>
                        {meaning.context && (
                            <div className="bg-background/60 p-4 rounded-voice text-sm text-muted-foreground">{meaning.context}</div>
                        )}
                        {(meaning.metaphors || []).length > 0 && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                {meaning.metaphors.map((meta, idx) => (
                                    <div key={idx} className="bg-background/60 p-3 rounded-voice">
                                        <span className="block font-semibold text-under mb-1">{meta.text}</span>
                                        <span className="text-sm text-muted-foreground">{meta.explanation}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </>
                )}
                {compact && hasMore && (
                    <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}
                        className="min-h-[44px] text-sm font-medium text-primary underline underline-offset-4">
                        {expanded ? 'Ver menos' : 'Ver contexto e metáforas'}
                    </button>
                )}
            </CardContent>
        </Card>
    )
}

function PartStatus({ pending, error, onRetry, pendingText }) {
    if (pending) {
        return (
            <p role="status" className="text-sm text-muted-foreground flex items-center gap-2">
                <span className="inline-block h-2 w-2 rounded-full bg-primary animate-pulse" aria-hidden="true" />
                {pendingText}
            </p>
        )
    }
    if (error) {
        return (
            <div role="alert" className="text-sm text-destructive flex flex-wrap items-center gap-2">
                <span>{error}</span>
                {onRetry && (
                    <button type="button" onClick={onRetry} className="min-h-[40px] rounded-md border border-destructive/40 px-3 font-medium hover:bg-destructive/10">
                        Tentar outra vez
                    </button>
                )}
            </div>
        )
    }
    return null
}

export default function ResultsView({ data, activeLineIndex = -1, currentTime = 0, expressionsByLine = new Map(), openExpression = null, onOpenExpression = () => { }, onCloseExpression = () => { }, onLineTap = null }) {
    const { lyrics, translation, meaning } = data
    const pending = data.pending || {}
    const errors = data.errors || {}
    const retry = data.retry
    const reduceMotion = useReducedMotion()
    const isMobile = useMediaQuery(MOBILE_QUERY)
    // Cap the entrance stagger so long songs don't take seconds to appear.
    const enterDelay = (idx) => (reduceMotion ? 0 : Math.min(idx, 10) * 0.03)

    const lineRefs = useRef([])
    const [layout, setLayoutState] = useState(readLayout)
    const setLayout = (value) => {
        setLayoutState(value)
        try { localStorage.setItem(LAYOUT_KEY, value) } catch { /* ignore */ }
    }

    // Keep the line being sung in the middle of the screen.
    useEffect(() => {
        if (activeLineIndex < 0) return
        lineRefs.current[activeLineIndex]?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' })
    }, [activeLineIndex, reduceMotion])

    const renderOriginal = (line, idx) => {
        const lineExpressions = expressionsByLine.get(idx) || []
        const hasWords = line.words && line.words.length > 0
        return (
            <>
                {hasWords ? (
                    <p dir="auto" className="text-base leading-relaxed flex flex-wrap gap-x-1">
                        {line.words.map((w, wIdx) => {
                            const start = parseTime(w.start_time) ?? Infinity
                            const end = parseTime(w.end_time) ?? -Infinity
                            const isSung = currentTime >= start
                            const isCurrentWord = currentTime >= start && currentTime <= end
                            return (
                                <span key={wIdx} className={`transition-colors duration-150 ${isCurrentWord ? 'text-under font-semibold' : isSung ? 'text-under/80' : ''}`}>
                                    {w.word}
                                </span>
                            )
                        })}
                    </p>
                ) : (
                    <p dir="auto" className="text-base leading-relaxed">
                        <ExpressionText
                            text={line.text}
                            expressions={lineExpressions}
                            openPhrase={openExpression?.lineIndex === idx ? openExpression.phrase : null}
                            onOpen={(expr) => onOpenExpression(expr, idx)}
                        />
                    </p>
                )}
                {hasWords && lineExpressions.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-1">
                        {lineExpressions.map((expr) => (
                            <button key={expr.phrase} type="button" onClick={(e) => { e.stopPropagation(); onOpenExpression(expr, idx) }}
                                className="min-h-[36px] text-xs rounded-full border border-under/40 px-3 text-under hover:bg-under/10">
                                {expr.phrase}
                            </button>
                        ))}
                    </div>
                )}
                {openExpression?.lineIndex === idx && (
                    <div onClick={(e) => e.stopPropagation()}>
                        <ExpressionNote expression={openExpression} onClose={onCloseExpression} />
                    </div>
                )}
            </>
        )
    }

    const timeLabel = (line, idx) => {
        if (!line.time) return null
        if (!onLineTap) return <span className="text-xs text-muted-foreground block mb-1 font-mono">{line.time}</span>
        return (
            <button type="button" onClick={(e) => { e.stopPropagation(); onLineTap(idx) }}
                aria-label={`Seguir a partir de ${line.time}`}
                className="text-xs text-muted-foreground mb-1 font-mono tabular-nums hover:text-foreground">
                {line.time}
            </button>
        )
    }

    return (
        <div className="w-full max-w-6xl mx-auto p-2 sm:p-4 space-y-6 h-full flex flex-col">
            <motion.div initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}>
                {meaning ? (
                    <MeaningCard meaning={meaning} compact={isMobile} />
                ) : (
                    <Card>
                        <CardContent className="p-4 space-y-3">
                            <PartStatus pending={pending.meaning} error={errors.meaning} onRetry={retry && (() => retry('meaning'))}
                                pendingText="A explicar o significado e as expressões..." />
                            {pending.meaning && (
                                <div className="space-y-2" aria-hidden="true">
                                    <div className="h-4 w-3/4 rounded-full bg-muted animate-pulse" />
                                    <div className="h-4 w-1/2 rounded-full bg-muted animate-pulse" />
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}
            </motion.div>

            <section aria-labelledby="lyrics-heading" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <h3 id="lyrics-heading" className="font-semibold text-lg">Letra e tradução</h3>
                    <div role="radiogroup" aria-label="Como mostrar a tradução" className="inline-flex rounded-full bg-muted p-1">
                        {LAYOUTS.map(({ id, label }) => (
                            <button key={id} type="button" role="radio" aria-checked={layout === id} onClick={() => setLayout(id)}
                                className={`min-h-[40px] rounded-full px-4 text-sm transition-colors duration-150 ${layout === id ? 'bg-foreground text-background font-medium' : 'text-muted-foreground'}`}>
                                {label}
                            </button>
                        ))}
                    </div>
                </div>

                <PartStatus pending={pending.translation} error={errors.translation} onRetry={retry && (() => retry('translation'))}
                    pendingText="A traduzir... a letra já está aqui." />

                {layout === 'side' && (
                    <div className="grid grid-cols-2 gap-3 px-3 text-sm font-medium text-muted-foreground" aria-hidden="true">
                        <span>Original</span>
                        <span>Tradução</span>
                    </div>
                )}

                <div className="space-y-1">
                    {lyrics.map((line, idx) => {
                        const isActive = idx === activeLineIndex
                        const translated = translation[idx]?.text
                        return (
                            <motion.div
                                key={idx}
                                ref={(el) => { lineRefs.current[idx] = el }}
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: enterDelay(idx), duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
                                aria-current={isActive ? 'true' : undefined}
                                onClick={onLineTap ? () => onLineTap(idx) : undefined}
                                className={`rounded-voice px-3 py-2 transition-colors duration-150 ${onLineTap ? 'cursor-pointer' : ''} ${isActive ? 'bg-card' : 'hover:bg-card/60'}`}
                            >
                                {timeLabel(line, idx)}
                                {layout === 'side' ? (
                                    // Two aligned cards per line, like a bilingual songbook.
                                    <div className="grid grid-cols-2 gap-3 text-sm md:text-base">
                                        <div className={isActive ? 'text-under font-medium' : ''}>{renderOriginal(line, idx)}</div>
                                        {translated
                                            ? <p dir="auto" className={`font-serif text-[1.1875rem] leading-[1.35] ${isActive ? 'text-tongue' : 'text-tongue/70'}`}>{translated}</p>
                                            : pending.translation && <div className="h-3 mt-1 w-4/5 rounded-full bg-muted animate-pulse" aria-hidden="true" />}
                                    </div>
                                ) : (
                                    <>
                                        <div className={isActive ? 'text-under font-medium' : ''}>{renderOriginal(line, idx)}</div>
                                        {translated ? (
                                            <p dir="auto" className={`mt-0.5 font-serif text-[1.1875rem] leading-[1.35] ${isActive ? 'text-tongue' : 'text-tongue/70'}`}>{translated}</p>
                                        ) : pending.translation && <div className="h-3 mt-2 w-3/5 rounded-full bg-muted animate-pulse" aria-hidden="true" />}
                                    </>
                                )}
                            </motion.div>
                        )
                    })}
                </div>
            </section>
        </div>
    )
}
