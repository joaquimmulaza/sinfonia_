import React, { useMemo, useState } from 'react'
import { cardOf, historyOf, shortDate } from '@/lib/challengeHistory'
import { renderResultCard } from '@/lib/challengeCard'
import { cardFileName } from '@/lib/shareCard'
import { CaretDown, DownloadIcon } from '../icons'
import { songKey } from '@/lib/progress'

const FORMATS = [
    ['story', 'Story', '9:16'],
    ['feed', 'Feed', '4:5'],
]
const PAGE = 30

function save(blob, name) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// The Histórico: the challenges played on this phone, each with its card ready to download again.
// Closed until opened, next to the Caderno, so it never crowds the start screen.
export default function ChallengeHistory({ progress, inline = false, song = null }) {
    const total = progress?.plays?.length || 0
    const [shown, setShown] = useState(PAGE)
    const entries = useMemo(() => {
        const all = historyOf(progress, { limit: song ? 500 : shown })
        return song ? all.filter((e) => songKey(e) === song).slice(0, shown) : all
    }, [progress, shown, song])
    const Wrap = inline ? 'div' : 'details'
    const soft = inline ? 'bg-card' : 'bg-background/60'
    const [busy, setBusy] = useState('')
    const [status, setStatus] = useState('')
    if (!entries.length) return inline ? <p className="text-sm text-muted-foreground">Os desafios que fizeres ficam aqui, com a imagem para descarregar outra vez.</p> : null

    const download = async (entry, format) => {
        const key = `${entry.id}-${format}`
        setBusy(key)
        setStatus('')
        try {
            const blob = await renderResultCard(cardOf(entry), format)
            save(blob, cardFileName({ title: entry.title }, `desafio-${format}`))
            setStatus('Imagem guardada.')
        } catch {
            setStatus('Não deu para fazer a imagem. Tenta outra vez.')
        } finally {
            setBusy('')
        }
    }

    return (
        <Wrap className={inline ? 'flex w-full flex-col' : 'group mx-auto w-full max-w-md rounded-voice bg-card'}>
            {!inline && <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                <span>
                    <span className="block font-semibold">Os teus desafios</span>
                    <span className="block text-sm text-muted-foreground">
                        {total} {total === 1 ? 'desafio' : 'desafios'} · imagens para descarregar
                    </span>
                </span>
                <CaretDown size={18} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
            </summary>}
            <ul className={`flex flex-col gap-2 ${inline ? '' : 'px-4 pb-4'}`}>
                {entries.map((e) => (
                    <li key={e.id} className={`flex flex-col gap-2 rounded-voice ${soft} p-3`}>
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0">
                                <span className="block truncate font-medium" dir="auto">{e.title || 'Música'}</span>
                                <span className="block truncate text-sm text-muted-foreground" dir="auto">{[e.artist, shortDate(e.at)].filter(Boolean).join(' · ')}</span>
                            </span>
                            <span className="shrink-0 text-sm text-muted-foreground">
                                {e.theirs ? 'Encontro · ' : ''}{e.correct} de {e.total}
                            </span>
                        </div>
                        {e.results.length > 0 && (
                            <div className="flex gap-1" aria-hidden="true">
                                {e.results.map((r, i) => (
                                    <i key={i} className={`h-3 w-5 rounded-[4px_4px_4px_1px] ${r === 'missed' ? 'shadow-[inset_0_0_0_1.5px_hsl(var(--border))]' : r === 'second' ? 'bg-tongue' : 'bg-under'}`} />
                                ))}
                            </div>
                        )}
                        <div className="flex gap-2">
                            {FORMATS.map(([format, label, ratio]) => (
                                <button key={format} type="button" onClick={() => download(e, format)} disabled={busy === `${e.id}-${format}`}
                                    aria-label={`Descarregar imagem em ${label} (${ratio}) de ${e.title || 'esta música'}`}
                                    className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full text-sm font-medium text-tongue shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable disabled:opacity-60">
                                    <DownloadIcon size={16} /> {label} <span className="text-muted-foreground">{ratio}</span>
                                </button>
                            ))}
                        </div>
                    </li>
                ))}
            </ul>
            {total > entries.length && (
                <button type="button" onClick={() => setShown((n) => n + PAGE)}
                    className="mx-4 mb-3 flex min-h-[44px] w-[calc(100%-2rem)] items-center justify-center rounded-full text-sm font-medium text-tongue shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable">
                    Mostrar mais
                </button>
            )}
            <p role="status" aria-live="polite" className="px-4 pb-3 text-sm text-muted-foreground">{status}</p>
        </Wrap>
    )
}
