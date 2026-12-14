import React, { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { EncontroThinking } from './brand/Encontro'

const DEFAULT_MESSAGES = ['A ouvir a música', 'A traduzir a letra', 'À procura do sentido']

// While the app works: the two shapes drift apart and meet again, and the line under them says the
// step in progress, changing once per meeting (2.2 s). Cancelar is always there.
export default function Waiting({ messages = DEFAULT_MESSAGES, onCancel }) {
    const list = messages.length ? messages : DEFAULT_MESSAGES
    const [index, setIndex] = useState(0)
    const reduce = useReducedMotion()

    useEffect(() => setIndex(0), [list])
    useEffect(() => {
        const timer = setInterval(() => setIndex((i) => (i + 1) % list.length), 2200)
        return () => clearInterval(timer)
    }, [list.length])

    return (
        <div className="flex flex-1 flex-col items-center justify-center gap-8 p-8">
            <EncontroThinking size={132} />
            <div role="status" aria-live="polite" className="flex min-h-[2rem] items-center justify-center">
                <AnimatePresence mode="wait" initial={false}>
                    <motion.p key={index}
                        initial={{ opacity: 0, y: reduce ? 0 : 6 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: [0.23, 1, 0.32, 1] } }}
                        exit={{ opacity: 0, transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] } }}
                        className="text-center text-lg text-muted-foreground">
                        {list[index % list.length].replace(/\.\.\.$/, '')}
                    </motion.p>
                </AnimatePresence>
            </div>
            {onCancel && (
                <button type="button" onClick={onCancel}
                    className="min-h-[44px] rounded-full px-5 text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--border))] transition-colors duration-150 hover:text-foreground">
                    Cancelar
                </button>
            )}
        </div>
    )
}
