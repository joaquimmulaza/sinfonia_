import React, { useCallback, useId, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { SearchIcon, LinkIcon, UploadIcon, MusicNote } from '../icons'
import { languages, isAudioFile, LINK_PATTERN, linkKind } from '@/lib/songInput'

const MODES = [
    { id: 'search', label: 'Pesquisar' },
    { id: 'link', label: 'Link' },
    { id: 'file', label: 'Ficheiro' },
]

const EASE = [0.23, 1, 0.32, 1]

// The home screen: one field that changes with the way the user chooses the song.
// A pill slides between the three ways (200 ms), so it reads as one box changing shape, not three screens.
export default function Home({ onAnalyze, onFileChosen, initialMode = 'search' }) {
    const [mode, setMode] = useState(initialMode)
    const [language, setLanguage] = useState(languages[1]) // Portuguese
    const [query, setQuery] = useState('')
    const [url, setUrl] = useState('')
    const [file, setFile] = useState(null)
    const [fileError, setFileError] = useState('')
    const [dragging, setDragging] = useState(false)
    const fileInput = useRef(null)
    const reduce = useReducedMotion()
    const langId = useId()

    const pickFile = (candidate) => {
        if (isAudioFile(candidate)) {
            setFile(candidate)
            setFileError('')
            onFileChosen?.(candidate)
        } else {
            setFile(null)
            setFileError('Este ficheiro não é de áudio. Escolhe um MP3, WAV, M4A ou parecido.')
        }
    }

    const onDrop = useCallback((e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer.files.length > 0) pickFile(e.dataTransfer.files[0])
    }, [])

    const kind = linkKind(url)
    const canSubmit =
        (mode === 'search' && query.trim().length >= 2) ||
        (mode === 'link' && LINK_PATTERN.test(url)) ||
        (mode === 'file' && !!file)

    const submit = (e) => {
        e?.preventDefault()
        if (!canSubmit) return
        if (mode === 'search') onAnalyze({ mode, query: query.trim(), language })
        if (mode === 'link') onAnalyze({ mode, url: url.trim(), language })
        if (mode === 'file') onAnalyze({ mode, file, language })
    }

    const onTabsKey = (e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!step) return
        e.preventDefault()
        const order = MODES.map((m) => m.id)
        const next = order[(order.indexOf(mode) + step + order.length) % order.length]
        setMode(next)
        requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus())
    }

    const modeIndex = MODES.findIndex((m) => m.id === mode)

    return (
        <motion.form
            onSubmit={submit}
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="mx-auto flex w-full max-w-md flex-col gap-4"
        >
            <h1 className="mt-6 text-balance text-[2rem] font-semibold leading-[1.05] tracking-[-0.025em] sm:text-[2.5rem]">
                O que diz esta música, de verdade?
            </h1>

            <div role="tablist" aria-label="Como escolher a música" onKeyDown={onTabsKey}
                className="relative grid grid-cols-3 rounded-full bg-card p-1">
                <span aria-hidden="true"
                    className="absolute bottom-1 left-1 top-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-foreground transition-transform duration-200 ease-in-out-strong motion-reduce:transition-none"
                    style={{ transform: `translateX(${modeIndex * 100}%)` }} />
                {MODES.map(({ id, label }) => (
                    <button key={id} type="button" role="tab" id={`tab-${id}`}
                        tabIndex={mode === id ? 0 : -1} aria-selected={mode === id}
                        onClick={() => setMode(id)}
                        className={`relative z-[1] min-h-[44px] rounded-full text-sm font-medium transition-colors duration-200 ease-out ${mode === id ? 'text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                        {label}
                    </button>
                ))}
            </div>

            {mode === 'search' && (
                <div className="flex flex-col gap-2">
                    <label htmlFor="song-search" className="sr-only">Nome da música e artista</label>
                    <div className="flex min-h-[56px] items-center gap-3 rounded-voice bg-card px-4 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
                        <SearchIcon />
                        <input id="song-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                            placeholder="Nome da música e artista" maxLength={200} autoComplete="off"
                            className="min-w-0 flex-1 bg-transparent py-3.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none" />
                    </div>
                </div>
            )}

            {mode === 'link' && (
                <div className="flex flex-col gap-2">
                    <label htmlFor="song-link" className="sr-only">Link do Spotify, do YouTube ou do Apple Music</label>
                    <div className={`flex min-h-[56px] items-center gap-3 rounded-voice bg-card px-4 text-muted-foreground focus-within:ring-2 focus-within:ring-ring ${kind ? 'shadow-[inset_0_0_0_1.5px_hsl(var(--tongue))]' : ''}`}>
                        {kind ? <LinkIcon className="text-foreground" /> : <SearchIcon />}
                        <input id="song-link" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)}
                            placeholder="Link do Spotify, YouTube ou Apple Music" maxLength={500} autoComplete="off"
                            className="min-w-0 flex-1 bg-transparent py-3.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none" />
                    </div>
                    <p aria-live="polite" className={`ml-2 min-h-[20px] text-sm ${kind ? 'text-tongue' : 'text-destructive'}`}>
                        {kind ? `Link do ${kind} reconhecido` : url ? 'Cola um link de uma música do Spotify ou do Apple Music, ou de um vídeo do YouTube.' : ''}
                    </p>
                </div>
            )}

            {mode === 'file' && (
                <div className="flex flex-col gap-2">
                    <input ref={fileInput} id="file-upload" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                        className="hidden" onChange={(e) => e.target.files.length > 0 && pickFile(e.target.files[0])} />
                    <div role="button" tabIndex={0}
                        aria-label={file ? `Ficheiro escolhido: ${file.name}. Escolher outro` : 'Escolher um ficheiro de música'}
                        aria-describedby={fileError ? 'file-error' : undefined}
                        onClick={() => fileInput.current?.click()}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                fileInput.current?.click()
                            }
                        }}
                        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                        onDragLeave={(e) => { e.preventDefault(); setDragging(false) }}
                        onDrop={onDrop}
                        className={`flex min-h-[112px] cursor-pointer items-center gap-4 rounded-voice bg-card px-4 py-4 transition-shadow duration-150 ease-out ${dragging || file ? 'shadow-[inset_0_0_0_1.5px_hsl(var(--tongue))]' : ''}`}>
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-background text-muted-foreground">
                            {file ? <MusicNote /> : <UploadIcon />}
                        </span>
                        <span className="min-w-0">
                            {file ? (
                                <>
                                    <span className="block break-all font-medium">{file.name}</span>
                                    <span className="block text-sm tabular-nums text-muted-foreground">{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                                </>
                            ) : (
                                <>
                                    <span className="block font-medium">Escolhe ou arrasta a música</span>
                                    <span className="block text-sm text-muted-foreground">Só um excerto é enviado para a reconhecer.</span>
                                </>
                            )}
                        </span>
                    </div>
                    {fileError && <p id="file-error" role="alert" className="ml-2 text-sm text-destructive">{fileError}</p>}
                </div>
            )}

            <div className="flex items-center gap-3">
                <label htmlFor={langId} className="text-sm text-muted-foreground">Traduzir para</label>
                <select id={langId} value={language.id}
                    onChange={(e) => setLanguage(languages.find((l) => l.id === e.target.value))}
                    className="min-h-[44px] rounded-full bg-card px-4 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring">
                    {languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
            </div>

            <button type="submit" disabled={!canSubmit}
                className="min-h-[52px] rounded-full bg-primary text-[17px] font-semibold text-primary-foreground transition-[transform,opacity] duration-150 ease-out active:scale-[0.97] disabled:opacity-50 motion-reduce:active:scale-100">
                Ver o significado
            </button>
        </motion.form>
    )
}
