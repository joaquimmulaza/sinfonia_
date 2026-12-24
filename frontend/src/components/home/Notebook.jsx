import React, { useMemo, useState } from 'react'
import { notebookOf } from '@/lib/progress'
import { languages } from '@/lib/songInput'
import { CaretDown } from '../icons'

const languageLabel = (name) => languages.find((l) => l.name === name)?.label || name

// The Caderno: the expressions understood in the challenges, with the line they came from.
// One quiet place on the start screen, closed until opened, so it never crowds the music.
export default function Notebook({ progress }) {
    const all = useMemo(() => notebookOf(progress), [progress])
    const [filter, setFilter] = useState('all')
    if (!all.length) return null
    const langs = [...new Set(all.map((e) => e.lang).filter(Boolean))]
    const toReview = all.filter((e) => e.toReview).length
    const shown = filter === 'review' ? all.filter((e) => e.toReview) : filter === 'all' ? all : all.filter((e) => e.lang === filter)
    const chips = [['all', 'Todas'], ...langs.map((l) => [l, languageLabel(l)]), ...(toReview ? [['review', 'A rever']] : [])]
    const langCount = langs.length
    return (
        <details className="group mx-auto w-full max-w-md rounded-voice bg-card">
            <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                <span>
                    <span className="block font-semibold">O teu caderno</span>
                    <span className="block text-sm text-muted-foreground">
                        {all.length} {all.length === 1 ? 'expressão' : 'expressões'}{langCount > 1 ? ` · ${langCount} línguas` : ''}{toReview ? ` · ${toReview} a rever` : ''}
                    </span>
                </span>
                <CaretDown size={18} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <div className="flex flex-col gap-3 px-4 pb-4">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar o caderno">
                    {chips.map(([id, label]) => (
                        <button key={id} type="button" onClick={() => setFilter(id)} aria-pressed={filter === id}
                            className={`min-h-[36px] rounded-full px-3 text-sm ${filter === id ? 'bg-foreground font-medium text-background' : 'bg-background/60 text-muted-foreground'}`}>
                            {label}
                        </button>
                    ))}
                </div>
                <ul className="flex flex-col gap-2">
                    {shown.map((e) => (
                        <li key={`${e.phrase}-${e.title}`} className="flex flex-col gap-0.5 rounded-voice bg-background/60 px-3 py-2.5">
                            <span className="font-semibold underline decoration-under decoration-dotted decoration-2 underline-offset-4" dir="auto">{e.phrase}</span>
                            <span className="font-serif text-[17px] leading-snug text-tongue" dir="auto">{e.meaning}</span>
                            {e.line && <span className="text-sm leading-snug text-muted-foreground" dir="auto">«{e.line}»</span>}
                            <span className="text-xs text-muted-foreground">
                                {[e.title, e.artist].filter(Boolean).join(' · ')}
                                {e.toReview && <span className="text-under"> · volta na próxima vez</span>}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        </details>
    )
}
