import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { SearchIcon, LinkIcon, UploadIcon, KaraokeIcon, MusicNote, Warning, Close } from '../icons'
import { languages, isAudioFile, LINK_PATTERN, linkKind } from '@/lib/songInput'
import { DURATION, EASE_OUT } from '@/lib/motion'

// Arrow up, Phosphor regular: the one action once there is something to look for.
const ArrowUp = ({ size = 20 }) => (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false">
        <path d="M205.66,117.66a8,8,0,0,1-11.32,0L136,59.31V216a8,8,0,0,1-16,0V59.31L61.66,117.66a8,8,0,0,1-11.32-11.32l72-72a8,8,0,0,1,11.32,0l72,72A8,8,0,0,1,205.66,117.66Z" />
    </svg>
)

// The start screen's one field (proposal B): a song's name or a link, recognised by itself, so
// there are no tabs to choose between (one choice in place of three; Saffer, feedback next to the
// trigger). Empty, it offers a file and listening around you; with something in it, those two give
// way to the one orange action.
export default function Home({ onAnalyze, onFileChosen, initialMode = 'search', onDetect, error = '', onRetry, offline = false }) {
    const reduce = useReducedMotion()
    const [language, setLanguage] = useState(languages[1]) // Portuguese
    const [text, setText] = useState('')
    const [file, setFile] = useState(null)
    const [fileError, setFileError] = useState('')
    const [dragging, setDragging] = useState(false)
    const fileInput = useRef(null)
    const fileButton = useRef(null)
    const langId = useId()

    useEffect(() => {
        if (initialMode === 'file') fileButton.current?.focus()
    }, [initialMode])

    const pickFile = useCallback((candidate) => {
        if (isAudioFile(candidate)) {
            setFile(candidate)
            setFileError('')
            onFileChosen?.(candidate)
        } else {
            setFile(null)
            setFileError('Este ficheiro não é de áudio. Escolhe um MP3, WAV, M4A ou parecido.')
        }
    }, [onFileChosen])

    const onDrop = useCallback((e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer.files.length > 0) pickFile(e.dataTransfer.files[0])
    }, [pickFile])

    const value = text.trim()
    const looksLikeLink = /^(https?:\/\/|www\.|open\.spotify|youtu|music\.apple)/i.test(value)
    const isLink = LINK_PATTERN.test(value)
    const kind = isLink ? linkKind(value) : null
    const mode = file ? 'file' : looksLikeLink ? 'link' : 'search'
    const canSubmit = !offline && (Boolean(file) || (mode === 'link' && isLink) || (mode === 'search' && value.length >= 2))
    const empty = !file && !value

    const submit = (e) => {
        e?.preventDefault()
        if (!canSubmit) return
        if (mode === 'file') onAnalyze({ mode, file, language })
        else if (mode === 'link') onAnalyze({ mode, url: value, language })
        else onAnalyze({ mode, query: value, language })
    }

    const swap = {
        initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: DURATION.press, ease: EASE_OUT } },
        exit: { opacity: 0, transition: { duration: reduce ? 0 : DURATION.exit } },
    }
    const note = file ? '' : kind ? `Link do ${kind} reconhecido`
        : looksLikeLink ? 'Cola um link de uma música do Spotify ou do Apple Music, ou de um vídeo do YouTube.'
            : initialMode === 'file' && empty ? 'Escolhe ou arrasta o ficheiro da música.' : ''

    return (
        <form onSubmit={submit} className="flex w-full flex-col gap-3">
            <input ref={fileInput} id="file-upload" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                className="hidden" onChange={(e) => e.target.files.length > 0 && pickFile(e.target.files[0])} />
            <div role="search"
                onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                onDragLeave={(e) => { e.preventDefault(); setDragging(false) }}
                onDrop={onDrop}
                data-testid="song-field"
                className={`flex min-h-[56px] items-center gap-1.5 rounded-voice bg-card py-1.5 pl-4 pr-1.5 text-muted-foreground transition-shadow duration-150 ease-out focus-within:ring-2 focus-within:ring-ring ${kind || dragging || file ? 'shadow-[inset_0_0_0_1.5px_hsl(var(--tongue))]' : ''}`}>
                {file ? <MusicNote className="shrink-0 text-foreground" /> : kind ? <LinkIcon className="shrink-0 text-foreground" /> : <SearchIcon />}
                {file ? (
                    <span className="flex min-w-0 flex-1 items-center gap-2 pl-1">
                        <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-foreground">{file.name}</span>
                            <span className="block text-sm tabular-nums">{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                        </span>
                        <button type="button" onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = '' }} aria-label="Tirar o ficheiro"
                            className="grid h-11 w-11 shrink-0 place-items-center rounded-full pressable hover:text-foreground"><Close size={18} /></button>
                    </span>
                ) : (
                    <>
                        <label htmlFor="song-search" className="sr-only">Nome da música ou link</label>
                        <input id="song-search" type="search" value={text} onChange={(e) => setText(e.target.value)} disabled={offline}
                            placeholder={offline ? 'Precisas de internet para procurar' : 'Nome da música ou link'} maxLength={500} autoComplete="off"
                            enterKeyHint="search"
                            className="min-w-0 flex-1 bg-transparent py-3 pl-1 text-base text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed" />
                    </>
                )}
                <AnimatePresence mode="popLayout" initial={false}>
                    {!offline && empty && (
                        <motion.span key="tools" {...swap} className="flex shrink-0 items-center">
                            <button ref={fileButton} type="button" onClick={() => fileInput.current?.click()} aria-label="Escolher um ficheiro de música"
                                className="grid h-11 w-11 place-items-center rounded-full pressable hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><UploadIcon size={20} /></button>
                            {onDetect && (
                                <button type="button" onClick={onDetect} aria-haspopup="dialog" aria-label="Detetar o que estás a ouvir"
                                    className="grid h-11 w-11 place-items-center rounded-full pressable hover:text-foreground"><KaraokeIcon size={22} /></button>
                            )}
                        </motion.span>
                    )}
                    {!offline && !empty && (
                        <motion.span key="send" {...swap} className="shrink-0">
                            <button type="submit" disabled={!canSubmit} aria-label="Ver o significado"
                                className="grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground pressable disabled:bg-background disabled:text-muted-foreground">
                                <ArrowUp />
                            </button>
                        </motion.span>
                    )}
                </AnimatePresence>
            </div>
            <p aria-live="polite" className={`-mt-1 ml-1 min-h-0 text-sm empty:hidden ${kind ? 'text-tongue' : looksLikeLink ? 'text-destructive' : 'text-muted-foreground'}`}>{note}</p>
            {fileError && <p id="file-error" role="alert" className="ml-1 text-sm text-destructive">{fileError}</p>}

            <div className="flex items-center gap-2">
                <label htmlFor={langId} className="text-sm text-muted-foreground">Traduzir para</label>
                <select id={langId} value={language.id}
                    onChange={(e) => setLanguage(languages.find((l) => l.id === e.target.value))}
                    className="min-h-[44px] rounded-full bg-card px-4 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring">
                    {languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
            </div>

            {error && (
                <div role="alert" className="flex items-start gap-3 rounded-voice bg-card p-4">
                    <Warning className="mt-0.5 shrink-0 text-under" />
                    <div className="min-w-0 flex-1">
                        <p className="font-semibold">Não conseguimos analisar a música</p>
                        <p className="text-sm leading-relaxed text-muted-foreground">{error}</p>
                        {onRetry && canSubmit && (
                            <button type="submit" className="mt-3 min-h-[44px] rounded-full px-4 text-sm shadow-[inset_0_0_0_1.5px_hsl(var(--muted-foreground))] pressable">
                                Tentar outra vez
                            </button>
                        )}
                    </div>
                </div>
            )}
        </form>
    )
}
