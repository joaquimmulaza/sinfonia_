import React, { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { parseTime } from '@/lib/time'
import { useMediaQuery, MOBILE_QUERY } from '@/lib/useMediaQuery'
import ExpressionText, { ExpressionNote } from './ExpressionText'

function MeaningCard({ meaning, compact }) {
    const [expanded, setExpanded] = useState(!compact)
    useEffect(() => setExpanded(!compact), [compact])
    const hasMore = Boolean(meaning.context) || (meaning.metaphors || []).length > 0

    return (
        <Card className="bg-card/50 backdrop-blur-sm border-primary/20 shadow-lg">
            <CardHeader className={compact ? 'p-4 pb-2' : undefined}>
                <CardTitle className="flex items-center gap-2 text-xl md:text-2xl">
                    <span aria-hidden="true">{meaning.emoji}</span>
                    <span>Significado e contexto</span>
                </CardTitle>
                <CardDescription>{meaning.sentiment}</CardDescription>
            </CardHeader>
            <CardContent className={`space-y-4 ${compact ? 'p-4 pt-0' : ''}`}>
                <p className="text-base md:text-lg font-medium leading-relaxed">"{meaning.summary}"</p>
                {expanded && (
                    <>
                        {meaning.context && (
                            <div className="bg-muted/50 p-4 rounded-lg text-sm text-muted-foreground italic">{meaning.context}</div>
                        )}
                        {(meaning.metaphors || []).length > 0 && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                {meaning.metaphors.map((meta, idx) => (
                                    <div key={idx} className="bg-background/80 p-3 rounded-md border border-border">
                                        <span className="block font-semibold text-primary mb-1">"{meta.text}"</span>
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

export default function ResultsView({ data, activeLineIndex = -1, currentTime = 0, expressionsByLine = new Map(), openExpression = null, onOpenExpression = () => { }, onCloseExpression = () => { } }) {
    const { lyrics, translation, meaning } = data
    const reduceMotion = useReducedMotion()
    const isMobile = useMediaQuery(MOBILE_QUERY)
    // Cap the entrance stagger so long songs don't take seconds to appear.
    const enterDelay = (idx) => (reduceMotion ? 0 : Math.min(idx, 10) * 0.04)

    const originalRefs = useRef([])
    const translationRefs = useRef([])

    // Keep the line being sung in view, in whichever layout is shown.
    useEffect(() => {
        if (activeLineIndex < 0) return
        const behavior = reduceMotion ? 'auto' : 'smooth'
        originalRefs.current[activeLineIndex]?.scrollIntoView({ behavior, block: isMobile ? 'center' : 'nearest' })
        if (!isMobile) translationRefs.current[activeLineIndex]?.scrollIntoView({ behavior, block: 'nearest' })
    }, [activeLineIndex, reduceMotion, isMobile])

    const lineAnimation = (isActive) => ({
        opacity: isActive ? 1 : 0.75,
        x: 0,
        scale: isActive && !reduceMotion ? 1.03 : 1,
    })

    const renderOriginal = (line, idx) => {
        const lineExpressions = expressionsByLine.get(idx) || []
        const hasWords = line.words && line.words.length > 0
        return (
            <>
                {hasWords ? (
                    <p className="text-base leading-relaxed flex flex-wrap gap-x-1">
                        {line.words.map((w, wIdx) => {
                            const start = parseTime(w.start_time) ?? Infinity
                            const end = parseTime(w.end_time) ?? -Infinity
                            const isSung = currentTime >= start
                            const isCurrentWord = currentTime >= start && currentTime <= end
                            return (
                                <span key={wIdx} className={`transition-colors duration-150 ${isCurrentWord ? 'text-primary font-bold' : isSung ? 'text-primary' : ''}`}>
                                    {w.word}
                                </span>
                            )
                        })}
                    </p>
                ) : (
                    <p className="text-base leading-relaxed">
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
                            <button key={expr.phrase} type="button" onClick={() => onOpenExpression(expr, idx)}
                                className="min-h-[36px] text-xs rounded-full border border-primary/40 px-3 text-primary hover:bg-primary/10">
                                {expr.phrase}
                            </button>
                        ))}
                    </div>
                )}
                {openExpression?.lineIndex === idx && <ExpressionNote expression={openExpression} onClose={onCloseExpression} />}
            </>
        )
    }

    const timeLabel = (line) => line.time && <span className="text-xs text-muted-foreground block mb-1 font-mono">{line.time}</span>

    return (
        <div className="w-full max-w-6xl mx-auto p-2 sm:p-4 space-y-6 h-full flex flex-col">
            <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.5 }}>
                <MeaningCard meaning={meaning} compact={isMobile} />
            </motion.div>

            {isMobile ? (
                // Phone: one column, each line followed by its translation, scrolling with the page.
                <section aria-labelledby="lyrics-heading" className="space-y-1">
                    <h3 id="lyrics-heading" className="font-semibold text-lg py-2">Letra e tradução</h3>
                    {lyrics.map((line, idx) => {
                        const isActive = idx === activeLineIndex
                        return (
                            <div
                                key={idx}
                                ref={(el) => { originalRefs.current[idx] = el }}
                                className={`rounded-lg px-3 py-2 transition-colors ${isActive ? 'bg-primary/10' : ''}`}
                                aria-current={isActive ? 'true' : undefined}
                            >
                                {timeLabel(line)}
                                <div className={isActive ? 'text-primary font-medium' : ''}>{renderOriginal(line, idx)}</div>
                                {translation[idx]?.text && (
                                    <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{translation[idx].text}</p>
                                )}
                            </div>
                        )
                    })}
                </section>
            ) : (
                <div className="flex-1 grid grid-cols-2 gap-6 min-h-0">
                    <div className="flex flex-col space-y-2 h-[500px]">
                        <h3 className="font-semibold text-lg flex items-center sticky top-0 bg-background/95 z-10 py-2">Letra original</h3>
                        <div className="flex-1 overflow-y-auto pr-4 space-y-4 rounded-md border p-4 shadow-inner bg-muted/10 custom-scrollbar scroll-smooth">
                            {lyrics.map((line, idx) => {
                                const isActive = idx === activeLineIndex
                                return (
                                    <motion.div
                                        key={idx}
                                        ref={(el) => { originalRefs.current[idx] = el }}
                                        initial={{ opacity: 0, x: -10 }}
                                        animate={lineAnimation(isActive)}
                                        transition={{ delay: enterDelay(idx) }}
                                        className={`p-2 rounded transition-colors duration-300 ${isActive ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-primary/5'}`}
                                    >
                                        {timeLabel(line)}
                                        {renderOriginal(line, idx)}
                                    </motion.div>
                                )
                            })}
                        </div>
                    </div>

                    <div className="flex flex-col space-y-2 h-[500px]">
                        <h3 className="font-semibold text-lg flex items-center sticky top-0 bg-background/95 z-10 py-2">Tradução</h3>
                        <div className="flex-1 overflow-y-auto pr-4 space-y-4 rounded-md border p-4 shadow-inner bg-muted/10 custom-scrollbar scroll-smooth">
                            {translation.map((line, idx) => {
                                const isActive = idx === activeLineIndex
                                return (
                                    <motion.div
                                        key={idx}
                                        ref={(el) => { translationRefs.current[idx] = el }}
                                        initial={{ opacity: 0, x: 10 }}
                                        animate={lineAnimation(isActive)}
                                        transition={{ delay: enterDelay(idx) }}
                                        className={`p-2 rounded transition-colors duration-300 ${isActive ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-primary/5'}`}
                                    >
                                        {timeLabel(line)}
                                        <p className="text-base leading-relaxed">{line.text}</p>
                                    </motion.div>
                                )
                            })}
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
