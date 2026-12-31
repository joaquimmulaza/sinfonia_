import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import ViewFade from '../ViewFade'
import { parseTime, activeIndexAt } from '@/lib/time'
import { groupByLine } from '@/lib/expressions'
import { useSyncClock } from '@/lib/useSyncClock'
import { createPlaybackClock, shiftClock, useClockValue } from '@/lib/playbackClock'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { CaretLeft, DotsThree, ExternalIcon, Restart, SyncIcon } from '../icons'
import MeaningCard, { PartStatus } from './MeaningCard'
import LyricsList from './LyricsList'
import KaraokeView from './KaraokeView'
import VerseSheet from './VerseSheet'
import ShareSheet from './ShareSheet'
import ChallengeView from './ChallengeView'
import PercebidoView from './PercebidoView'
import SongMenu from './SongMenu'
import { loadProgress, notebookOf, songKey } from '@/lib/progress'
import { dismissNote, loadLayers, noteDismissed, NOTES } from '@/lib/layers'
import OnceNote from '../home/OnceNote'
import { READ_MS, clockNow, trackUnderstood } from '@/lib/metrics'
import { useYouTube, YouTubeFrame, useFileAudio, PlayButton, SeekBar, NudgeButtons, ShiftChip, ClockTime, NUDGE_STEP, nudgeClass } from './Player'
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
    { id: 'challenge', label: 'Percebido' },
]
// "Lado a lado" and "Percebido" compare two languages, so a song in the user's own language keeps the other two.
const SAME_TABS = TABS.filter((t) => t.id === 'lyrics' || t.id === 'karaoke')
const readTab = () => {
    try { return localStorage.getItem(LAYOUT_KEY) === 'side' ? 'side' : 'lyrics' } catch { return 'lyrics' }
}
// How far a finger or the wheel must go before the lyrics stop following the song.
const SCROLL_INTENT = 16
const topWithin = (box, el) => el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
const vibrate = (ms) => { try { navigator.vibrate?.(ms) } catch { /* not supported */ } }

// The first line in view and how far it is from the top, or null while the reader is above the lyrics.
function readingAnchor(box, lines) {
    const top = box.getBoundingClientRect().top
    if (!lines[0] || lines[0].getBoundingClientRect().top >= top) return null
    const index = lines.findIndex((el) => el && el.getBoundingClientRect().bottom > top)
    return index < 0 ? null : { index, offset: lines[index].getBoundingClientRect().top - top }
}

