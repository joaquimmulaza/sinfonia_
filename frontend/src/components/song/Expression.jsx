import React, { useEffect, useRef } from 'react'
import { motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { splitByExpressions } from '@/lib/expressions'
import { Close } from '../icons'

const plain = (part) => part.text

// A lyric line where idioms and slang carry a dotted yellow underline; tapping one opens its note.
// `renderPart` draws the text of each part, for the karaoke to fill it as it is sung.
export function ExpressionText({ text, expressions = [], openPhrase, onOpen, renderPart = plain, buttonClassName = '' }) {
    return (
        <>
            {splitByExpressions(text, expressions).map((part, i) =>
                part.expression ? (
                    <button key={i} type="button"
                        onClick={(e) => { e.stopPropagation(); onOpen(part.expression) }}
                        aria-expanded={openPhrase === part.expression.phrase}
                        className={`text-inherit underline decoration-under/80 decoration-dotted decoration-[2.5px] underline-offset-[5px] hover:decoration-under ${buttonClassName}`}>
                        {renderPart(part, i)}
                    </button>
                ) : (
                    <React.Fragment key={i}>{renderPart(part, i)}</React.Fragment>
                )
            )}
        </>
    )
}

// The note grows out of the line it explains: from 96%, origin top left, 200 ms to open.
// It lives inside the lyrics, so it can never sit behind the player; once open it scrolls into view.
export function ExpressionNote({ expression, onClose }) {
    const reduce = useReducedMotion()
    const present = useIsPresent()
    const ref = useRef(null)
    useEffect(() => {
        try { navigator.vibrate?.(10) } catch { /* not supported */ }
        ref.current?.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    }, [expression?.phrase, reduce])
    if (!expression) return null
    return (
        <motion.div ref={ref} role="note" inert={!present} aria-hidden={present ? undefined : true}
            initial={{ opacity: 0, scale: reduce ? 1 : 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reduce ? 1 : 0.96, transition: { duration: 0.15 } }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            style={{ transformOrigin: '0 0' }}
            onClick={(e) => e.stopPropagation()}
            className="relative mt-2 rounded-[0.375rem_1.375rem_1.375rem_1.375rem] bg-foreground py-3 pl-4 pr-12 text-left text-background">
            <p className="font-semibold">{expression.phrase}</p>
            <p className="font-serif text-lg leading-snug text-[#2d3266]">{expression.explanation}</p>
            <button type="button" onClick={onClose} aria-label="Fechar explicação"
                className="absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full text-[#2d3266] hover:bg-black/5">
                <Close size={18} />
            </button>
        </motion.div>
    )
}
