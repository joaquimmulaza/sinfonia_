import React from 'react'
import { Music, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'

const formatDuration = (seconds) => {
    if (!Number.isFinite(seconds)) return null
    const m = Math.floor(seconds / 60)
    const s = Math.round(seconds % 60).toString().padStart(2, '0')
    return `${m}:${s}`
}

export default function CandidateList({ result, onPick, onFallback, fallbackLabel, onBack }) {
    const { candidates = [], identified_title, identified_artist, query } = result
    const heading = identified_title
        ? `Parece ser “${identified_title}”${identified_artist ? ` de ${identified_artist}` : ''}`
        : candidates.length ? 'Escolhe a música certa' : 'Não encontrei a letra desta música'

    return (
        <div className="w-full max-w-2xl mx-auto space-y-4 p-4">
            <div className="space-y-1">
                <h2 className="text-2xl font-bold tracking-tight">{heading}</h2>
                {query && <p className="text-sm text-muted-foreground">Pesquisa: {query}</p>}
            </div>

            {candidates.length > 0 && (
                <ul className="space-y-2" aria-label="Resultados">
                    {candidates.map((track) => (
                        <li key={track.id}>
                            <button
                                type="button"
                                onClick={() => onPick(track)}
                                className="w-full text-left flex items-center gap-4 rounded-lg border border-border bg-card/60 p-4 hover:border-primary/50 hover:bg-primary/5 transition-colors"
                            >
                                <Music className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
                                <span className="flex-1 min-w-0">
                                    <span className="block font-semibold truncate">{track.title}</span>
                                    <span className="block text-sm text-muted-foreground truncate">
                                        {track.artist}{track.album ? ` · ${track.album}` : ''}
                                    </span>
                                </span>
                                <span className="flex flex-col items-end gap-1 text-xs text-muted-foreground shrink-0">
                                    {formatDuration(track.duration) && (
                                        <span className="flex items-center gap-1"><Clock className="w-3 h-3" aria-hidden="true" />{formatDuration(track.duration)}</span>
                                    )}
                                    <span className={track.synced ? 'text-primary font-medium' : ''}>{track.synced ? 'Sincronizada' : 'Só texto'}</span>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
                {onFallback && (
                    <Button type="button" variant="outline" onClick={onFallback}>
                        {fallbackLabel || 'Não é nenhuma destas'}
                    </Button>
                )}
                <Button type="button" variant="ghost" onClick={onBack}>Voltar</Button>
            </div>
        </div>
    )
}