// The song: lyrics with translation, karaoke and side by side, with the player always in view.
// The player has its own place (a bar under the lyrics on a phone, a column on the right on a
// computer), so it never covers a line, and nothing opens behind it or on top of the video.
// Phone and computer are one tree arranged by CSS, so the video survives a rotation or a resize.
// The position lives in a clock outside React: this screen renders when the line changes.
export default function SongScreen({ data, audioFile, language, onBack, initialTab = null, onDelete = null }) {
    const desktop = useMediaQuery(DESKTOP_QUERY)
    const reduce = useReducedMotion()
    const sameLanguage = Boolean(data?.same_language)
    const [tabState, setTabState] = useState(() => (data?.challenge ? 'challenge' : initialTab || readTab()))
    // The challenge is a session started from «Percebido», or straight away from a friend's link or the song of the week.
    const [challengeOn, setChallengeOn] = useState(() => Boolean(data?.challenge))
    const [challengeStage, setChallengeStage] = useState(() => (data?.challenge ? 'play' : 'intro'))
    const [excerptAt, setExcerptAt] = useState(null)
    const [menuOpen, setMenuOpen] = useState(false)
    // A yellow dot on «Percebido» only when this song has expressions to review.
    const [toReview] = useState(() => notebookOf(loadProgress(), { review: true }).some((e) => songKey(e) === songKey(data)))
    const [layers, setLayers] = useState(() => loadLayers())
    const [explored, setExplored] = useState(0)
    const [reachedEnd, setReachedEnd] = useState(false)
    const tabList = sameLanguage ? SAME_TABS : TABS
    const tab = tabList.some((t) => t.id === tabState) ? tabState : 'lyrics'
    const [openExpression, setOpenExpression] = useState(null)
    const [verseIndex, setVerseIndex] = useState(null)
    const [shareIndex, setShareIndex] = useState(null)
    const [videoFailed, setVideoFailed] = useState(false)
    const [mediaClock] = useState(createPlaybackClock)
    // Seconds of video before the lyrics' clock starts (an intro), set by syncing a line or the ±0,25 s
    // buttons. Negative when the video starts later into the song than the lyrics.
    const [videoOffset, setVideoOffset] = useState(0)
    const [audioSrc, setAudioSrc] = useState(null)
    const [flash, setFlash] = useState(-1)
    const [manual, setManual] = useState(false)
    const scroller = useRef(null)
    const lineRefs = useRef([])
    const manualTimer = useRef(0)
    const gesture = useRef({ from: 0, wheel: 0, at: 0 })
    const listTop = useRef(0) // where the lyrics were left, for when their tab comes back
    const anchorLine = useRef(null)
    const silent = useSyncClock()

    const setTab = (id) => {
        if (id !== tab && scroller.current) anchorLine.current = readingAnchor(scroller.current, lineRefs.current)
        setTabState(id)
        setOpenExpression(null)
        // Leaving «Percebido» ends the challenge, so coming back shows the level and the button again.
        if (id !== 'challenge') setChallengeOn(false)
        if (id === 'lyrics' || id === 'side') {
            try { localStorage.setItem(LAYOUT_KEY, id === 'side' ? 'side' : 'stacked') } catch { /* ignore */ }
        }
    }

    // Measurement: a song counts as understood by reading after a minute on the lyrics with the last verse seen.
    // Once per song screen; nothing is sent when the switch is off.
    const readDone = useRef(false)
    const lyricCount = data?.lyrics?.length || 0
    useEffect(() => {
        if (readDone.current || !(tab === 'lyrics' || tab === 'side') || !lyricCount) return undefined
        const last = lineRefs.current[lyricCount - 1]
        if (!last || typeof IntersectionObserver === 'undefined') return undefined
        const started = clockNow()
        let seen = false
        let timer = 0
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) seen = true
            check()
        })
        const stop = () => { observer.disconnect(); clearInterval(timer) }
        function check() {
            if (readDone.current || !seen || clockNow() - started < READ_MS) return
            readDone.current = true
            trackUnderstood('leitura')
            stop()
        }
        observer.observe(last)
        timer = setInterval(check, 5000)
        return stop
    }, [tab, lyricCount])

    // The Percebido invite waits until the last line is in view, or until 2 expressions were opened.
    useEffect(() => {
        if (!(tab === 'lyrics' || tab === 'side') || !lyricCount) return undefined
        const last = lineRefs.current[lyricCount - 1]
        if (!last || typeof IntersectionObserver === 'undefined') {
            setReachedEnd(true)
            return undefined
        }
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setReachedEnd(true)
        })
        observer.observe(last)
        return () => observer.disconnect()
    }, [tab, lyricCount])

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
    }, [videoId])

    const synced = hasSyncedTimestamps(data)
    const hasAudio = Boolean(audioFile)
    const hasVideo = !hasAudio && Boolean(videoId) && !videoFailed
    const lookingForVideo = !hasAudio && videoId === undefined && Boolean(data?.lyrics?.length) && isDatabaseLyricsSource(data?.source)

    const yt = useYouTube(hasVideo ? videoId : null, {
        clock: mediaClock,
        onError: () => setVideoFailed(true),
    })
    const file = useFileAudio(audioSrc, mediaClock)

    const playing = hasAudio ? file.playing : hasVideo ? yt.playing : silent.playing
    const lyricClock = useMemo(
        () => (hasAudio ? mediaClock : hasVideo ? shiftClock(mediaClock, videoOffset) : silent.clock),
        [hasAudio, hasVideo, mediaClock, videoOffset, silent.clock],
    )
    const moved = useClockValue(hasVideo ? mediaClock : silent.clock, (time) => time > 0)
    const following = synced && (hasAudio || moved || (!hasVideo && silent.playing))
    const lineTimings = useMemo(() => (data?.lyrics || []).map((line) => parseTime(line.time)), [data])
    const activeLineIndex = useClockValue(lyricClock, (time) => (following ? activeIndexAt(lineTimings, time) : -1))
    const expressionsByLine = useMemo(() => groupByLine(data?.expressions), [data])

    // Keep the line being sung in the top third of the lyrics, away from the player,
    // unless the user scrolled on their own in the last 4 seconds.
    useEffect(() => {
        if (activeLineIndex < 0 || manual || tab === 'karaoke' || tab === 'challenge') return
        const box = scroller.current
        const el = lineRefs.current[activeLineIndex]
        if (!box || !el || !box.scrollTo) return
        // On a computer the wheel and the trackpad keep fighting a smooth follow, so the line jumps.
        box.scrollTo({ top: Math.max(0, topWithin(box, el) - box.clientHeight * 0.3), behavior: reduce || desktop ? 'auto' : 'smooth' })
    }, [activeLineIndex, manual, tab, reduce, desktop])

    // Letra and Lado a lado have different heights: keep the line at the top of the view where it was.
    useLayoutEffect(() => {
        const box = scroller.current
        const anchor = anchorLine.current
        anchorLine.current = null
        const el = anchor && lineRefs.current[anchor.index]
        if (box && el) box.scrollTop = topWithin(box, el) - anchor.offset
    }, [tab])

    const listScroller = useCallback((el) => {
        scroller.current = el
        if (el) el.scrollTop = listTop.current
    }, [])

    const onTouchStart = (e) => { gesture.current.from = e.touches[0]?.clientY ?? 0 }
    const onTouchMove = (e) => {
        if (manual || Math.abs((e.touches[0]?.clientY ?? 0) - gesture.current.from) > SCROLL_INTENT) holdScroll()
    }
    const onWheel = (e) => {
        const g = gesture.current
        if (e.timeStamp - g.at > 250) g.wheel = 0
        g.at = e.timeStamp
        g.wheel += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
        if (manual || Math.abs(g.wheel) > SCROLL_INTENT) holdScroll()
    }
    const holdScroll = () => {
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
                setVideoOffset(mediaClock.get() - start)
            } else {
                yt.seek(start + videoOffset)
                yt.play()
            }
        } else if (hasAudio) {
            file.seek(start)
            file.play()
        } else {
            silent.seek(start)
        }
    }, [lineTimings, hasVideo, hasAudio, yt, file, silent, mediaClock, videoOffset])

    // What the challenge needs from the player: go to a moment, play, pause.
    const challengeControls = useMemo(() => ({
        seekTo: (t) => {
            if (hasVideo) yt.seek(t + videoOffset)
            else if (hasAudio) file.seek(t)
            else silent.seek(t)
        },
        play: () => (hasAudio ? file.play() : hasVideo ? yt.play() : silent.play()),
        pause: () => (hasAudio ? file.pause() : hasVideo ? yt.pause() : silent.pause()),
        setRate: (rate) => (hasAudio ? file.setRate(rate) : hasVideo ? yt.setRate(rate) : undefined),
    }), [hasVideo, hasAudio, yt, file, silent, videoOffset])
    const challengeTimed = synced && (hasVideo || hasAudio)

    const toggle = () => {
        if (hasAudio) return playing ? file.pause() : file.play()
        if (hasVideo) return playing ? yt.pause() : yt.play()
        return playing ? silent.pause() : silent.play()
    }

    const openExpressionAt = useCallback((expr, lineIndex) => {
        setOpenExpression((open) => {
            const same = open && open.lineIndex === lineIndex && open.phrase === expr.phrase
            if (!same) setExplored((n) => n + 1)
            return same ? null : { ...expr, lineIndex }
        })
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
    const verseActions = {
        onClose: closeVerse,
        onSync: synced ? syncTo : null,
        syncLabel: playing ? 'Este verso começa agora' : 'Tocar a partir daqui',
        onShare: openShare,
    }
    const nextLine = synced ? data.lyrics[activeLineIndex + 1] : null
    const songQuery = [data?.artist, data?.title].filter(Boolean).join(' ')
    const listen = {
        spotify: `https://open.spotify.com/search/${encodeURIComponent(songQuery)}`,
        youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(songQuery)}`,
    }

    // Before the first line the karaoke stage has the one button that starts things, so the player's
    // own button steps back and "Sincronizar", which would do the same, waits for the singing.
    const waitingOnStage = tab === 'karaoke' && synced && activeLineIndex < 0
    const quiet = waitingOnStage && !playing

    const syncButton = synced && nextLine && (hasVideo || !hasAudio) ? (
        <button type="button" onClick={() => syncTo(activeLineIndex + 1)} aria-label={`Sincronizar: começou agora “${nextLine.text}”`}
            className={`pressable flex min-h-[44px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--border))] hover:text-foreground ${waitingOnStage ? 'invisible' : ''}`}>
            <SyncIcon size={18} /> Sincronizar
        </button>
    ) : null

    const challengePlay = tab === 'challenge' && challengeOn && challengeStage === 'play'
    const challengeResult = tab === 'challenge' && challengeOn && challengeStage === 'result'
    const excerptLabel = excerptAt == null ? '' : `${Math.floor(excerptAt / 60)}:${String(Math.floor(excerptAt % 60)).padStart(2, '0')}`

    let player = null
    if (hasVideo) {
        // Phone: the bar on top, then the video with the controls at its side. Computer: video, bar, controls.
        // During a challenge the same frame stays first, only smaller, so the video does not stop.
        player = (
            <div className={challengePlay
                ? 'flex items-center gap-3'
                : 'grid grid-cols-[200px_minmax(0,1fr)] grid-rows-[auto_auto_1fr] gap-x-3 gap-y-1 lg:grid-cols-[auto_minmax(0,1fr)] lg:grid-rows-none lg:gap-y-3'}>
                <YouTubeFrame hostRef={yt.hostRef} compact={challengePlay}
                    className={challengePlay ? '' : 'col-start-1 row-span-2 row-start-2 lg:col-span-2 lg:row-span-1 lg:row-start-1'} />
                {challengePlay ? (
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-lg font-semibold leading-tight">{data.title}</p>
                        <p className="truncate text-sm text-muted-foreground">{data.artist}</p>
                        {excerptLabel ? <span className="mt-1 inline-flex rounded-full bg-card px-2 py-0.5 text-xs tabular-nums text-muted-foreground">{excerptLabel}</span> : null}
                    </div>
                ) : (
                    <>
                        <PlayButton playing={playing} onToggle={toggle} disabled={!yt.ready} size={56} quiet={quiet}
                            className="col-start-2 row-start-2 justify-self-center lg:col-start-1" />
                        <SeekBar clock={mediaClock} duration={yt.duration} onSeek={yt.seek} disabled={!yt.ready}
                            className="col-span-2 row-start-1 lg:col-span-1 lg:col-start-2 lg:row-start-2" />
                        <div className="col-start-2 row-start-3 flex min-w-0 flex-col gap-1 lg:col-span-2 lg:col-start-1 lg:gap-3">
                            {synced && (
                                <NudgeButtons onEarlier={() => setVideoOffset((o) => o + NUDGE_STEP)} onLater={() => setVideoOffset((o) => o - NUDGE_STEP)}
                                    earlierLabel="Atrasar a letra um quarto de segundo" laterLabel="Adiantar a letra um quarto de segundo" />
                            )}
                            {syncButton}
                            {synced && <ShiftChip seconds={-videoOffset} onReset={() => setVideoOffset(0)} />}
                        </div>
                    </>
                )}
            </div>
        )
    } else if (hasAudio) {
        player = (
            <div className="flex items-center gap-3">
                <audio ref={file.audioRef} src={audioSrc} autoPlay preload="auto" className="hidden" />
                <PlayButton playing={playing} onToggle={toggle} size={56} quiet={quiet} />
                <SeekBar clock={mediaClock} duration={file.duration} onSeek={file.seek} />
            </div>
        )
    } else if (synced) {
        const linkCls = 'pressable inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] hover:bg-card'
        const mainCls = `pressable min-h-[44px] flex-1 whitespace-nowrap rounded-full px-3 font-semibold ${quiet ? 'bg-card text-foreground' : 'bg-primary text-primary-foreground'}`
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
                    <button type="button" onClick={() => silent.nudge(-NUDGE_STEP)} aria-label="Atrasar um quarto de segundo" className={nudgeClass}>−0,25 s</button>
                    {silent.playing ? (
                        <button type="button" onClick={silent.pause} aria-label="Pausa" className={mainCls}>Pausa</button>
                    ) : (
                        <button type="button" onClick={silent.play} aria-label="Seguir a letra sem som" className={mainCls}>Seguir a letra</button>
                    )}
                    <button type="button" onClick={() => silent.nudge(NUDGE_STEP)} aria-label="Adiantar um quarto de segundo" className={nudgeClass}>+0,25 s</button>
                    <button type="button" onClick={silent.reset} aria-label="Recomeçar" className="pressable grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-card"><Restart size={18} /></button>
                    <ClockTime clock={silent.clock} className="w-9 text-center text-sm tabular-nums text-muted-foreground" />
                </div>
                <div className="flex items-center gap-2">
                    {syncButton}
                    <ShiftChip seconds={silent.nudged} onReset={() => silent.nudge(-silent.nudged)} />
                </div>
            </div>
        )
    }

    const tabIndex = tabList.findIndex((t) => t.id === tab)
    const badge = sourceBadgeLabel(data.source)
    const header = (
        <div className="header-safe flex items-center gap-2 px-2 pb-2">
            <button type="button" onClick={onBack} aria-label="Voltar ao início"
                className="grid h-11 w-11 shrink-0 place-items-center pressable rounded-full hover:bg-card">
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
            {onDelete && (
                <button type="button" onClick={() => setMenuOpen(true)} aria-label="Mais opções da música" aria-haspopup="dialog"
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full pressable hover:bg-card">
                    <DotsThree size={22} />
                </button>
            )}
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
                        className={`relative z-[1] min-h-[44px] whitespace-nowrap rounded-full px-1 text-[13px] font-medium sm:text-sm transition-colors duration-200 disabled:opacity-40 ${tab === t.id ? 'text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                        {t.label}
                        {t.id === 'challenge' && toReview && tab !== 'challenge' && (
                            <span aria-hidden="true" className="absolute right-2 top-2 h-[7px] w-[7px] rounded-full bg-under" />
                        )}
                        {t.id === 'challenge' && toReview && <span className="sr-only"> (há expressões a rever)</span>}
                    </button>
                )
            })}
        </div>
    )

    const panelCls = 'absolute inset-0 overflow-y-auto overscroll-contain px-3'
    const lyricsArea = (
        // Clipped, so the verse sheet slides in and out at the edge of the player, never over the video.
        <div className="relative min-h-0 flex-1 overflow-clip">
            {/* Each kind of tab has its own scroll, so the two that cross over don't move each other. */}
            <AnimatePresence initial={false}>
                {tab === 'challenge' ? (
                    <ViewFade key="challenge" className={challengePlay
                        ? 'absolute inset-0 flex min-h-0 flex-col overflow-hidden px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]'
                        : challengeResult
                            ? 'absolute inset-0 flex min-h-0 flex-col overflow-hidden px-3'
                            : `${panelCls} pb-24`}>
                        {challengeOn ? (
                            <ChallengeView data={data} language={language} timed={challengeTimed} clock={lyricClock} playing={playing}
                                controls={challengeControls} challenge={data.challenge} onShowLyrics={() => { setChallengeOn(false); setChallengeStage('intro'); setTab('lyrics') }}
                                onStage={setChallengeStage} onExcerpt={setExcerptAt} />
                        ) : (
                            <PercebidoView data={data} onStart={() => { setChallengeStage('play'); setChallengeOn(true) }} />
                        )}
                    </ViewFade>
                ) : tab === 'karaoke' && synced ? (
                    <ViewFade key="karaoke" className={panelCls}>
                        <KaraokeView data={data} activeLineIndex={activeLineIndex} clock={lyricClock} lineTimings={lineTimings}
                            expressionsByLine={expressionsByLine} openExpression={openExpression} playing={playing}
                            hasSound={hasVideo || hasAudio} canStart={hasAudio || yt.ready} onStart={toggle}
                            onOpenExpression={openExpressionAt} onCloseExpression={closeExpression} onLineTap={syncTo} />
                    </ViewFade>
                ) : (
                    <ViewFade key="list" ref={listScroller} onScroll={(e) => { listTop.current = e.currentTarget.scrollTop }}
                        onWheel={onWheel} onTouchStart={onTouchStart} onTouchMove={onTouchMove} className={`${panelCls} pb-20`}>
                        <div className={`mx-auto flex max-w-2xl flex-col gap-3 ${tab === 'side' ? 'lyrics-side' : 'lyrics-stacked'}`}>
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
                                <LyricsList data={data} layout={tab === 'side' ? 'side' : 'stacked'}
                                    activeLineIndex={activeLineIndex} clock={lyricClock}
                                    expressionsByLine={expressionsByLine} openExpression={openExpression}
                                    onOpenExpression={openExpressionAt} onCloseExpression={closeExpression}
                                    onLineOpen={setVerseIndex} onLineShare={openShare} lineRefs={lineRefs} />
                            </div>
                            {!sameLanguage && !data?.challenge && layers.reached < 2 && !noteDismissed(layers, NOTES.invite) && (reachedEnd || explored >= 2) && (
                                <OnceNote
                                    onDismiss={() => setLayers(dismissNote(NOTES.invite))}
                                    action={(
                                        <div className="flex flex-wrap gap-2">
                                            <button type="button" onClick={() => setTab('challenge')}
                                                className="min-h-[44px] rounded-full px-4 text-sm font-semibold text-tongue shadow-[inset_0_0_0_1.5px_hsl(var(--tongue))] pressable">
                                                Abrir Percebido
                                            </button>
                                            <button type="button" onClick={() => setLayers(dismissNote(NOTES.invite))}
                                                className="min-h-[44px] rounded-full px-4 text-sm text-muted-foreground pressable">
                                                Agora não
                                            </button>
                                        </div>
                                    )}>
                                    Já leste a letra. Em Percebido vês o que entendeste e podes fazer um desafio.
                                </OnceNote>
                            )}
                        </div>
                    </ViewFade>
                )}
            </AnimatePresence>
            <AnimatePresence>
                {manual && tab !== 'karaoke' && tab !== 'challenge' && activeLineIndex >= 0 && (
                    // Centred by its own row: the animation sets transform, so a translate class on the button would be lost.
                    <div key="back" className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
                        <motion.button type="button" onClick={() => { clearTimeout(manualTimer.current); setManual(false) }}
                            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}
                            whileTap={reduce ? undefined : { scale: 0.97 }} transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                            className="pointer-events-auto min-h-[44px] rounded-full bg-foreground px-5 text-sm font-semibold text-background shadow-[0_8px_24px_rgba(5,6,26,0.5)]">
                            Voltar ao verso
                        </motion.button>
                    </div>
                )}
            </AnimatePresence>
            <AnimatePresence>
                {!desktop && verse && <VerseSheet key="sheet" verse={verse} variant="sheet" {...verseActions} />}
            </AnimatePresence>
        </div>
    )

    return (
        <div className={`flex h-[100dvh] min-h-[100dvh] w-full flex-col ${challengePlay ? '' : 'lg:mx-auto lg:grid lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[minmax(0,1fr)] lg:gap-6 lg:px-4'}`}>
            <div className={`flex min-h-0 flex-1 flex-col ${challengePlay ? 'order-2' : ''}`}>
                {!challengePlay && header}
                {!challengePlay && tabs}
                {lyricsArea}
            </div>
            {(player || desktop) && (
                <div aria-label="Leitor" role={desktop && !challengePlay ? 'complementary' : 'region'}
                    hidden={challengeResult && !desktop}
                    className={`shrink-0 bg-background px-3 ${challengeResult && !desktop ? 'hidden' : ''} ${challengePlay ? 'order-1 header-safe pb-2' : 'border-t border-border pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 lg:flex lg:min-h-0 lg:flex-col lg:gap-4 lg:overflow-y-auto lg:border-0 lg:px-0 lg:pb-6 lg:pt-[4.5rem]'}`}>
                    {challengePlay && (
                        <button type="button" onClick={onBack} aria-label="Voltar ao início"
                            className="mb-2 grid h-11 w-11 place-items-center pressable rounded-full hover:bg-card">
                            <CaretLeft />
                        </button>
                    )}
                    {player}
                    <AnimatePresence>
                        {desktop && verse && <VerseSheet key="panel" verse={verse} variant="panel" {...verseActions} />}
                    </AnimatePresence>
                </div>
            )}
            <AnimatePresence>
                {shareIndex !== null && <ShareSheet key="share" data={data} index={shareIndex} expressionsByLine={expressionsByLine} desktop={desktop} onClose={closeShare} />}
            </AnimatePresence>
            <AnimatePresence>
                {menuOpen && onDelete && (
                    <SongMenu key="menu" title={data.title} subtitle={data.artist} onClose={() => setMenuOpen(false)}
                        onDelete={() => { setMenuOpen(false); onDelete() }} />
                )}
            </AnimatePresence>
        </div>
    )
}
