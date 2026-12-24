import React, { useEffect, useRef } from 'react'
import { motion, useDragControls, useIsPresent, useReducedMotion } from 'framer-motion'
import { Close, ShareIcon } from '../icons'

// "Este verso": the line, its translation and its expressions, with a way to start the song there.
// On a phone it rises from the bottom of the lyrics area and stops above the player, so the video
// is never covered (400 ms, the iOS sheet curve); drag it down or press Fechar to close.
// It leaves the way it came; the parent keeps it in an AnimatePresence.
// On a computer it sits in the right column, under the player. "Partilhar este verso" makes a card.
export default function VerseSheet({ verse, variant, onClose, onSync, syncLabel, onShare }) {
    const reduce = useReducedMotion()
    const closeRef = useRef(null)
    const drag = useDragControls()
    const present = useIsPresent()
    const gone = { inert: !present, 'aria-hidden': present ? undefined : true }

    useEffect(() => {
        closeRef.current?.focus({ preventScroll: true })
    }, [verse?.index])

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    if (!verse) return null
    const body = (
        <>
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <p className="text-sm text-muted-foreground">Este verso</p>
                    <p dir="auto" className="mt-1 text-xl font-semibold leading-snug">{verse.text}</p>
                    {verse.translation && <p dir="auto" className="mt-1 font-serif text-xl leading-snug text-tongue">{verse.translation}</p>}
                </div>
                <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar"
                    className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center pressable rounded-full hover:bg-background/40">
                    <Close size={20} />
                </button>
            </div>
            {verse.expressions.length > 0 && (
                <ul className="mt-3 flex flex-col gap-2">
                    {verse.expressions.map((e) => (
                        <li key={e.phrase} className="rounded-voice bg-background/50 p-3">
                            <span className="block font-medium text-under">{e.phrase}</span>
                            <span className="font-serif text-lg leading-snug">{e.explanation}</span>
                        </li>
                    ))}
                </ul>
            )}
            {onSync && (
                <button type="button" onClick={() => { onSync(verse.index); onClose() }}
                    className="mt-4 min-h-[48px] w-full rounded-full bg-primary font-semibold text-primary-foreground pressable">
                    {syncLabel}
                </button>
            )}
            {onShare && (
                <button type="button" onClick={() => onShare(verse.index)}
                    className={`${onSync ? 'mt-2' : 'mt-4'} flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full font-semibold shadow-[inset_0_0_0_1.5px_hsl(var(--border))] transition-transform duration-150 ease-out hover:bg-background/40 active:scale-[0.97]`}>
                    <ShareIcon size={20} /> Partilhar este verso
                </button>
            )}
        </>
    )

    if (variant === 'panel') {
        return (
            <motion.section role="dialog" aria-label="Este verso" {...gone}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reduce ? 0 : 8, transition: { duration: 0.15 } }}
                transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
                className="rounded-voice bg-card p-4">
                {body}
            </motion.section>
        )
    }

    return (
        <>
            <motion.div aria-hidden="true" onClick={onClose}
                initial={{ opacity: 0 }} animate={{ opacity: 0.4 }} exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                className={`absolute inset-0 z-20 bg-[#05061a] ${present ? '' : 'pointer-events-none'}`} />
            <motion.section role="dialog" aria-label="Este verso" aria-modal="true" {...gone}
                drag={reduce ? false : 'y'} dragControls={drag} dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 1 }}
                onDragEnd={(_, info) => { if (info.offset.y > 90 || info.velocity.y > 500) onClose() }}
                initial={reduce ? { opacity: 0 } : { y: '100%' }}
                animate={reduce ? { opacity: 1 } : { y: 0 }}
                exit={reduce ? { opacity: 0 } : { y: '100%', transition: { duration: 0.3, ease: [0.32, 0.72, 0, 1] } }}
                transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                className="absolute inset-x-0 bottom-0 z-30 max-h-[85%] overflow-y-auto rounded-t-[28px] bg-card px-5 pb-5 pt-2">
                <div onPointerDown={(e) => drag.start(e)} className="-mx-5 flex h-6 cursor-grab touch-none items-center justify-center">
                    <span aria-hidden="true" className="h-[5px] w-10 rounded-full bg-[#4b5190]" />
                </div>
                {body}
            </motion.section>
        </>
    )
}
