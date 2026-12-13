import React from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { splitByExpressions } from '@/lib/expressions'

// A lyric line where idioms and slang are underlined; tapping one calls onOpen(expression).
export default function ExpressionText({ text, expressions = [], openPhrase, onOpen }) {
    if (!expressions.length) return <>{text}</>
    return (
        <>
            {splitByExpressions(text, expressions).map((part, i) =>
                part.expression ? (
                    <button
                        key={i}
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation()
                            onOpen(part.expression)
                        }}
                        aria-expanded={openPhrase === part.expression.phrase}
                        title="Ver o significado"
                        className="underline decoration-dotted decoration-2 underline-offset-[6px] decoration-under/70 hover:decoration-under text-inherit"
                    >
                        {part.text}
                    </button>
                ) : (
                    <React.Fragment key={i}>{part.text}</React.Fragment>
                )
            )}
        </>
    )
}

export function ExpressionNote({ expression, onClose }) {
    const reduce = useReducedMotion()
    if (!expression) return null
    // Grows from the line it explains (origin top left), from 96% and never from zero.
    return (
        <motion.div role="note"
            initial={{ opacity: 0, scale: reduce ? 1 : 0.96, y: reduce ? 0 : -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            style={{ transformOrigin: '0 0' }}
            className="mt-2 rounded-[0.375rem_1.5rem_1.5rem_1.5rem] bg-card p-4 text-foreground">
            <div className="flex items-start justify-between gap-2">
                <p className="text-base"><span className="font-semibold text-under">{expression.phrase}</span><span className="block font-serif italic text-lg leading-snug text-foreground/90">{expression.explanation}</span></p>
                <button type="button" onClick={onClose} aria-label="Fechar explicação" className="-m-2 h-11 w-11 shrink-0 flex items-center justify-center text-lg text-muted-foreground hover:text-foreground">×</button>
            </div>
        </motion.div>
    )
}
