import React, { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { EncontroThinking } from './brand/Encontro'

const EASE = [0.23, 1, 0.32, 1]
const DEFAULT_MESSAGES = ['A ouvir a música', 'À procura do sentido']

// While the app works: the two shapes drift apart and meet again, and the line under them says the
// step in progress, changing once per meeting (2.2 s). Cancelar is always there.
// note: one fixed line on why this takes longer. video: the YouTube video being listened to, with
// "Não é esta" (onNotThis) when the app chose it itself (a Spotify link).
export default function Waiting({ messages = DEFAULT_MESSAGES, onCancel, note, video, onNotThis }) {
    const list = messages.length ? messages : DEFAULT_MESSAGES
    const [index, setIndex] = useState(0)
    const reduce = useReducedMotion()

    // A new list (even with the same lines, as after «Tentar outra vez») starts from its first line.
    const listKey = list.join('|')
    useEffect(() => setIndex(0), [listKey])
    useEffect(() => {
        const timer = setInterval(() => setIndex((i) => (i + 1) % list.length), 2200)
        return () => clearInterval(timer)
    }, [list.length])

    return (
        <div className="flex flex-1 flex-col items-center justify-center gap-8 p-8">
            <EncontroThinking size={132} />
            <div className="flex flex-col items-center gap-2">
            <div role="status" aria-live="polite" className="flex min-h-[2rem] items-center justify-center">
                <AnimatePresence mode="wait" initial={false}>
                    <motion.p key={`${listKey}:${index}`}
                        initial={{ opacity: 0, y: reduce ? 0 : 6 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE } }}
                        exit={{ opacity: 0, y: reduce ? 0 : -6, transition: { duration: 0.15, ease: EASE } }}
                        className="text-center text-lg text-muted-foreground">
                        {list[index % list.length].replace(/\.\.\.$/, '')}
                    </motion.p>
                </AnimatePresence>
            </div>
            {note && <p className="max-w-[300px] text-center text-sm leading-relaxed text-muted-foreground">{note}</p>}
            </div>
            {video && (
                <div className="flex w-full max-w-sm items-center gap-3 rounded-voice bg-card py-2.5 pl-2.5 pr-2 text-left">
                    <img src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="" width="64" height="36"
                        className="h-9 w-16 shrink-0 rounded-lg bg-black object-cover" />
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-medium">{video.title}</p>
                        {video.channel && <p className="truncate text-[13px] text-muted-foreground">{video.channel}</p>}
                    </div>
                    {onNotThis && (
                        <button type="button" onClick={onNotThis}
                            className="min-h-[44px] shrink-0 rounded-full px-3 text-sm font-medium text-tongue pressable hover:bg-background/40">
                            Não é esta
                        </button>
                    )}
                </div>
            )}
            {onCancel && (
                <button type="button" onClick={onCancel}
                    className="min-h-[44px] rounded-full px-5 text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable hover:text-foreground">
                    Cancelar
                </button>
            )}
        </div>
    )
}
