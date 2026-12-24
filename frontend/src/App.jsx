import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import ViewFade from './components/ViewFade'
import Home from './components/home/Home'
import SpotifyConnect, { persistSpotifyConnection, readSpotifyConnectionId } from './components/SpotifyConnect'
import DetectSheet from './components/detect/DetectSheet'
import SavedList from './components/home/SavedList'
import Notebook from './components/home/Notebook'
import ChallengeHistory from './components/home/ChallengeHistory'
import { loadProgress, songKey, songLevelOf } from './lib/progress'
import { GO_HOME_EVENT, clearReply, pendingReply } from './lib/encontroReply'
import Waiting from './components/Waiting'
import Candidates from './components/Candidates'
import ListenFailed from './components/ListenFailed'
import InstallButton from './components/InstallButton'
import { analyzeMusic, analyzeVideo, getLyrics, getMeaning, getTranslation, getVideo, identifySong, resolveLink, searchSongs, warmUp } from './services/api'
import { makeClip } from './lib/audioClip'
import { saveAnalysis, listAnalyses, getAnalysis, removeAnalysis } from './lib/history'
import { setReloadGuard } from './lib/registerServiceWorker'
import { useOnlineStatus } from './lib/useOnlineStatus'
import { KaraokeIcon, Warning, WifiSlash } from './components/icons'
import { Wordmark } from './components/brand/Encontro'
import { CHALLENGE_PARAM, decodeChallenge } from './lib/challenge'
import { weeklyChallenge } from './lib/weekly'
import { isDatabaseLyricsSource, songDataFromLyricsResponse } from './lib/lyricsMeta'
import { languages, linkKind } from './lib/songInput'
import { songFromText, songParam } from './lib/sharedSong'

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
// No "A traduzir" step: until Gemini answers, the app can't know whether the song needs translating.
const LISTEN_MESSAGES = ['A ouvir o vídeo e a escrever a letra', 'À procura do sentido']
const LISTEN_NOTE = 'Esta música não está na base de letras. Pode levar até um minuto.'
// Spotify and Apple Music links carry no audio the app can listen to.
const serviceNote = (service) => `Não está na base de letras, e o ${service} não deixa ouvir a música inteira. Encontrámos esta no YouTube:`
// After "Não é nenhuma destas": the database had songs, just not this one.
const LISTEN_NOTE_MATCHES = 'Pode levar até um minuto.'
const serviceNoteMatches = (service) => `O ${service} não deixa ouvir a música inteira. Encontrámos esta no YouTube:`

// Why the app could not listen to a video, from the API's answer.
const LISTEN_RULE = 'Só conseguimos ouvir vídeos públicos com até 10 minutos.'
const LISTEN_ERROR_TEXT = [
    [/private or unlisted/i, `${LISTEN_RULE} Este vídeo é privado ou não listado.`],
    [/longer than 10 minutes/i, `${LISTEN_RULE} Este vídeo tem mais de 10 minutos.`],
    [/no one sings/i, 'Não ouvimos ninguém a cantar neste vídeo.'],
    [/video not found/i, 'Não encontrámos este vídeo no YouTube.'],
    [/could not listen/i, `${LISTEN_RULE} O YouTube não nos deixou abrir este vídeo.`],
]
// Failures that may go away on their own: the error screen offers «Tentar outra vez» first.
const BUSY_TEXT = 'O Gemini está com muitos pedidos neste momento. Costuma passar em poucos minutos.'
const RETRY_ERRORS = [
    [/busy right now/i, BUSY_TEXT],
    [/gemini quota reached/i, 'O Sinfonia gastou por agora os pedidos que pode fazer ao Gemini. Tenta outra vez mais tarde.'],
    [/took too long/i, 'O Gemini demorou demasiado a ouvir o vídeo.'],
    [/failed to (analyze|fetch)|network|load failed/i, 'A ligação falhou a meio.'],
    // Already in Portuguese (services/api.js): keep its words, and offer to try again.
    [/contactar o servidor/i, null],
    [/não foi possível completar o pedido/i, null],
]

const stripExtension = (name = '') => name.replace(/\.[^/.]+$/, '')

