import React, { useState, useCallback } from 'react'
import { Upload, Music, Check, Search, Link2, ChevronDown } from 'lucide-react'
import { Listbox, Transition } from '@headlessui/react'
import { Button } from '@/components/ui/button'

// name is what the API expects; label is what the user reads.
export const languages = [
    { id: 'en', name: 'English', label: 'Inglês' },
    { id: 'pt', name: 'Portuguese', label: 'Português' },
    { id: 'es', name: 'Spanish', label: 'Espanhol' },
    { id: 'fr', name: 'French', label: 'Francês' },
    { id: 'de', name: 'German', label: 'Alemão' },
    { id: 'it', name: 'Italian', label: 'Italiano' },
    { id: 'ja', name: 'Japanese', label: 'Japonês' },
]

const MODES = [
    { id: 'search', label: 'Pesquisar', icon: Search },
    { id: 'link', label: 'Link', icon: Link2 },
    { id: 'file', label: 'Ficheiro', icon: Upload },
]

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.webm']

export const isAudioFile = (file) =>
    file.type.startsWith('audio/') || AUDIO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext))

const LINK_PATTERN = /(youtube\.com|youtu\.be|open\.spotify\.com)/i

export default function UploadView({ onAnalyze, initialMode = 'search' }) {
    const [mode, setMode] = useState(initialMode)
    const [selectedLanguage, setSelectedLanguage] = useState(languages[1]) // Portuguese
    const [isDragging, setIsDragging] = useState(false)
    const [file, setFile] = useState(null)
    const [query, setQuery] = useState('')
    const [url, setUrl] = useState('')
    const [fileError, setFileError] = useState('')

    const validateAndSetFile = (candidate) => {
        if (isAudioFile(candidate)) {
            setFile(candidate)
            setFileError('')
        } else {
            setFile(null)
            setFileError('Este ficheiro não é de áudio. Escolhe um MP3, WAV, M4A ou parecido.')
        }
    }

    const handleDragOver = useCallback((e) => {
        e.preventDefault()
        setIsDragging(true)
    }, [])

    const handleDragLeave = useCallback((e) => {
        e.preventDefault()
        setIsDragging(false)
    }, [])

    const handleDrop = useCallback((e) => {
        e.preventDefault()
        setIsDragging(false)
        if (e.dataTransfer.files.length > 0) validateAndSetFile(e.dataTransfer.files[0])
    }, [])

    const handleFileInput = useCallback((e) => {
        if (e.target.files.length > 0) validateAndSetFile(e.target.files[0])
    }, [])

    const canSubmit =
        (mode === 'search' && query.trim().length >= 2) ||
        (mode === 'link' && LINK_PATTERN.test(url)) ||
        (mode === 'file' && !!file)

    const handleSubmit = (e) => {
        e?.preventDefault()
        if (!canSubmit) return
        if (mode === 'search') onAnalyze({ mode, query: query.trim(), language: selectedLanguage })
        if (mode === 'link') onAnalyze({ mode, url: url.trim(), language: selectedLanguage })
        if (mode === 'file') onAnalyze({ mode, file, language: selectedLanguage })
    }

    return (
        <form onSubmit={handleSubmit} className="flex flex-col items-center justify-center p-4 sm:p-8 space-y-6 w-full max-w-2xl mx-auto">
            <div className="text-center space-y-2">
                <h2 className="text-4xl sm:text-5xl font-semibold tracking-[-0.025em] leading-[1.05]">O que diz esta música, de verdade?</h2>
                <p className="text-muted-foreground">Letra, tradução e significado, a partir do nome, de um link ou do ficheiro.</p>
            </div>

            <div role="tablist" aria-label="Como escolher a música" onKeyDown={(e) => {
                const order = MODES.map((m) => m.id)
                const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                if (!step) return
                e.preventDefault()
                setMode((current) => {
                    const next = order[(order.indexOf(current) + step + order.length) % order.length]
                    requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus())
                    return next
                })
            }} className="grid grid-cols-3 w-full max-w-md rounded-full bg-muted p-1">
                {MODES.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        id={`tab-${id}`}
                        tabIndex={mode === id ? 0 : -1}
                        aria-selected={mode === id}
                        onClick={() => setMode(id)}
                        className={`flex items-center justify-center gap-1.5 sm:gap-2 rounded-full min-h-[44px] text-sm font-medium transition-colors duration-150 ${mode === id ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                        {label}
                    </button>
                ))}
            </div>

            {mode === 'search' && (
                <div className="w-full space-y-2">
                    <label htmlFor="song-search" className="text-sm font-medium">Nome da música e artista</label>
                    <input
                        id="song-search"
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Ex.: Bohemian Rhapsody Queen"
                        maxLength={200}
                        className="w-full rounded-voice border border-transparent bg-card px-4 py-3.5 text-base placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                </div>
            )}

            {mode === 'link' && (
                <div className="w-full space-y-2">
                    <label htmlFor="song-link" className="text-sm font-medium">Link do Spotify ou do YouTube</label>
                    <input
                        id="song-link"
                        type="url"
                        inputMode="url"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="https://open.spotify.com/track/... ou https://youtu.be/..."
                        maxLength={500}
                        className="w-full rounded-voice border border-transparent bg-card px-4 py-3.5 text-base placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    {url && !LINK_PATTERN.test(url) && (
                        <p className="text-sm text-destructive">Cola um link de uma música do Spotify ou de um vídeo do YouTube.</p>
                    )}
                </div>
            )}

            {mode === 'file' && (
                <div
                    className={`w-full p-6 sm:p-10 border-2 border-dashed rounded-voice transition-colors duration-150 ease-out cursor-pointer flex flex-col items-center justify-center gap-4 group ${isDragging
                        ? 'border-primary bg-primary/10'
                        : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/50'
                        } ${file ? 'border-primary bg-primary/5' : ''}`}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => document.getElementById('file-upload').click()}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            document.getElementById('file-upload').click()
                        }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={file ? `Ficheiro escolhido: ${file.name}. Escolher outro` : 'Escolher um ficheiro de música'}
                    aria-describedby={fileError ? 'file-error' : undefined}
                >
                    <input
                        id="file-upload"
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                        className="hidden"
                        onChange={handleFileInput}
                    />
                    <div className={`p-4 rounded-full transition-colors ${file ? 'bg-primary/20' : 'bg-muted group-hover:bg-background'}`}>
                        {file ? <Music className="w-8 h-8 text-primary" /> : <Upload className="w-8 h-8 text-muted-foreground group-hover:text-primary transition-colors" />}
                    </div>
                    <div className="text-center">
                        {file ? (
                            <>
                                <p className="font-semibold text-lg break-all">{file.name}</p>
                                <p className="text-sm text-muted-foreground">{(file.size / (1024 * 1024)).toFixed(2)} MB</p>
                            </>
                        ) : (
                            <>
                                <p className="font-semibold text-lg">Clica ou arrasta a música para aqui</p>
                                <p className="text-sm text-muted-foreground">MP3, WAV, M4A e outros. Só um excerto é enviado para a reconhecer.</p>
                            </>
                        )}
                    </div>
                </div>
            )}
            {mode === 'file' && fileError && (
                <p id="file-error" role="alert" className="text-sm text-destructive -mt-2">{fileError}</p>
            )}

            <div className="w-full max-w-xs space-y-2">
                <span id="language-label" className="text-sm font-medium leading-none">Traduzir para</span>
                <Listbox value={selectedLanguage} onChange={setSelectedLanguage}>
                    <div className="relative mt-1">
                        <Listbox.Button aria-labelledby="language-label" className="relative w-full cursor-default rounded-full bg-card py-2.5 pl-4 pr-10 text-left border border-transparent focus:outline-none focus:ring-1 focus:ring-ring focus:border-ring sm:text-sm">
                            <span className="block truncate">{selectedLanguage.label}</span>
                            <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2">
                                <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            </span>
                        </Listbox.Button>
                        <Transition as={React.Fragment} leave="transition ease-in duration-100" leaveFrom="opacity-100" leaveTo="opacity-0">
                            <Listbox.Options className="absolute mt-1 max-h-60 w-full overflow-auto rounded-voice bg-popover text-popover-foreground py-1 text-base shadow-lg ring-1 ring-black/5 focus:outline-none sm:text-sm z-50">
                                {languages.map((language) => (
                                    <Listbox.Option
                                        key={language.id}
                                        className={({ active }) => `relative cursor-default select-none py-2 pl-10 pr-4 ${active ? 'bg-accent text-accent-foreground' : 'text-popover-foreground'}`}
                                        value={language}
                                    >
                                        {({ selected }) => (
                                            <>
                                                <span className={`block truncate ${selected ? 'font-medium' : 'font-normal'}`}>{language.label}</span>
                                                {selected ? (
                                                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-primary">
                                                        <Check className="h-5 w-5" aria-hidden="true" />
                                                    </span>
                                                ) : null}
                                            </>
                                        )}
                                    </Listbox.Option>
                                ))}
                            </Listbox.Options>
                        </Transition>
                    </div>
                </Listbox>
            </div>

            <Button type="submit" size="lg" className="w-full max-w-xs font-semibold text-lg" disabled={!canSubmit}>
                Analisar Música
            </Button>
        </form>
    )
}
