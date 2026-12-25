import React, { useEffect, useRef } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Close, Trash } from '../icons'
import { DURATION, EASE_SHEET } from '@/lib/motion'

// The song's own menu (proposal B, three dots in the header). Deleting lives here and not as a bin
// on every saved row, which a thumb hits by mistake (Grok's review). It asks nothing: the start
// screen offers «Desfazer» for 5 seconds (Cooper, About Face: undo in place of a confirmation).
export default function SongMenu({ title, subtitle, onDelete, onClose }) {
    const reduce = useReducedMotion()
    const first = useRef(null)
    useEffect(() => {
        first.current?.focus()
        const onKey = (e) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])
    return (
        <div className="fixed inset-0 z-40">
            <motion.div className="absolute inset-0 bg-background" onClick={onClose}
                initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} exit={{ opacity: 0 }} transition={{ duration: DURATION.enter }} />
            <motion.div role="dialog" aria-modal="true" aria-label="Opções da música"
                initial={reduce ? { opacity: 0 } : { y: '100%' }} animate={reduce ? { opacity: 1 } : { y: 0 }}
                exit={reduce ? { opacity: 0 } : { y: '100%', transition: { duration: DURATION.exit + 0.15, ease: EASE_SHEET } }}
                transition={{ duration: DURATION.sheet, ease: EASE_SHEET }}
                className="absolute inset-x-0 bottom-0 mx-auto flex max-w-md flex-col gap-1 rounded-t-[28px] bg-card px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-3 lg:bottom-6 lg:rounded-[28px]">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 pt-1">
                        <p className="truncate text-[17px] font-semibold">{title}</p>
                        {subtitle && <p className="truncate text-sm text-muted-foreground">{subtitle}</p>}
                    </div>
                    <button type="button" onClick={onClose} aria-label="Fechar" className="grid h-11 w-11 shrink-0 place-items-center rounded-full pressable"><Close size={20} /></button>
                </div>
                <button ref={first} type="button" onClick={onDelete}
                    className="mt-2 flex min-h-[52px] items-center gap-3 border-t border-border text-left text-[16px] pressable">
                    <Trash size={20} /> Apagar do telemóvel
                </button>
                <p className="text-sm leading-relaxed text-muted-foreground">Sai da lista. O nível, as expressões e os desafios ficam no teu caderno, e tens 5 segundos para desfazer.</p>
            </motion.div>
        </div>
    )
}