// The API answers in English; show the user the Portuguese version of the messages they can meet.
const QUOTA_TEXT = 'O Sinfonia gastou por agora os pedidos que pode fazer ao Gemini. Tenta outra vez mais tarde.'
const ERROR_TEXT = [
    [/busy right now/i, BUSY_TEXT],
    [/gemini quota reached/i, QUOTA_TEXT],
    [/lyrics service is not responding/i, 'O serviço de letras não está a responder. Tenta outra vez daqui a pouco.'],
    [/took too long/i, 'A análise demorou demasiado. Tenta outra vez.'],
    [/unsupported language/i, 'Esse idioma não está disponível.'],
    [/spotify track link or a youtube video link/i, 'Cola um link de uma música do Spotify ou do Apple Music, ou de um vídeo do YouTube.'],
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
    // input, loading, candidates, listen-failed, results. Each visit has its own number, so coming back
    // to a screen that is still fading out opens a new one instead of the old one with its old fields.
    const [{ view, visit }, setView] = useReducer(
        (now, next) => (now.view === next ? now : { view: next, visit: now.visit + 1 }),
        { view: 'input', visit: 0 },
    )
    const [listening, setListening] = useState(null) // { note, video, onNotThis } while Gemini listens to a video
    const [listenError, setListenError] = useState(null)
    const [loadingMessages, setLoadingMessages] = useState(FINDING_MESSAGES)
    const [request, setRequest] = useState(null) // what the user asked for, kept for the next step
    const [candidates, setCandidates] = useState(null)
    const [data, setData] = useState(null)
    const [error, setError] = useState(null)
    const [recent, setRecent] = useState(() => listAnalyses())
    const [answerTick, setAnswerTick] = useState(0)
    const [spotifyStatus, setSpotifyStatus] = useState(null)
    const [spotifyKey, setSpotifyKey] = useState(0)
    const [spotifyConnected, setSpotifyConnected] = useState(() => Boolean(readSpotifyConnectionId()))
    const [detectOpen, setDetectOpen] = useState(false)
    const closeDetect = useCallback(() => setDetectOpen(false), [])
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
        setLoadingMessages(['A enviar a música', 'A ouvir e escrever a letra', 'À procura do sentido'])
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
        setListening(null)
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
                // Nothing in the lyrics database: there is nothing to choose, so listen right away.
                if (!found.candidates?.length) return listenToLink(found, payload)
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

    // Gemini listens to a public YouTube video: the one pasted, or for a Spotify link the same song
    // found on YouTube. What it writes down is kept on the server for the next person.
    const listenToVideo = async ({ videoId, language, video = null, service = 'Spotify', fromMatches = false }) => {
        const pick = ++pickRef.current
        setListening({
            note: video
                ? (fromMatches ? serviceNoteMatches(service) : serviceNote(service))
                : (fromMatches ? LISTEN_NOTE_MATCHES : LISTEN_NOTE),
            video,
            onNotThis: video ? () => handleSearchByName() : null,
        })
        setLoadingMessages(video ? ['A ouvir a música no YouTube', ...LISTEN_MESSAGES.slice(1)] : LISTEN_MESSAGES)
        setError(null)
        setView('loading')
        try {
            const result = await analyzeVideo({ videoId, language })
            if (pick !== pickRef.current) return
            setListening(null)
            showResults({ ...result, videoId }, { language, fallbackTitle: video?.title || 'Música do YouTube' })
        } catch (err) {
            if (pick !== pickRef.current) return
            console.error(err)
            const message = err?.message || ''
            const match = LISTEN_ERROR_TEXT.find(([pattern]) => pattern.test(message))
            const passing = !match && RETRY_ERRORS.find(([pattern]) => pattern.test(message))
            setListening(null)
            setListenError({
                text: match ? match[1] : passing ? passing[1] || message : toPortuguese(message) || 'Tenta outra vez daqui a pouco.',
                retry: passing ? () => listenToVideo({ videoId, language, video, service, fromMatches }) : null,
            })
            setView('listen-failed')
        }
    }

    const listenToLink = async (found, { url, language }, fromMatches = false) => {
        if (found.video_id) return listenToVideo({ videoId: found.video_id, language, fromMatches })
        // A Spotify or Apple Music link: find the same song on YouTube first (the artist's own channel first).
        const pick = ++pickRef.current
        setLoadingMessages(['A procurar a música no YouTube'])
        setView('loading')
        let video = null
        try {
            video = await getVideo(found.link_title, found.link_artist)
        } catch (err) {
            console.warn('No YouTube video for this link', err)
        }
        if (pick !== pickRef.current) return
        if (!video?.video_id) {
            // Nowhere to listen to it: say the lyrics were not found, as before.
            setCandidates({ ...found, candidates: [] })
            setView('candidates')
            return
        }
        return listenToVideo({
            videoId: video.video_id,
            language,
            video: { id: video.video_id, title: video.title || found.link_title, channel: video.channel || '' },
            service: linkKind(url) || undefined,
            fromMatches,
        })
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
                    : { ...prev, meaning: result.meaning, expressions: result.expressions || [], challenge_words: result.challenge_words || prev.challenge_words || [] }
                // Either answer can say the song is already in the chosen language: then there is no translation.
                if (result.same_language) {
                    next.same_language = true
                    next.translation = (next.lyrics || []).map((line) => ({ time: line.time, text: '' }))
                }
                next.pending = { ...prev.pending, [part]: false }
                if (!next.pending.translation && !next.pending.meaning && !next.errors?.translation && !next.errors?.meaning) {
                    const { pending: _pending, errors: _errors, retry: _retry, challenge: _challenge, ...complete } = next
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
        const meta = songDataFromLyricsResponse(lyrics)
        setData({
            title,
            artist,
            trackId: track.id,
            challenge: opts.challenge || null,
            // undefined while looking on YouTube, null when there is nothing to play there.
            videoId: fromFile ? null : linkedVideo || undefined,
            ...meta,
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
            challenge: { seed: c.seed, source, replyTo: c.replyTo || null, toBeat: source === 'friend' ? { correct: c.correct, total: c.total, onTime: c.onTime, results: c.results || null } : null },
        })
    }

    const languageFromName = (name) => languages.find((l) => l.name === name) || languages.find((l) => l.id === name) || languages[1]

    const openSearch = (query, language) => {
        preloadSongScreen()
        setRequest({ mode: 'search', language, file: null })
        setView('loading')
        setLoadingMessages(FINDING_MESSAGES)
        searchSongs(query)
            .then((found) => {
                if (found.candidates?.length === 1) return handlePick(found.candidates[0], { language })
                setCandidates(found)
                setView('candidates')
            })
            .catch((err) => fail(err, 'Não foi possível encontrar a música. Tenta outra vez.'))
    }

    const openFromQuery = () => {
        let params
        try { params = new URLSearchParams(window.location.search) } catch { return false }
        const cleanUrl = () => {
            try { window.history.replaceState(null, '', window.location.pathname) } catch { /* ignore */ }
        }

        const spotifyConnected = params.get('spotify_connected')
        const spotifyError = params.get('spotify_error')
        if (spotifyConnected) {
            cleanUrl()
            persistSpotifyConnection(spotifyConnected, request?.language || languages[1])
            setSpotifyStatus('Spotify ligado — vamos mostrar o que estás a ouvir.')
            setSpotifyKey((k) => k + 1)
            setSpotifyConnected(true)
            return true
        }
        if (spotifyError) {
            cleanUrl()
            setError('Não foi possível ligar o Spotify. Tenta outra vez.')
            return true
        }

        const language = languageFromName(params.get('lang') || 'Portuguese')
        const song = songParam(params.get('song'))
        if (song?.trackId) {
            cleanUrl()
            setRequest({ mode: 'deep', language, file: null })
            handlePick({ id: song.trackId, title: '', artist: '' }, { language })
            return true
        }
        if (song?.videoUrl) {
            cleanUrl()
            handleAnalyze({ mode: 'link', url: song.videoUrl, language })
            return true
        }

        // The extension and the iPhone shortcut send ?q=; Android's share menu sends the other three.
        const sent = ['q', 'url', 'text', 'title'].map((name) => params.get(name))
        const shared = songFromText(...sent)
        if (shared) {
            cleanUrl()
            if (shared.mode === 'link') handleAnalyze({ ...shared, language })
            else openSearch(shared.query, language)
            return true
        }
        if (sent.some(Boolean)) {
            cleanUrl()
            setError('Não encontrei uma música no que partilhaste. Experimenta partilhar do YouTube, do Spotify ou do Apple Music.')
            return true
        }

        const code = params.get(CHALLENGE_PARAM)
        if (code) {
            cleanUrl()
            const c = decodeChallenge(code)
            if (c) openChallenge(c, 'friend')
            else setError('Este link de desafio não está completo. Pede ao teu amigo para o enviar outra vez.')
            return true
        }
        return false
    }

    useEffect(() => {
        openFromQuery()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Fetched early even with nothing chosen: after a deploy the old file may be gone from the server.
    useEffect(() => {
        const timer = setTimeout(preloadSongScreen, 2000)
        return () => clearTimeout(timer)
    }, [])

    // A new version may reload the page only from an untouched home screen.
    useEffect(() => {
        const untouched = view === 'input' && !error && !detectOpen
        setReloadGuard(() => untouched && !clipRef.current && ![...document.querySelectorAll('main input')].some((el) => el.value))
        return () => setReloadGuard(() => false)
    }, [view, error, detectOpen])

    const weekly = weeklyChallenge()
    // The challenge progress, read when the start screen shows: levels on the saved songs and the Caderno.
    const homeProgress = view === 'input' ? loadProgress() : null
    const answering = view === 'input' && answerTick >= 0 ? pendingReply() : null
    const savedLevels = homeProgress ? Object.fromEntries(recent.map((r) => [r.id, songLevelOf(homeProgress.plays, songKey(r))])) : {}

    const handleOpenRecent = (id) => {
        const entry = getAnalysis(id)
        if (!entry) return
        const pick = ++pickRef.current
        setRequest({ mode: 'recent', language: entry.language, file: null })
        setData({ ...entry.data, title: entry.title, artist: entry.artist })
        setError(null)
        setView('results')
        if (isDatabaseLyricsSource(entry.data?.source) && entry.data?.videoId === undefined) loadVideo(entry.title, entry.artist, undefined, pick)
    }

    const handleRemoveRecent = (id) => {
        removeAnalysis(id)
        setRecent(listAnalyses())
    }

    // From "Não reconhecemos esta música": back to the form, on the search tab.
    const handleSearchByName = () => {
        pickRef.current += 1
        setListening(null)
        setRequest((prev) => ({ ...prev, mode: 'search' }))
        setCandidates(null)
        setError(null)
        setView('input')
    }

    // From "Não conseguimos ouvir este vídeo": back to the form, on the file tab.
    const handleUploadInstead = () => {
        pickRef.current += 1
        setRequest((prev) => ({ ...prev, mode: 'file' }))
        setCandidates(null)
        setError(null)
        setView('input')
    }

    const handleReset = () => {
        pickRef.current += 1
        setListening(null)
        setView('input')
        setData(null)
        setCandidates(null)
        setError(null)
    }

    // «Responder com uma música na tua língua» from a friend's challenge: back to the start screen to pick it.
    const resetRef = useRef(handleReset)
    resetRef.current = handleReset
    useEffect(() => {
        const goHome = () => resetRef.current()
        window.addEventListener(GO_HOME_EVENT, goHome)
        return () => window.removeEventListener(GO_HOME_EVENT, goHome)
    }, [])

    useLayoutEffect(() => { if (window.scrollY) window.scrollTo(0, 0) }, [view])

    // Screens cross over: the new one is there at once while the old one, taken out of the layout,
    // fades away. Nothing waits for an exit to finish.
    const song = view === 'results' && data ? (
        <ViewFade key={`song-${visit}`} id="root-results" className="flex min-h-[100dvh] w-full flex-col bg-background text-foreground">
            <Suspense fallback={<Waiting messages={loadingMessages} />}>
                <SongScreen data={data} audioFile={request?.file || null} language={request?.language?.name || request?.language || 'Portuguese'} onBack={handleReset} />
            </Suspense>
        </ViewFade>
    ) : null

    const shell = (
        <ViewFade key="shell" className="flex min-h-[100dvh] w-full flex-col bg-background text-foreground">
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

            <main className="relative flex flex-1 flex-col px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                <AnimatePresence mode="popLayout" initial={false}>
                    {view === 'input' && (
                        <ViewFade key={visit} className="flex flex-col gap-2">
                            {error && (
                                <div role="alert" className="mx-auto mt-4 flex w-full max-w-md items-start gap-3 rounded-reply bg-card p-4">
                                    <Warning className="mt-0.5 shrink-0 text-under" />
                                    <div>
                                        <p className="font-semibold">Não conseguimos analisar a música</p>
                                        <p className="text-sm leading-relaxed text-muted-foreground">{error}</p>
                                    </div>
                                </div>
                            )}
                            {answering && (
                                <div className="mx-auto mt-3 flex w-full max-w-md items-center gap-3 rounded-voice bg-card px-4 py-3">
                                    <p className="flex-1 text-sm">Escolhe uma música na tua língua para responder a «{answering.title}». Depois do desafio, envia-a ao teu amigo.</p>
                                    <button type="button" onClick={() => { clearReply(); setAnswerTick((n) => n + 1) }}
                                        className="min-h-[44px] shrink-0 rounded-full px-3 text-sm text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--border))]">Agora não</button>
                                </div>
                            )}
                            {weekly && (
                                <button type="button" onClick={() => openChallenge(weekly, 'weekly')}
                                    className="mx-auto mt-3 flex w-full max-w-md items-center gap-3 rounded-voice bg-under px-4 py-3 text-left text-background pressable">
                                    <span className="flex-1">
                                        <span className="block text-sm font-medium">Desafio da semana</span>
                                        <span className="block truncate text-lg font-semibold">{weekly.title} · {weekly.artist}</span>
                                    </span>
                                    <span className="text-sm font-semibold">Jogar</span>
                                </button>
                            )}
                            <button type="button" onClick={() => setDetectOpen(true)} aria-haspopup="dialog"
                                className="mx-auto mt-3 flex min-h-[64px] w-full max-w-md items-center gap-3 rounded-voice bg-card px-4 py-3 text-left pressable">
                                <KaraokeIcon className="shrink-0 text-tongue" />
                                <span className="min-w-0 flex-1">
                                    <span className="block font-semibold">Detetar o que estás a ouvir</span>
                                    <span className="block text-sm text-muted-foreground">Grátis no computador e no iPhone, sem Spotify Premium</span>
                                </span>
                            </button>
                            <SpotifyConnect
                                onlyConnected
                                onDisconnected={() => setSpotifyConnected(false)}
                                key={spotifyKey}
                                language={request?.language || languages[1]}
                                onStatusMessage={setSpotifyStatus}
                                onOpenTrack={(track) => {
                                    const lang = request?.language || languages[1]
                                    if (track.searchQuery) {
                                        handleAnalyze({ mode: 'search', query: track.searchQuery, language: lang })
                                        return
                                    }
                                    handlePick(track, { language: lang })
                                }}
                            />
                            {spotifyStatus && (
                                <p role="status" className="mx-auto w-full max-w-md text-center text-sm text-tongue">{spotifyStatus}</p>
                            )}
                            <Home onAnalyze={handleAnalyze} onFileChosen={prepareFile} initialMode={request?.mode && request.mode !== 'recent' && request.mode !== 'deep' ? request.mode : 'search'} />
                            <SavedList items={recent} levels={savedLevels} onOpen={handleOpenRecent} onRemove={handleRemoveRecent} />
                            <Notebook progress={homeProgress} />
                            <ChallengeHistory progress={homeProgress} />
                        </ViewFade>
                    )}

                    {view === 'loading' && (
                        <ViewFade key={visit} className="flex flex-1 flex-col">
                            <Waiting messages={loadingMessages} onCancel={handleReset}
                                note={listening?.note} video={listening?.video} onNotThis={listening?.onNotThis} />
                        </ViewFade>
                    )}

                    {view === 'listen-failed' && (
                        <ViewFade key={visit} className="flex flex-1 flex-col pt-2">
                            <ListenFailed message={listenError?.text} onRetry={listenError?.retry} onBack={handleReset} onUpload={handleUploadInstead} onSearchByName={handleSearchByName} />
                        </ViewFade>
                    )}

                    {view === 'candidates' && candidates && (
                        <ViewFade key={visit} className="pt-2">
                            <Candidates
                                result={candidates}
                                onPick={handlePick}
                                onBack={handleReset}
                                onFallback={request?.mode === 'file'
                                    ? () => runFullAnalysis(request.file, request.language)
                                    : request?.mode === 'link' && candidates.candidates?.length
                                        ? () => listenToLink(candidates, request, true)
                                        : null}
                                onSearchByName={handleSearchByName}
                                fromLink={request?.mode === 'link'}
                                fallbackLabel={request?.mode === 'link'
                                    ? 'Não é nenhuma destas: ouvir o vídeo'
                                    : candidates.candidates?.length ? 'Não é nenhuma destas: ouvir a música toda' : 'Ouvir a música toda e escrever a letra'}
                            />
                        </ViewFade>
                    )}
                </AnimatePresence>
            </main>
        </ViewFade>
    )

    return (
        <div className="relative min-h-[100dvh] bg-background">
            <AnimatePresence mode="popLayout" initial={false}>{song || shell}</AnimatePresence>
            {detectOpen && view === 'input' && (
                <DetectSheet language={request?.language || languages[1]} spotifyConnected={spotifyConnected} onClose={closeDetect} />
            )}
        </div>
    )
}

export default App
