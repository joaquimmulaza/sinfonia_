import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { parseTime, activeIndexAt } from '@/lib/time'
import { groupByLine } from '@/lib/expressions'
import { useSyncClock } from '@/lib/useSyncClock'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { CaretLeft, ExternalIcon, Restart, SyncIcon } from '../icons'
import MeaningCard, { PartStatus } from './MeaningCard'
import LyricsList from './LyricsList'
import KaraokeView from './KaraokeView'
import VerseSheet from './VerseSheet'
import ShareSheet from './ShareSheet'
import ChallengeView from './ChallengeView'
import { useYouTube, YouTubeFrame, useFileAudio, PlayButton, SeekBar, NudgeButtons, formatClock } from './Player'
import { hasSyncedTimestamps, isDatabaseLyricsSource, sourceAttributionLine, sourceBadgeLabel } from '@/lib/lyricsMeta'

export const DESKTOP_QUERY = '(min-width: 1024px)'
const LAYOUT_KEY = 'sinfonia:layout'
// The language's name inside a sentence ("já está em inglês").
const IN_LANGUAGE = {
    English: 'inglês', Portuguese: 'português', Spanish: 'espanhol', French: 'francês',
    German: 'alemão', Italian: 'italiano', Japanese: 'japonês',
}

const TABS = [
    { id: 'lyrics', label: 'Letra' },
    { id: 'karaoke', label: 'Karaoke' },
    { id: 'side', label: 'Lado a lado' },
    { id: 'challenge', label: 'Desafio' },
]
// "Lado a lado" and "Desafio" compare two languages, so a song in the user's own language keeps the other two.
const SAME_TABS = TABS.filter((t) => t.id === 'lyrics' || t.id === 'karaoke')
const readTab = () => {
    try { return localStorage.getItem(LAYOUT_KEY) === 'side' ? 'side' : 'lyrics' } catch { return 'lyrics' }
}
const vibrate = (ms) => { try { navigator.vibrate?.(ms) } catch { /* not supported */ } }

