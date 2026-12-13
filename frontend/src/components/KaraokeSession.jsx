import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Play, Pause, RotateCcw, ListMusic, Mic2, ExternalLink } from 'lucide-react'
import AudioPlayer from './AudioPlayer'
import YouTubePlayer from './YouTubePlayer'
import ResultsView from './ResultsView'
import KaraokeMode from './KaraokeMode'
import { ExpressionNote } from './ExpressionText'
import { Button } from '@/components/ui/button'
import { parseTime, activeIndexAt } from '@/lib/time'
import { groupByLine } from '@/lib/expressions'
import { useSyncClock } from '@/lib/useSyncClock'

const formatClock = (seconds) => {
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60).toString().padStart(2, '0')
    return `${m}:${s}`
}

export default function KaraokeSession({ data, audioFile }) {
    const [audioTime, setAudioTime] = useState(0)
    const [videoTime, setVideoTime] = useState(0)
    const [videoFailed, setVideoFailed] = useState(false)
    // Seconds of video before the lyrics' clock starts (an intro), set by tapping a line or the ±0,5 s buttons.
    const [videoOffset, setVideoOffset] = useState(0)
    const videoRef = useRef(null)
    const [audioSrc, setAudioSrc] = useState(null)
    const [mode, setMode] = useState('list') // list or karaoke
    const [openExpression, setOpenExpression] = useState(null)
    const clock = useSyncClock()
    const audioRef = useRef(null)

    // Create an object URL for the local audio file, when there is one.
    useEffect(() => {
        if (!audioFile) {
            setAudioSrc(null)
            return undefined
        }
        const url = URL.createObjectURL(audioFile)
        setAudioSrc(url)
        return () => URL.revokeObjectURL(url)
    }, [audioFile])

    // A new song gets a fresh video state.
    const videoId = audioFile ? null : data?.videoId
    useEffect(() => {
        setVideoFailed(false)
        setVideoOffset(0)
        setVideoTime(0)
    }, [videoId])

    const synced = data?.synced !== false
    const hasAudio = Boolean(audioFile)
    // One player: the user's file, else the song's YouTube video, else a clock the user starts with the music.
    const hasVideo = !hasAudio && Boolean(videoId) && !videoFailed
    const lookingForVideo = !hasAudio && videoId === undefined && Boolean(data?.lyrics?.length) && data?.source === 'lrclib'
    const currentTime = hasAudio ? audioTime : hasVideo ? Math.max(0, videoTime - videoOffset) : clock.time
    const following = synced && (hasAudio || (hasVideo && videoTime > 0) || clock.playing || clock.time > 0)

    const lineTimings = useMemo(() => (data?.lyrics || []).map((line) => parseTime(line.time)), [data])
    const activeLineIndex = useMemo(
        () => (following ? activeIndexAt(lineTimings, currentTime) : -1),
        [following, currentTime, lineTimings]
    )
    const expressionsByLine = useMemo(() => groupByLine(data?.expressions), [data])

    const handleTimeUpdate = useCallback((time) => setAudioTime(time), [])
    const handleVideoTime = useCallback((time) => setVideoTime(time), [])
    const handleVideoError = useCallback(() => setVideoFailed(true), [])
    const handleOpenExpression = useCallback((expr, lineIndex) => {
        setOpenExpression((open) => (open && open.lineIndex === lineIndex && open.phrase === expr.phrase ? null : { ...expr, lineIndex }))
    }, [])
    const handleCloseExpression = useCallback(() => setOpenExpression(null), [])

    // One-tap sync: tapping a line says "this line starts now" (or jumps the local file to it).
    const handleLineTap = useCallback((index) => {
        const start = lineTimings[index]
        if (start === null || start === undefined) return
        if (hasVideo) {
            const player = videoRef.current
            if (player?.playing()) {
                // "This line starts now": absorb the video's intro into the offset.
                setVideoOffset(Math.max(0, videoTime - start))
            } else if (player) {
                player.seek(start + videoOffset)
                player.play()
            }
        } else if (hasAudio && audioRef.current) {
            audioRef.current.currentTime = start
            setAudioTime(start)
            audioRef.current.play?.()?.catch?.(() => { })
        } else {
            clock.seek(start)
        }
    }, [lineTimings, hasAudio, hasVideo, videoTime, videoOffset, clock])
    const lineTap = synced ? handleLineTap : null

    if (audioFile && !audioSrc) return <div role="status" className="p-4 text-muted-foreground">A preparar o áudio...</div>

    const showClock = !hasAudio && !hasVideo && synced
    const songQuery = [data?.artist, data?.title].filter(Boolean).join(' ')
    const listenLinks = {
        spotify: `https://open.spotify.com/search/${encodeURIComponent(songQuery)}`,
        youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(songQuery)}`,
    }

    return (
        <div className="relative flex flex-col h-full">
            <div className="flex flex-wrap items-center gap-2 mb-2 px-4">
                <div role="tablist" aria-label="Vista" className="inline-flex rounded-lg bg-muted p-1">
                    <button type="button" role="tab" aria-selected={mode === 'list'} onClick={() => setMode('list')}
                        className={`flex items-center gap-1 rounded-md px-3 min-h-[40px] text-sm ${mode === 'list' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>
                        <ListMusic className="w-4 h-4" aria-hidden="true" /> Letra completa
                    </button>
                    <button type="button" role="tab" aria-selected={mode === 'karaoke'} onClick={() => setMode('karaoke')}
                        disabled={!synced}
                        title={synced ? undefined : 'Esta letra não tem tempos, por isso não dá para seguir em karaoke.'}
                        className={`flex items-center gap-1 rounded-md px-3 min-h-[40px] text-sm disabled:opacity-50 ${mode === 'karaoke' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>
                        <Mic2 className="w-4 h-4" aria-hidden="true" /> Karaoke
                    </button>
                </div>
                {(data?.expressions?.length || 0) > 0 && (
                    <span className="text-xs text-muted-foreground">Toca nas expressões sublinhadas para ver o que querem dizer.</span>
                )}
            </div>

            <div className={`flex-1 overflow-hidden ${hasVideo ? 'pb-72' : showClock ? 'pb-56 sm:pb-44' : audioSrc ? 'pb-24' : ''}`}>
                {mode === 'karaoke' && synced ? (
                    <div className="max-w-3xl mx-auto">
                        <KaraokeMode
                            data={data}
                            activeLineIndex={activeLineIndex}
                            expressionsByLine={expressionsByLine}
                            openExpression={openExpression}
                            onOpenExpression={handleOpenExpression}
                            onLineTap={lineTap}
                        />
                        {openExpression && <div className="px-4"><ExpressionNote expression={openExpression} onClose={handleCloseExpression} /></div>}
                    </div>
                ) : (
                    <ResultsView
                        data={data}
                        activeLineIndex={activeLineIndex}
                        currentTime={following ? currentTime : -1}
                        expressionsByLine={expressionsByLine}
                        openExpression={openExpression}
                        onOpenExpression={handleOpenExpression}
                        onCloseExpression={handleCloseExpression}
                        onLineTap={lineTap}
                    />
                )}
            </div>

            {audioSrc && <AudioPlayer src={audioSrc} onTimeUpdate={handleTimeUpdate} audioRef={audioRef} />}

            {hasVideo && (
                <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-background/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md">
                    <div className="mx-auto max-w-2xl">
                        <YouTubePlayer videoId={videoId} title={data?.title} artist={data?.artist}
                            onTimeUpdate={handleVideoTime} onError={handleVideoError} controllerRef={videoRef}>
                            {synced && (
                                <div className="flex items-center gap-1">
                                    <Button type="button" variant="outline" className="h-9 px-2 text-xs" onClick={() => setVideoOffset((o) => o + 0.5)} aria-label="Atrasar a letra meio segundo">−0,5 s</Button>
                                    <Button type="button" variant="outline" className="h-9 px-2 text-xs" onClick={() => setVideoOffset((o) => o - 0.5)} aria-label="Adiantar a letra meio segundo">+0,5 s</Button>
                                    <span className="sr-only">Letra fora de tempo? Toca na linha quando ela começar.</span>
                                </div>
                            )}
                        </YouTubePlayer>
                        {synced && (
                            <p className="mt-1 text-center text-[11px] text-muted-foreground" aria-hidden="true">Letra fora de tempo? Toca na linha quando ela começar.</p>
                        )}
                    </div>
                </div>
            )}

            {showClock && (
                <div className="fixed bottom-0 left-0 right-0 bg-background/90 backdrop-blur-md border-t border-border px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] z-50">
                    <div className="container max-w-screen-2xl mx-auto flex flex-col items-center gap-2">
                        <p className="text-xs text-muted-foreground text-center max-w-xl" role="status">
                            {lookingForVideo
                                ? 'A procurar a música no YouTube...'
                                : 'Aqui só há a letra, sem som. Põe a música a tocar noutra app e toca na primeira linha quando começar a ser cantada.'}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            <a href={listenLinks.spotify} target="_blank" rel="noopener noreferrer"
                                className="inline-flex h-11 items-center gap-1 rounded-md border border-input px-3 text-sm font-medium hover:bg-accent">
                                Ouvir no Spotify <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                            <a href={listenLinks.youtube} target="_blank" rel="noopener noreferrer"
                                className="inline-flex h-11 items-center gap-1 rounded-md border border-input px-3 text-sm font-medium hover:bg-accent">
                                Ouvir no YouTube <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            <Button type="button" variant="outline" className="h-11 px-3" onClick={() => clock.nudge(-0.5)} aria-label="Atrasar meio segundo">−0,5 s</Button>
                            {clock.playing ? (
                                <Button type="button" onClick={clock.pause} className="h-11 gap-1 px-5"><Pause className="w-4 h-4" aria-hidden="true" /> Pausa</Button>
                            ) : (
                                <Button type="button" onClick={clock.play} className="h-11 gap-1 px-5" aria-label="Seguir a letra sem som">
                                    <Play className="w-4 h-4" aria-hidden="true" /> Seguir a letra
                                </Button>
                            )}
                            <Button type="button" variant="outline" className="h-11 px-3" onClick={() => clock.nudge(0.5)} aria-label="Adiantar meio segundo">+0,5 s</Button>
                            <Button type="button" variant="ghost" className="h-11 w-11 p-0" onClick={clock.reset} aria-label="Recomeçar"><RotateCcw className="w-4 h-4" aria-hidden="true" /></Button>
                            <span className="font-mono text-sm tabular-nums w-12 text-center" aria-live="off">{formatClock(clock.time)}</span>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
