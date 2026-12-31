import React from 'react'
import { CaretLeft } from './icons'

const formatDuration = (seconds) => {
    if (!Number.isFinite(seconds)) return null
    const m = Math.floor(seconds / 60)
    const s = Math.round(seconds % 60).toString().padStart(2, '0')
    return `${m}:${s}`
}

// "Which of these is yours?": a short list with artist and length. The list appears all at once,
// without a cascade; the chosen row takes the stage colour before the app moves on.
export default function Candidates({ result, onPick, onFallback, fallbackLabel, onBack, onSearchByName, fromLink = false }) {
    const { candidates = [], identified_title, identified_artist, query, recognized, message, status } = result
    // A sent excerpt that could not be recognised with certainty: say so, never a guess.
    const unrecognised = recognized === false
    const heading = unrecognised ? 'Não reconhecemos esta música' : identified_title
        ? `Parece ser “${identified_title}”${identified_artist ? ` de ${identified_artist}` : ''}`
        : candidates.length ? (status === 'ambiguous' || !status ? (message || 'Encontrámos algumas versões. Qual é a tua?') : (message || 'Qual destas é a tua?'))
            : fromLink ? 'Encontrámos a música, mas ainda não temos a letra desta versão.'
                : (message || 'Não encontrámos esta música com esse nome. Tenta título e artista, ou cola um link.')

    return (
        <div className="mx-auto flex w-full max-w-md flex-col gap-4">
            <div className="flex items-center gap-1">
                <button type="button" onClick={onBack} aria-label="Voltar"
                    className="-ml-2 grid h-11 w-11 place-items-center rounded-full pressable hover:bg-card">
                    <CaretLeft />
                </button>
                <h1 className="text-xl font-semibold leading-tight">{heading}</h1>
            </div>
            {query && <p className="-mt-2 text-sm text-muted-foreground">Pesquisa: {query}</p>}

            {unrecognised && (
                <p className="-mt-1 leading-relaxed text-muted-foreground">
                    Não ouvimos o suficiente neste excerto para ter a certeza, e preferimos não adivinhar.
                </p>
            )}

            {unrecognised && onSearchByName && (
                <button type="button" onClick={onSearchByName}
                    className="min-h-[52px] rounded-full bg-primary text-[17px] font-semibold text-primary-foreground pressable">
                    Pesquisar pelo nome
                </button>
            )}

            {candidates.length > 0 && (
                <ul className="flex flex-col gap-2" aria-label="Resultados">
                    {candidates.map((track) => (
                        <li key={track.id}>
                            <button type="button" onClick={() => onPick(track)}
                                className="flex w-full items-center gap-3 rounded-voice border-[1.5px] border-transparent bg-card px-4 py-3 text-left pressable hover:border-foreground/60">
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">{track.title}</span>
                                    <span className="block truncate text-sm text-muted-foreground">
                                        {track.artist}{track.album ? ` · ${track.album}` : ''}
                                    </span>
                                </span>
                                <span className="flex shrink-0 flex-col items-end text-xs tabular-nums text-muted-foreground">
                                    {formatDuration(track.duration) && <span>{formatDuration(track.duration)}</span>}
                                    {track.version_label && <span>{track.version_label}</span>}
                                    <span className={track.synced ? 'text-tongue' : ''}>
                                        {track.has_lyrics === false ? 'Procurar letra' : track.synced ? 'Com tempos' : 'Só texto'}
                                    </span>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {!candidates.length && !onFallback && (
                <p className="text-muted-foreground">
                    {fromLink
                        // The link was read, but the lyrics database has nothing for it: don't ask for the link again.
                        ? 'Esta música ainda não está na base de letras que usamos. Se tiveres o ficheiro, carrega-o para a app a ouvir.'
                        : status === 'unavailable'
                            ? 'Tenta novamente daqui a pouco. A pesquisa continua preenchida.'
                            : 'Tenta título e artista, ou cola um link.'}
                </p>
            )}

            {onFallback && (
                <button type="button" onClick={onFallback}
                    className="min-h-[48px] rounded-full px-5 font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable hover:bg-card">
                    {fallbackLabel || 'Não é nenhuma destas'}
                </button>
            )}
        </div>
    )
}
