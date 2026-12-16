import React, { Suspense, lazy, useEffect, useRef, useState } from 'react'
import Home from './components/home/Home'
import SavedList from './components/home/SavedList'
import Waiting from './components/Waiting'
import Candidates from './components/Candidates'
import InstallButton from './components/InstallButton'
import { analyzeMusic, getLyrics, getMeaning, getTranslation, getVideo, identifySong, resolveLink, searchSongs, warmUp } from './services/api'
import { makeClip } from './lib/audioClip'
import { saveAnalysis, listAnalyses, getAnalysis, removeAnalysis } from './lib/history'
import { useOnlineStatus } from './lib/useOnlineStatus'
import { Warning, WifiSlash } from './components/icons'
import { Wordmark } from './components/brand/Encontro'
import { CHALLENGE_PARAM, decodeChallenge } from './lib/challenge'
import { weeklyChallenge } from './lib/weekly'

// The song screen is only needed after an analysis finishes, so load it on demand, but start
// fetching it as soon as an analysis starts, so it is ready when the answer arrives.
const loadSongScreen = () => import('./components/song/SongScreen')
const SongScreen = lazy(loadSongScreen)
const preloadSongScreen = () => { loadSongScreen().catch(() => { /* lazy() will try again */ }) }

// Full-song upload for the Gemini fallback. Vercel functions accept about 4.5 MB per request by default.
const MAX_FULL_UPLOAD_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB) || 4

