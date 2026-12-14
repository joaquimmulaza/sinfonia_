import React from 'react'
import { Trash } from '../icons'
import { languages } from '@/lib/songInput'

const languageLabel = (name) => languages.find((l) => l.name === name)?.label || name

const SWATCHES = ['bg-primary', 'bg-tongue', 'bg-under']

// The last analyses, kept on the phone so they open without internet.
export default function SavedList({ items, onOpen, onRemove }) {
    if (!items.length) return null
    return (
        <section className="mx-auto w-full max-w-md" aria-labelledby="saved-heading">
            <h2 id="saved-heading" className="mb-1 mt-4 text-sm text-muted-foreground">As tuas músicas, também sem internet</h2>
            <ul className="flex flex-col">
                {items.map((item, i) => (
                    <li key={item.id} className="flex items-center gap-1">
                        <button type="button" onClick={() => onOpen(item.id)}
                            className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 rounded-voice px-1 py-2 text-left transition-colors duration-150 hover:bg-card">
                            <span aria-hidden="true" className={`h-10 w-10 shrink-0 rounded-voice ${SWATCHES[i % SWATCHES.length]}`} />
                            <span className="min-w-0">
                                <span className="block truncate font-medium">{item.title}</span>
                                <span className="block truncate text-sm text-muted-foreground">{[item.artist, languageLabel(item.language)].filter(Boolean).join(' · ')}</span>
                            </span>
                        </button>
                        <button type="button" onClick={() => onRemove(item.id)} aria-label={`Apagar ${item.title}`}
                            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-card hover:text-foreground">
                            <Trash size={18} />
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    )
}
