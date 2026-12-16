import React from 'react'
import { CaretLeft, Warning } from './icons'

// When the app could not listen to the video: the same alert card as the home screen's errors,
// then the two ways that can still work. A file the user has is heard directly; a name may find
// the song under another title. When the failure may pass by itself (Gemini busy), trying again comes first.
const PRIMARY = 'min-h-[52px] rounded-full bg-primary text-[17px] font-semibold text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100'
const GHOST = 'min-h-[48px] rounded-full px-5 font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] transition-colors duration-150 hover:bg-card'

export default function ListenFailed({ message, onRetry, onBack, onUpload, onSearchByName }) {
    return (
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4">
            <div className="flex items-center gap-1">
                <button type="button" onClick={onBack} aria-label="Voltar"
                    className="-ml-2 grid h-11 w-11 place-items-center rounded-full transition-colors duration-150 hover:bg-card">
                    <CaretLeft />
                </button>
                <h1 className="text-xl font-semibold leading-tight">Não encontrámos a letra desta música</h1>
            </div>
            <div role="alert" className="flex items-start gap-3 rounded-reply bg-card p-4">
                <Warning className="mt-0.5 shrink-0 text-under" />
                <div>
                    <p className="font-semibold">Não conseguimos ouvir este vídeo</p>
                    <p className="text-sm leading-relaxed text-muted-foreground">{message}</p>
                </div>
            </div>
            <div className="mt-auto flex flex-col gap-2.5 pt-4">
                {onRetry && (
                    <button type="button" onClick={onRetry} className={PRIMARY}>Tentar outra vez</button>
                )}
                <button type="button" onClick={onUpload} className={onRetry ? GHOST : PRIMARY}>
                    Carregar o ficheiro
                </button>
                <button type="button" onClick={onSearchByName} className={GHOST}>
                    Pesquisar pelo nome
                </button>
            </div>
        </div>
    )
}
