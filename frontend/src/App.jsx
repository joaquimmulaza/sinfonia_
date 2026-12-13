import React, { Suspense, lazy, useEffect, useRef, useState } from 'react'
import UploadView from './components/UploadView'
import LoadingState from './components/LoadingState'
import CandidateList from './components/CandidateList'
import RecentList from './components/RecentList'
import InstallButton from './components/InstallButton'
import { analyzeMusic, getLyrics, getMeaning, getTranslation, getVideo, identifySong, resolveLink, searchSongs } from './services/api'
import { makeClip } from './lib/audioClip'
import { saveAnalysis, listAnalyses, getAnalysis, removeAnalysis } from './lib/history'
import { useOnlineStatus } from './lib/useOnlineStatus'
import { Button } from '@/components/ui/button'
import { ArrowLeft, AlertCircle, WifiOff } from 'lucide-react'

// Results UI is only needed after an analysis finishes, so load it on demand.
const KaraokeSession = lazy(() => import('./components/KaraokeSession'))

// Full-song upload for the Gemini fallback. Vercel functions accept about 4.5 MB per request by default.
const MAX_FULL_UPLOAD_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB) || 4

const FINDING_MESSAGES = ['A procurar a música...', 'A procurar a letra...']
const IDENTIFY_MESSAGES = ['A preparar um excerto da música...', 'A reconhecer a música...', 'A procurar a letra...']
const LYRICS_MESSAGES = ['A buscar a letra...']

const stripExtension = (name = '') => name.replace(/\.[^/.]+$/, '')

// The API answers in English; show the user the Portuguese version of the messages they can meet.
const ERROR_TEXT = [
    [/lyrics service is not responding/i, 'O serviço de letras não está a responder. Tenta outra vez daqui a pouco.'],
    [/took too long/i, 'A análise demorou demasiado. Tenta outra vez.'],
    [/unsupported language/i, 'Esse idioma não está disponível.'],
    [/spotify track link or a youtube video link/i, 'Cola um link de uma música do Spotify ou de um vídeo do YouTube.'],
    [/could not read the song from that link/i, 'Não consegui ler a música desse link.'],
    [/instrumental/i, 'Esta música é instrumental, por isso não tem letra.'],
    [/no lyrics found|song not found/i, 'Não encontrei a letra desta música.'],
    [/too large/i, 'O ficheiro é demasiado grande.'],
    [/failed to (analyze|recognise|translate)/i, 'Não foi possível analisar a música. Tenta outra vez.'],
]

const toPortuguese = (message) => {
    if (!message) return message
    const match = ERROR_TEXT.find(([pattern]) => pattern.test(message))
    return match ? match[1] : message
}