// The song: lyrics with translation, karaoke and side by side, with the player always in view.
// The player has its own place (a bar under the lyrics on a phone, a column on the right on a
// computer), so it never covers a line, and nothing opens behind it or on top of the video.
export default function SongScreen({ data, audioFile, language, onBack }) {
    const desktop = useMediaQuery(DESKTOP_QUERY)
    const reduce = useReducedMotion()
    const sameLanguage = Boolean(data?.same_language)
    const [tabState, setTabState] = useState(() => (data?.challenge ? 'challenge' : readTab()))
    const tabList = sameLanguage ? SAME_TABS : TABS
    const tab = tabList.some((t) => t.id === tabState) ? tabState : 'lyrics'
    const [openExpression, setOpenExpression] = useState(null)
    const [verseIndex, setVerseIndex] = useState(null)
    const [shareIndex, setShareIndex] = useState(null)
    const [videoFailed, setVideoFailed] = useState(false)
    const [videoTime, setVideoTime] = useState(0)
    // Seconds of video before the lyrics' clock starts (an intro), set by syncing a line or the ±0,5 s buttons.
    const [videoOffset, setVideoOffset] = useState(0)
    const [audioTime, setAudioTime] = useState(0)
    const [audioSrc, setAudioSrc] = useState(null)
    const [flash, setFlash] = useState(-1)
    const [manual, setManual] = useState(false)
    const scroller = useRef(null)
    const lineRefs = useRef([])
    const manualTimer = useRef(0)
    const clock = useSyncClock()

    const setTab = (id) => {
        setTabState(id)
        setOpenExpression(null)
        if (id === 'lyrics' || id === 'side') {
            try { localStorage.setItem(LAYOUT_KEY, id === 'side' ? 'side' : 'stacked') } catch { /* ignore */ }
        }
    }

    useEffect(() => {
        if (!audioFile) { setAudioSrc(null); return undefined }
        const url = URL.createObjectURL(audioFile)
        setAudioSrc(url)
        return () => URL.revokeObjectURL(url)
    }, [audioFile])

    const videoId = audioFile ? null : data?.videoId
    useEffect(() => {
        setVideoFailed(false)
        setVideoOffset(0)
        setVideoTime(0)
    }, [videoId])

    const synced = hasSyncedTimestamps(data)
    const hasAudio = Boolean(audioFile)
    const hasVideo = !hasAudio && Boolean(videoId) && !videoFailed
    const lookingForVideo = !hasAudio && videoId === undefined && Boolean(data?.lyrics?.length) && isDatabaseLyricsSource(data?.source)

    const yt = useYouTube(hasVideo ? videoId : null, {
        onTimeUpdate: setVideoTime,
        onError: () => setVideoFailed(true),
    })
    const file = useFileAudio(audioSrc, setAudioTime)

    const currentTime = hasAudio ? audioTime : hasVideo ? Math.max(0, videoTime - videoOffset) : clock.time
    const following = synced && (hasAudio || (hasVideo && videoTime > 0) || clock.playing || clock.time > 0)
    const lineTimings = useMemo(() => (data?.lyrics || []).map((line) => parseTime(line.time)), [data])
    const activeLineIndex = useMemo(() => (following ? activeIndexAt(lineTimings, currentTime) : -1), [following, currentTime, lineTimings])
    const expressionsByLine = useMemo(() => groupByLine(data?.expressions), [data])
    const playing = hasAudio ? file.playing : hasVideo ? yt.playing : clock.playing

    // Keep the line being sung in the top third of the lyrics, away from the player,
    // unless the user scrolled on their own in the last 4 seconds.
    useEffect(() => {
        if (activeLineIndex < 0 || manual || tab === 'karaoke' || tab === 'challenge') return
        const box = scroller.current
        const el = lineRefs.current[activeLineIndex]
        if (!box || !el || !box.scrollTo) return
        box.scrollTo({ top: Math.max(0, el.offsetTop - box.clientHeight * 0.3), behavior: reduce ? 'auto' : 'smooth' })
    }, [activeLineIndex, manual, tab, reduce])

    const onUserScroll = () => {
        if (!following) return
        setManual(true)
        clearTimeout(manualTimer.current)
        manualTimer.current = setTimeout(() => setManual(false), 4000)
    }
    useEffect(() => () => clearTimeout(manualTimer.current), [])

    // "This line starts now" while playing; otherwise jump there and play.
    const syncTo = useCallback((index) => {
        const start = lineTimings[index]
        if (start === null || start === undefined) return
        vibrate(18)
        setFlash(index)
        setTimeout(() => setFlash(-1), 300)
        if (hasVideo) {
            if (yt.isPlaying()) {
                setVideoOffset(Math.max(0, videoTime - start))
            } else {
                yt.seek(start + videoOffset)
                yt.play()
            }
        } else if (hasAudio) {
            file.seek(start)
            file.play()
        } else {
            clock.seek(start)
        }
    }, [lineTimings, hasVideo, hasAudio, yt, file, clock, videoTime, videoOffset])

    // What the challenge needs from the player: go to a moment, play, pause.
    const challengeControls = useMemo(() => ({
        seekTo: (t) => {
            if (hasVideo) yt.seek(t + videoOffset)
            else if (hasAudio) file.seek(t)
            else clock.seek(t)
        },
        play: () => (hasAudio ? file.play() : hasVideo ? yt.play() : clock.play()),
        pause: () => (hasAudio ? file.pause() : hasVideo ? yt.pause() : clock.pause()),
        setRate: (rate) => (hasAudio ? file.setRate(rate) : hasVideo ? yt.setRate(rate) : undefined),
    }), [hasVideo, hasAudio, yt, file, clock, videoOffset])
    const challengeTimed = synced && (hasVideo || hasAudio)

    const toggle = () => {
        if (hasAudio) return playing ? file.pause() : file.play()
        if (hasVideo) return playing ? yt.pause() : yt.play()
        return playing ? clock.pause() : clock.play()
    }

    const openExpressionAt = useCallback((expr, lineIndex) => {
        setOpenExpression((open) => (open && open.lineIndex === lineIndex && open.phrase === expr.phrase ? null : { ...expr, lineIndex }))
    }, [])
    const closeExpression = useCallback(() => setOpenExpression(null), [])
    const closeVerse = useCallback(() => setVerseIndex(null), [])
    const closeShare = useCallback(() => setShareIndex(null), [])
    const openShare = useCallback((index) => { setVerseIndex(null); setShareIndex(index) }, [])

    if (audioFile && !audioSrc) return <div role="status" className="p-4 text-muted-foreground">A preparar o áudio...</div>

    const pending = data.pending || {}
    const errors = data.errors || {}
    const retry = data.retry
    const verse = verseIndex === null ? null : {
        index: verseIndex,
        text: data.lyrics[verseIndex]?.text,
        translation: data.translation?.[verseIndex]?.text,
        expressions: expressionsByLine.get(verseIndex) || [],
    }
    const nextLine = synced ? data.lyrics[activeLineIndex + 1] : null
    const songQuery = [data?.artist, data?.title].filter(Boolean).join(' ')
    const listen = {
        spotify: `https://open.spotify.com/search/${encodeURIComponent(songQuery)}`,
        youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(songQuery)}`,
    }

    const syncButton = synced && nextLine && (hasVideo || !hasAudio) ? (
        <button type="button" onClick={() => syncTo(activeLineIndex + 1)} aria-label={`Começou agora: ${nextLine.text}`}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--border))] transition-colors duration-150 hover:text-foreground">
            <SyncIcon size={18} /> Começou o verso
        </button>
    ) : null

    const videoNudge = synced && (
        <NudgeButtons onEarlier={() => setVideoOffset((o) => o + 0.5)} onLater={() => setVideoOffset((o) => o - 0.5)}
            earlierLabel="Atrasar a letra meio segundo" laterLabel="Adiantar a letra meio segundo" />
    )

    // The player, laid out for a phone (bar) or a computer (column).
    let player = null
    if (hasVideo) {
        player = desktop ? (
            <div className="flex flex-col gap-3">
                <YouTubeFrame hostRef={yt.hostRef} wide />
                <div className="flex items-center gap-3">
                    <PlayButton playing={playing} onToggle={toggle} disabled={!yt.ready} size={56} />
                    <SeekBar time={yt.time} duration={yt.duration} onSeek={yt.seek} disabled={!yt.ready} />
                </div>
                {videoNudge}
                {syncButton}
            </div>
        ) : (
            <div className="flex flex-col gap-1">
                <SeekBar time={yt.time} duration={yt.duration} onSeek={yt.seek} disabled={!yt.ready} />
                <div className="flex gap-3">
                    <YouTubeFrame hostRef={yt.hostRef} />
                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                        <div className="flex justify-center"><PlayButton playing={playing} onToggle={toggle} disabled={!yt.ready} /></div>
                        {videoNudge}
                        {syncButton}
                    </div>
                </div>
            </div>
        )
    } else if (hasAudio) {
        player = (
            <div className="flex items-center gap-3">
                <audio ref={file.audioRef} src={audioSrc} autoPlay preload="auto" className="hidden" />
                <PlayButton playing={playing} onToggle={toggle} size={56} />
                <SeekBar time={file.time} duration={file.duration} onSeek={file.seek} />
            </div>
        )
    } else if (synced) {
        const linkCls = 'inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] transition-colors duration-150 hover:bg-card'
        player = (
            <div className="flex flex-col gap-2">
                <p role="status" className="text-sm text-muted-foreground">
                    {lookingForVideo
                        ? 'A procurar a música no YouTube...'
                        : 'Aqui só há a letra, sem som. Põe a música a tocar noutra app e toca em Seguir a letra quando começar.'}
                </p>
                {!lookingForVideo && (
                    <div className="flex flex-wrap gap-2">
                        <a href={listen.spotify} target="_blank" rel="noopener noreferrer" className={linkCls}>Ouvir no Spotify <ExternalIcon size={14} /></a>
                        <a href={listen.youtube} target="_blank" rel="noopener noreferrer" className={linkCls}>Ouvir no YouTube <ExternalIcon size={14} /></a>
                    </div>
                )}
                <div className="flex items-center gap-2">
                    <button type="button" onClick={() => clock.nudge(-0.5)} aria-label="Atrasar meio segundo" className="min-h-[44px] rounded-full bg-card px-3 text-sm tabular-nums">−0,5 s</button>
                    {clock.playing ? (
                        <button type="button" onClick={clock.pause} aria-label="Pausa" className="min-h-[44px] flex-1 rounded-full bg-primary px-4 font-semibold text-primary-foreground">Pausa</button>
                    ) : (
                        <button type="button" onClick={clock.play} aria-label="Seguir a letra sem som" className="min-h-[44px] flex-1 rounded-full bg-primary px-4 font-semibold text-primary-foreground">Seguir a letra</button>
                    )}
                    <button type="button" onClick={() => clock.nudge(0.5)} aria-label="Adiantar meio segundo" className="min-h-[44px] rounded-full bg-card px-3 text-sm tabular-nums">+0,5 s</button>
                    <button type="button" onClick={clock.reset} aria-label="Recomeçar" className="grid h-11 w-11 place-items-center rounded-full hover:bg-card"><Restart size={18} /></button>
                    <span className="w-11 text-center text-sm tabular-nums text-muted-foreground">{formatClock(clock.time)}</span>
                </div>
                {syncButton}
            </div>
        )
    }

    const tabIndex = tabList.findIndex((t) => t.id === tab)
    const badge = sourceBadgeLabel(data.source)
    const header = (
        <div className="header-safe flex items-center gap-2 px-2 pb-2">
            <button type="button" onClick={onBack} aria-label="Voltar ao início"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors duration-150 hover:bg-card">
                <CaretLeft />
            </button>
            <div className="flex min-w-0 flex-1 items-start gap-2">
                <div className="min-w-0 flex-1">
                    <h1 className="truncate text-lg font-semibold leading-tight">{data.title}</h1>
                    <p className="truncate text-sm text-muted-foreground">
                        {data.artist ? `${data.artist} · ` : ''}{sourceAttributionLine(data.source, sameLanguage)}
                    </p>
                </div>
                {badge ? (
                    <span title={`Fonte da letra: ${badge}`}
                        className="mt-0.5 shrink-0 rounded-full bg-card px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]">
                        {badge}
                    </span>
                ) : null}
            </div>
        </div>
    )

    const tabs = (
        <div role="tablist" aria-label="Vista" className="relative mx-3 mb-2 grid rounded-full bg-card p-1 lg:max-w-lg"
            style={{ gridTemplateColumns: `repeat(${tabList.length}, minmax(0, 1fr))` }}>
            <span aria-hidden="true" className="absolute bottom-1 left-1 top-1 rounded-full bg-foreground transition-transform duration-200 ease-in-out-strong motion-reduce:transition-none"
                style={{ width: `calc((100% - 0.5rem) / ${tabList.length})`, transform: `translateX(${tabIndex * 100}%)` }} />
            {tabList.map((t) => {
                const disabled = t.id === 'karaoke' && !synced
                return (
                    <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} disabled={disabled}
                        title={disabled ? 'Esta letra não tem tempos, por isso não dá para seguir em karaoke.' : undefined}
                        onClick={() => setTab(t.id)}
                        className={`relative z-[1] min-h-[40px] whitespace-nowrap rounded-full px-1 text-[13px] font-medium sm:text-sm transition-colors duration-200 disabled:opacity-40 ${tab === t.id ? 'text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                        {t.label}
                    </button>
                )
            })}
        </div>
    )

    const lyricsArea = (
        <div className="relative min-h-0 flex-1">
            <div ref={scroller} onWheel={onUserScroll} onTouchMove={onUserScroll}
                className="absolute inset-0 overflow-y-auto overscroll-contain px-3 pb-20">
                {tab === 'challenge' ? (
                    <ChallengeView data={data} language={language} timed={challengeTimed} currentTime={currentTime} playing={playing}
                        controls={challengeControls} challenge={data.challenge} onShowLyrics={() => setTab('lyrics')} />
                ) : tab === 'karaoke' && synced ? (
                    <KaraokeView data={data} activeLineIndex={activeLineIndex} currentTime={currentTime} lineTimings={lineTimings}
                        expressionsByLine={expressionsByLine} openExpression={openExpression}
                        onOpenExpression={openExpressionAt} onCloseExpression={closeExpression} onLineTap={syncTo} />
                ) : (
                    <div className="mx-auto flex max-w-2xl flex-col gap-3">
                        {tab === 'lyrics' && (
                            <>
                                <MeaningCard meaning={data.meaning} pending={pending.meaning} error={errors.meaning}
                                    onRetry={retry && (() => retry('meaning'))} compact={!desktop} />
                                {!synced && (
                                    <p role="status" className="text-sm leading-relaxed text-muted-foreground">
                                        <span className="font-medium text-foreground">Letra sem sincronização.</span>
                                        {' '}Podes ler e explorar o significado; o karaoke e o seguir a letra ao som da música não estão disponíveis nesta faixa.
                                    </p>
                                )}
                            </>
                        )}
                        {sameLanguage ? (
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Esta música já está em {IN_LANGUAGE[language] || 'na tua língua'}, por isso não há tradução.
                                {expressionsByLine.size > 0 && ' Toca no que está sublinhado para ver o que quer dizer.'}
                            </p>
                        ) : (
                            <PartStatus pending={pending.translation} error={errors.translation}
                                onRetry={retry && (() => retry('translation'))} pendingText="A traduzir, se for preciso. A letra já está aqui." />
                        )}
                        <div className={flash >= 0 ? '[&_[aria-current=true]]:shadow-[inset_0_0_0_2px_hsl(var(--under))]' : ''}>
                            <LyricsList key={tab} data={data} layout={tab === 'side' ? 'side' : 'stacked'}
                                activeLineIndex={activeLineIndex} currentTime={following ? currentTime : -1}
                                expressionsByLine={expressionsByLine} openExpression={openExpression}
                                onOpenExpression={openExpressionAt} onCloseExpression={closeExpression}
                                onLineOpen={setVerseIndex} onLineShare={openShare} lineRefs={lineRefs} />
                        </div>
                    </div>
                )}
            </div>
            <AnimatePresence>
                {manual && tab !== 'karaoke' && tab !== 'challenge' && activeLineIndex >= 0 && (
                    // Centred by its own row: the animation sets transform, so a translate class on the button would be lost.
                    <div key="back" className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
                        <motion.button type="button" onClick={() => { clearTimeout(manualTimer.current); setManual(false) }}
                            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}
                            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                            className="pointer-events-auto min-h-[44px] rounded-full bg-foreground px-5 text-sm font-semibold text-background shadow-[0_8px_24px_rgba(5,6,26,0.5)]">
                            Voltar ao verso
                        </motion.button>
                    </div>
                )}
            </AnimatePresence>
            {!desktop && verse && (
                <VerseSheet verse={verse} variant="sheet" onClose={closeVerse}
                    onSync={synced ? syncTo : null} syncLabel={playing ? 'Este verso começa agora' : 'Tocar a partir daqui'} onShare={openShare} />
            )}
        </div>
    )

    if (desktop) {
        return (
            <div className="mx-auto grid h-[100dvh] w-full max-w-6xl grid-cols-[minmax(0,1fr)_380px] gap-6 px-4">
                <div className="flex min-h-0 flex-col">
                    {header}
                    {tabs}
                    {lyricsArea}
                </div>
                <aside aria-label="Leitor" className="flex min-h-0 flex-col gap-4 overflow-y-auto pb-6 pt-[4.5rem]">
                    {player}
                    {verse && (
                        <VerseSheet verse={verse} variant="panel" onClose={closeVerse}
                            onSync={synced ? syncTo : null} syncLabel={playing ? 'Este verso começa agora' : 'Tocar a partir daqui'} onShare={openShare} />
                    )}
                </aside>
                {shareIndex !== null && <ShareSheet data={data} index={shareIndex} expressionsByLine={expressionsByLine} desktop onClose={closeShare} />}
            </div>
        )
    }

    return (
        <div className="flex h-[100dvh] flex-col">
            {header}
            {tabs}
            {lyricsArea}
            {player && (
                <div aria-label="Leitor" role="region" className="shrink-0 border-t border-border bg-background px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
                    {player}
                </div>
            )}
            {shareIndex !== null && <ShareSheet data={data} index={shareIndex} expressionsByLine={expressionsByLine} onClose={closeShare} />}
        </div>
    )
}
