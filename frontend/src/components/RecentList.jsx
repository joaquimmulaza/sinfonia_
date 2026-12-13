import React from 'react'
import { History, X } from 'lucide-react'

export default function RecentList({ items, onOpen, onRemove }) {
    if (!items.length) return null
    return (
        <section className="w-full max-w-2xl mx-auto px-4 space-y-2" aria-labelledby="recent-heading">
            <h3 id="recent-heading" className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <History className="w-4 h-4" aria-hidden="true" /> Análises recentes (disponíveis offline)
            </h3>
            <ul className="space-y-1">
                {items.map((item) => (
                    <li key={item.id} className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => onOpen(item.id)}
                            className="flex-1 min-h-[44px] text-left rounded-voice px-3 py-2 hover:bg-card transition-colors duration-150 truncate"
                        >
                            <span className="font-medium">{item.title}</span>
                            {item.artist && <span className="text-muted-foreground"> · {item.artist}</span>}
                            <span className="text-xs text-muted-foreground"> · {item.language}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => onRemove(item.id)}
                            aria-label={`Apagar ${item.title}`}
                            className="h-11 w-11 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-card"
                        >
                            <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    )
}
