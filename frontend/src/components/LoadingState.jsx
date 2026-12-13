import React, { useState, useEffect } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { EncontroThinking } from './brand/Encontro'

const defaultMessages = [
    'A ouvir a música...',
    'A traduzir a letra...',
    'À procura do sentido...',
]

export default function LoadingState({ messages = defaultMessages }) {
    const loadingMessages = messages.length ? messages : defaultMessages
    const [messageIndex, setMessageIndex] = useState(0)
    const reduce = useReducedMotion()

    useEffect(() => {
        setMessageIndex(0)
    }, [loadingMessages])

    useEffect(() => {
        const interval = setInterval(() => {
            setMessageIndex((prev) => (prev + 1) % loadingMessages.length)
        }, 2200) // one full meeting of the shapes per message
        return () => clearInterval(interval)
    }, [loadingMessages.length])

    return (
        <div className="flex flex-col items-center justify-center h-full gap-8 p-12">
            <EncontroThinking size={128} />
            <div className="w-full max-w-lg relative flex items-center justify-center min-h-[3rem]" role="status" aria-live="polite">
                <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                        key={messageIndex}
                        initial={{ opacity: 0, y: reduce ? 0 : 6 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: [0.23, 1, 0.32, 1] } }}
                        exit={{ opacity: 0, transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] } }}
                        className="text-lg md:text-xl font-medium text-center text-muted-foreground"
                    >
                        {loadingMessages[messageIndex % loadingMessages.length]}
                    </motion.p>
                </AnimatePresence>
            </div>
        </div>
    )
}