function App() {
    const [view, setView] = useState('input') // input, loading, candidates, results
    const [loadingMessages, setLoadingMessages] = useState(FINDING_MESSAGES)
    const [request, setRequest] = useState(null) // what the user asked for, kept for the next step
    const [candidates, setCandidates] = useState(null)
    const [data, setData] = useState(null)
    const [error, setError] = useState(null)
    const [recent, setRecent] = useState(() => listAnalyses())
    const online = useOnlineStatus()
    // Each pick gets a number, so answers that arrive after the user moved on are ignored.
    const pickRef = useRef(0)

    // Remove the HTML splash once React has mounted.
    useEffect(() => {
        const splash = document.getElementById('splash')
        if (!splash) return
        splash.classList.add('splash-hide')
        const timer = setTimeout(() => splash.remove(), 300)
        return () => clearTimeout(timer)
    }, [])

    const fail = (err, fallbackMessage) => {
        console.error(err)
        setError(toPortuguese(err?.message) || fallbackMessage)
        setView('input')
    }

    const showResults = (result, { language, file, fallbackTitle }) => {
        const title = result.title || fallbackTitle
        setData({ ...result, title, artist: result.artist || '' })
        setView('results')
        saveAnalysis({ title, artist: result.artist, language: language.name || language, data: { ...result, title } })
        setRecent(listAnalyses())
        setRequest((prev) => ({ ...prev, file }))
    }

    const runFullAnalysis = async (file, language) => {
        if (file.size > MAX_FULL_UPLOAD_MB * 1024 * 1024) {
            setError(`Não encontrei a letra desta música e o ficheiro tem mais de ${MAX_FULL_UPLOAD_MB} MB, por isso não o posso enviar inteiro. Experimenta pesquisar pelo nome.`)
            setView('input')
            return
        }
        setLoadingMessages(['A enviar a música...', 'A ouvir e transcrever a letra...', 'A traduzir e explicar...'])
        setView('loading')
        try {
            const result = await analyzeMusic({ file, language })
            showResults(result, { language, file, fallbackTitle: stripExtension(file.name) })
        } catch (err) {
            fail(err, 'Não foi possível analisar a música. Tenta outra vez.')
        }
    }

    const handleAnalyze = async (payload) => {
        setError(null)
        setRequest(payload)
        setView('loading')
        try {
            let found
            if (payload.mode === 'search') {
                setLoadingMessages(FINDING_MESSAGES)
                found = await searchSongs(payload.query)
            } else if (payload.mode === 'link') {
                setLoadingMessages(FINDING_MESSAGES)
                found = await resolveLink(payload.url)
            } else {
                setLoadingMessages(IDENTIFY_MESSAGES)
                let clip
                try {
                    clip = await makeClip(payload.file)
                } catch (clipError) {
                    console.warn('Could not make a clip, falling back to the full song', clipError)
                    return runFullAnalysis(payload.file, payload.language)
                }
                found = await identifySong(clip)
            }
            setCandidates(found)
            setView('candidates')
        } catch (err) {
            fail(err, 'Não foi possível encontrar a música. Tenta outra vez.')
        }
    }

    const loadPart = async (part, trackId, language, pick) => {
        const fetcher = part === 'translation' ? getTranslation : getMeaning
        setData((prev) => (prev && pick === pickRef.current
            ? { ...prev, pending: { ...prev.pending, [part]: true }, errors: { ...prev.errors, [part]: null } }
            : prev))
        try {
            const result = await fetcher(trackId, language)
            if (pick !== pickRef.current) return
            setData((prev) => {
                if (!prev) return prev
                const next = part === 'translation'
                    ? { ...prev, translation: result.translation }
                    : { ...prev, meaning: result.meaning, expressions: result.expressions || [] }
                next.pending = { ...prev.pending, [part]: false }
                if (!next.pending.translation && !next.pending.meaning && !next.errors?.translation && !next.errors?.meaning) {
                    const { pending, errors, retry, ...complete } = next
                    saveAnalysis({ title: complete.title, artist: complete.artist, language: language.name || language, data: complete })
                    setRecent(listAnalyses())
                }
                return next
            })
        } catch (err) {
            if (pick !== pickRef.current) return
            console.error(err)
            const message = toPortuguese(err?.message) || 'Não foi possível carregar esta parte. Tenta outra vez.'
            setData((prev) => (prev ? { ...prev, pending: { ...prev.pending, [part]: false }, errors: { ...prev.errors, [part]: message } } : prev))
        }
    }

    // The song on YouTube to play in the app. A pasted YouTube link keeps its own video.
    const loadVideo = async (title, artist, duration, pick) => {
        let videoId = null
        try {
            videoId = (await getVideo(title, artist, duration))?.video_id || null
        } catch (err) {
            console.warn('No YouTube video for this song', err)
        }
        if (pick !== pickRef.current) return
        setData((prev) => (prev ? { ...prev, videoId } : prev))
    }

    const handlePick = async (track) => {
        const pick = ++pickRef.current
        const language = request.language
        setLoadingMessages(LYRICS_MESSAGES)
        setView('loading')
        let lyrics
        try {
            lyrics = await getLyrics(track.id)
        } catch (err) {
            if (pick === pickRef.current) fail(err, 'Não foi possível buscar a letra. Tenta outra vez.')
            return
        }
        if (pick !== pickRef.current) return
        const title = lyrics.title || track.title
        const artist = lyrics.artist || track.artist || ''
        const fromFile = request?.mode === 'file'
        const linkedVideo = request?.mode === 'link' ? candidates?.video_id || null : null
        // Show the lyrics right away; translation, meaning and the song's audio fill in as they arrive.
        setData({
            title,
            artist,
            // undefined while looking on YouTube, null when there is nothing to play there.
            videoId: fromFile ? null : linkedVideo || undefined,
            synced: lyrics.synced,
            source: 'lrclib',
            lyrics: lyrics.lyrics,
            translation: lyrics.lyrics.map((line) => ({ time: line.time, text: '' })),
            meaning: null,
            expressions: [],
            pending: { translation: true, meaning: true },
            errors: { translation: null, meaning: null },
            retry: (part) => loadPart(part, track.id, language, pick),
        })
        setRequest((prev) => ({ ...prev, file: prev?.mode === 'file' ? prev.file : null }))
        setView('results')
        loadPart('translation', track.id, language, pick)
        loadPart('meaning', track.id, language, pick)
        if (!fromFile && !linkedVideo) loadVideo(title, artist, track.duration, pick)
    }

    const handleOpenRecent = (id) => {
        const entry = getAnalysis(id)
        if (!entry) return
        const pick = ++pickRef.current
        setRequest({ mode: 'recent', language: entry.language, file: null })
        setData({ ...entry.data, title: entry.title, artist: entry.artist })
        setError(null)
        setView('results')
        if (entry.data?.source === 'lrclib' && entry.data?.videoId === undefined) loadVideo(entry.title, entry.artist, undefined, pick)
    }

    const handleRemoveRecent = (id) => {
        removeAnalysis(id)
        setRecent(listAnalyses())
    }

    const handleReset = () => {
        pickRef.current += 1
        setView('input')
        setData(null)
        setCandidates(null)
        setError(null)
    }

    return (
        <div className="min-h-screen bg-background text-foreground flex flex-col font-sans transition-colors duration-300">
            {/* Header */}
            <header className="border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 pt-[env(safe-area-inset-top)]">
                <div className="container flex h-14 max-w-screen-2xl items-center justify-between px-4 md:px-8">
                    <div className="flex items-center gap-2 font-bold text-xl tracking-tighter">
                        <span className="text-primary text-2xl">♪</span> Sinfonia
                    </div>
                    <div className="flex items-center gap-2">
                        {view === 'results' && (
                            <Button variant="ghost" size="sm" onClick={handleReset} className="gap-2 h-10">
                                <ArrowLeft className="w-4 h-4" />
                                Nova análise
                            </Button>
                        )}
                        {view !== 'results' && <InstallButton />}
                    </div>
                </div>
            </header>

            {!online && (
                <div role="status" className="bg-muted text-muted-foreground text-sm px-4 py-2 flex items-center justify-center gap-2">
                    <WifiOff className="w-4 h-4" aria-hidden="true" />
                    Estás offline. Podes abrir as análises recentes; para uma música nova precisas de internet.
                </div>
            )}

            {/* Main Content */}
            <main className="flex-1 flex flex-col relative overflow-hidden">
                <div className="absolute inset-0 z-[-1] pointer-events-none">
                    <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-primary/5 blur-3xl opacity-50" />
                    <div className="absolute bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-secondary/20 blur-3xl opacity-50" />
                </div>

                <div className="container max-w-screen-2xl py-4 sm:py-6 flex-1 flex flex-col px-3 sm:px-4 md:px-8">
                    {view === 'input' && (
                        <div className="flex-1 flex flex-col items-center justify-center gap-6 animate-in fade-in zoom-in duration-500 w-full">
                            {error && (
                                <div role="alert" className="bg-destructive/10 text-destructive border border-destructive/20 w-full max-w-md p-4 rounded-xl flex items-start gap-3 shadow-sm animate-in fade-in slide-in-from-top-4">
                                    <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" />
                                    <div className="flex flex-col gap-1">
                                        <h4 className="font-semibold text-sm">Não foi possível analisar</h4>
                                        <p className="text-sm opacity-90 leading-relaxed">{error}</p>
                                    </div>
                                </div>
                            )}
                            <UploadView onAnalyze={handleAnalyze} initialMode={request?.mode && request.mode !== 'recent' ? request.mode : 'search'} />
                            <RecentList items={recent} onOpen={handleOpenRecent} onRemove={handleRemoveRecent} />
                        </div>
                    )}

                    {view === 'loading' && (
                        <div className="flex-1 flex items-center justify-center animate-in fade-in duration-500">
                            <LoadingState messages={loadingMessages} />
                        </div>
                    )}

                    {view === 'candidates' && candidates && (
                        <CandidateList
                            result={candidates}
                            onPick={handlePick}
                            onBack={handleReset}
                            onFallback={request?.mode === 'file' ? () => runFullAnalysis(request.file, request.language) : null}
                            fallbackLabel={candidates.candidates?.length ? 'Não é nenhuma destas: ouvir a música toda' : 'Ouvir a música toda e transcrever'}
                        />
                    )}

                    {view === 'results' && data && (
                        <div className="flex-1 animate-in slide-in-from-bottom-4 duration-700 h-full flex flex-col">
                            <div className="mb-6">
                                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight break-words">{data.title}</h1>
                                <p className="text-muted-foreground">
                                    {data.artist ? `${data.artist} · ` : ''}
                                    {data.source === 'lrclib' ? 'Letra do LRCLIB, tradução e significado por IA' : 'Letra transcrita, tradução e significado por IA'}
                                </p>
                            </div>
                            <Suspense fallback={<LoadingState />}>
                                <KaraokeSession data={data} audioFile={request?.file || null} />
                            </Suspense>
                        </div>
                    )}
                </div>
            </main>
        </div>
    )
}

export default App
