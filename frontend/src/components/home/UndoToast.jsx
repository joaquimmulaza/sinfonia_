import React, { useEffect } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { DURATION, EASE_OUT } from '@/lib/motion'

export const UNDO_MS = 5000

// «Apagada» with «Desfazer» for 5 seconds, in place of a confirmation dialog (Cooper, About Face:
// undo instead of asking). Announced politely, and it stays while focus is on it.
export default function UndoToast({ title, onUndo, onDone }) {
    const reduce = useReducedMotion()
    useEffect(() => {
        const timer = setTimeout(onDone, UNDO_MS)
        return () => clearTimeout(timer)
    }, [onDone])
    return (
        <motion.div role="status" aria-live="polite"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0, transition: { duration: DURATION.enter, ease: EASE_OUT } }}
            exit={{ opacity: 0, transition: { duration: DURATION.exit, ease: EASE_OUT } }}
            className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center gap-3 rounded-voice bg-accent px-4 py-2 shadow-lg">
            <p className="min-w-0 flex-1 truncate text-[15px]">«{title}» saiu da lista</p>
            <button type="button" onClick={onUndo} className="min-h-[44px] shrink-0 rounded-full px-3 font-semibold text-tongue pressable">Desfazer</button>
        </motion.div>
    )
}
