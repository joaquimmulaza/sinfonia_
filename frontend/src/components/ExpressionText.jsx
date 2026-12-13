import React from 'react'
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
                        className="underline decoration-dotted decoration-2 underline-offset-4 decoration-primary/60 hover:decoration-primary text-inherit"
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
    if (!expression) return null
    return (
        <div role="note" className="mt-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm text-foreground">
            <div className="flex items-start justify-between gap-2">
                <p><span className="font-semibold">“{expression.phrase}”</span>: {expression.explanation}</p>
                <button type="button" onClick={onClose} aria-label="Fechar explicação" className="-m-2 h-11 w-11 shrink-0 flex items-center justify-center text-lg text-muted-foreground hover:text-foreground">×</button>
            </div>
        </div>
    )
}
