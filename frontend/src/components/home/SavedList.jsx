import React from 'react'
import { CaretRight } from '../icons'
import { languages } from '@/lib/songInput'
import { SONG_LEVELS } from '@/lib/progress'
import LevelMark from '../song/LevelMark'

const languageLabel = (name) => languages.find((l) => l.name === name)?.label || name

// The saved songs, each with its level (proposal B: the progress lives with the song it belongs to).
// No bin on every row: deleting is in the song's own menu, with «Desfazer» (Grok's review).
export default function SavedList({ items, levels = {}, onOpen, showLevels = true }) {
    if (!items.length) return null
    return (
        <section className="w-full" aria-labelledby="saved-heading">
            <h2 id="saved-heading" className="mb-1 text-sm text-muted-foreground">As tuas músicas, também sem internet</h2>
            <ul className="flex flex-col">
                {items.map((item) => {
                    const level = levels[item.id]
                    return (
                        <li key={item.id} className="border-b border-border last:border-b-0">
                            <button type="button" onClick={() => onOpen(item.id)}
                                className="flex min-h-[60px] w-full items-center gap-3 rounded-voice py-2 text-left pressable hover:bg-card">
                                {showLevels && (
                                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-voice bg-card">
                                        <LevelMark level={level || 'none'} size={30} />
                                    </span>
                                )}
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">{item.title}</span>
                                    <span className="block truncate text-sm text-muted-foreground">
                                        {[showLevels ? (level ? SONG_LEVELS[level] : 'Ainda sem desafio') : null, item.artist, languageLabel(item.language)].filter(Boolean).join(' · ')}
                                    </span>
                                </span>
                                <CaretRight size={18} className="shrink-0 text-muted-foreground" />
                            </button>
                        </li>
                    )
                })}
            </ul>
        </section>
    )
}