const FINDING_MESSAGES = ['A procurar a música', 'A procurar a letra']
const IDENTIFY_MESSAGES = ['A preparar um excerto da música', 'A ouvir a música', 'A procurar a letra']
const LYRICS_MESSAGES = ['A procurar a letra']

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
    // The clip is made as soon as a file is chosen, while the user is still on the form.
    const clipRef = useRef(null)

    const prepareFile = (file) => {
        warmUp()
        preloadSongScreen()
        const promise = makeClip(file)
        promise.catch(() => { /* handled when the user presses the button */ })
        clipRef.current = { file, promise }
    }

    const clipFor = (file) => (clipRef.current?.file === file ? clipRef.current.promise : makeClip(file))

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
        setLoadingMessages(['A enviar a música', 'A ouvir e escrever a letra', 'A traduzir a letra', 'À procura do sentido'])
        setView('loading')
        try {
            const result = await analyzeMusic({ file, language })
            showResults(result, { language, file, fallbackTitle: stripExtension(file.name) })
        } catch (err) {
            fail(err, 'Não foi possível analisar a música. Tenta outra vez.')
        }
    }

    const handleAnalyze = async (payload) => {
        preloadSongScreen()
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
                    clip = await clipFor(payload.file)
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
                    const { pending, errors, retry, challenge, ...complete } = next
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

    // opts.language and opts.challenge come from a challenge link or the challenge of the week.
    const handlePick = async (track, opts = {}) => {
        const pick = ++pickRef.current
        const language = opts.language || request?.language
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
        const fromFile = !opts.challenge && request?.mode === 'file'
        const linkedVideo = !opts.challenge && request?.mode === 'link' ? candidates?.video_id || null : null
        // Show the lyrics right away; translation, meaning and the song's audio fill in as they arrive.
        setData({
            title,
            artist,
            trackId: track.id,
            challenge: opts.challenge || null,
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

    // A challenge from a friend's link (?desafio=...) or the challenge of the week: open that song
    // straight on the "Desafio" tab, with the same questions.
    const openChallenge = (c, source) => {
        setError(null)
        setRequest({ mode: 'challenge', language: c.language, file: null })
        setCandidates(null)
        handlePick({ id: c.trackId, title: c.title, artist: c.artist }, {
            language: c.language,
            challenge: { seed: c.seed, source, toBeat: source === 'friend' ? { correct: c.correct, total: c.total, onTime: c.onTime } : null },
        })
    }

    useEffect(() => {
        let code = null
        try { code = new URLSearchParams(window.location.search).get(CHALLENGE_PARAM) } catch { /* no URL */ }
        if (!code) return
        try { window.history.replaceState(null, '', window.location.pathname) } catch { /* ignore */ }
        const c = decodeChallenge(code)
        if (c) openChallenge(c, 'friend')
        else setError('Este link de desafio não está completo. Pede ao teu amigo para o enviar outra vez.')
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const weekly = weeklyChallenge()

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

    // From "Não reconhecemos esta música": back to the form, on the search tab.
    const handleSearchByName = () => {
        pickRef.current += 1
        setRequest((prev) => ({ ...prev, mode: 'search' }))
        setCandidates(null)
        setError(null)
        setView('input')
    }

    const handleReset = () => {
        pickRef.current += 1
        setView('input')
        setData(null)
        setCandidates(null)
        setError(null)
    }

    if (view === 'results' && data) {
        return (
            <div id="root-results" className="flex min-h-[100dvh] flex-col bg-background text-foreground">
                <Suspense fallback={<Waiting messages={loadingMessages} />}>
                    <SongScreen data={data} audioFile={request?.file || null} language={request?.language?.name || request?.language || 'Portuguese'} onBack={handleReset} />
                </Suspense>
            </div>
        )
    }

    return (
        <div className="flex min-h-[100dvh] flex-col bg-background text-foreground">
            <header className="header-home-safe">
                <div className="mx-auto flex h-14 w-full max-w-md items-center justify-between px-4 sm:max-w-2xl">
                    <Wordmark />
                    <InstallButton />
                </div>
            </header>

            {!online && (
                <div role="status" className="mx-4 flex items-center gap-2 rounded-voice bg-card px-3 py-2.5 text-sm sm:mx-auto sm:w-full sm:max-w-md">
                    <WifiSlash size={18} />
                    Estás sem internet. As tuas músicas guardadas continuam a abrir.
                </div>
            )}

            <main className="flex flex-1 flex-col px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                {view === 'input' && (
                    <div className="flex flex-col gap-2">
                        {error && (
                            <div role="alert" className="mx-auto mt-4 flex w-full max-w-md items-start gap-3 rounded-reply bg-card p-4">
                                <Warning className="mt-0.5 shrink-0 text-under" />
                                <div>
                                    <p className="font-semibold">Não conseguimos analisar a música</p>
                                    <p className="text-sm leading-relaxed text-muted-foreground">{error}</p>
                                </div>
                            </div>
                        )}
                        {weekly && (
                            <button type="button" onClick={() => openChallenge(weekly, 'weekly')}
                                className="mx-auto mt-3 flex w-full max-w-md items-center gap-3 rounded-voice bg-under px-4 py-3 text-left text-background transition-transform duration-150 ease-out active:scale-[0.97]">
                                <span className="flex-1">
                                    <span className="block text-sm font-medium">Desafio da semana</span>
                                    <span className="block truncate text-lg font-semibold">{weekly.title} · {weekly.artist}</span>
                                </span>
                                <span className="text-sm font-semibold">Jogar</span>
                            </button>
                        )}
                        <Home onAnalyze={handleAnalyze} onFileChosen={prepareFile} initialMode={request?.mode && request.mode !== 'recent' ? request.mode : 'search'} />
                        <SavedList items={recent} onOpen={handleOpenRecent} onRemove={handleRemoveRecent} />
                    </div>
                )}

                {view === 'loading' && <Waiting messages={loadingMessages} onCancel={handleReset} />}

                {view === 'candidates' && candidates && (
                    <div className="pt-2">
                        <Candidates
                            result={candidates}
                            onPick={handlePick}
                            onBack={handleReset}
                            onFallback={request?.mode === 'file' ? () => runFullAnalysis(request.file, request.language) : null}
                            onSearchByName={handleSearchByName}
                            fromLink={request?.mode === 'link'}
                            fallbackLabel={candidates.candidates?.length ? 'Não é nenhuma destas: ouvir a música toda' : 'Ouvir a música toda e escrever a letra'}
                        />
                    </div>
                )}
            </main>
        </div>
    )
}

export default App
