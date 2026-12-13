import React, { useEffect, useRef, useState } from 'react'
import { Play, Pause } from 'lucide-react'
import { loadYouTubeApi } from '@/lib/youtube'
import { Button } from '@/components/ui/button'

const formatClock = (seconds) => {
    const total = Math.max(0, Math.floor(seconds || 0))
    return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`
}

// The song on YouTube, played inside the app through the official IFrame player. YouTube's own
// controls are hidden and Sinfonia's play, pause and seek drive the player; the player itself stays
// visible, uncovered and at least 200 px high, as YouTube's terms ask. Reports its time like an
// <audio> element and gives the parent seek/play/playing through controllerRef.
export default function YouTubePlayer({ videoId, title, artist, onTimeUpdate, onError, controllerRef, children }) {
    const hostRef = useRef(null)
    const playerRef = useRef(null)
    const [playing, setPlaying] = useState(false)
    const [time, setTime] = useState(0)
    const [duration, setDuration] = useState(0)
    const [ready, setReady] = useState(false)
    const callbacks = useRef({ onTimeUpdate, onError })
    callbacks.current = { onTimeUpdate, onError }

    useEffect(() => {
        let player = null
        let timer = null
        let cancelled = false
        setReady(false)
        setPlaying(false)
        setTime(0)
        setDuration(0)
        loadYouTubeApi().then((YT) => {
            if (cancelled || !hostRef.current) return
            player = new YT.Player(hostRef.current, {
                videoId,
                width: '100%',
                height: '100%',
                host: 'https://www.youtube-nocookie.com',
                playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, modestbranding: 1 },
                events: {
                    onReady: () => { if (!cancelled) setReady(true) },
                    onError: () => callbacks.current.onError?.(),
                },
            })
            playerRef.current = player
            const isPlaying = () => player.getPlayerState?.() === YT.PlayerState.PLAYING
            if (controllerRef) {
                controllerRef.current = {
                    seek: (seconds) => player.seekTo?.(Math.max(0, seconds), true),
                    play: () => player.playVideo?.(),
                    playing: isPlaying,
                }
            }
            timer = setInterval(() => {
                const now = player.getCurrentTime?.()
                if (typeof now === 'number') {
                    setTime(now)
                    callbacks.current.onTimeUpdate?.(now)
                }
                const length = player.getDuration?.()
                if (typeof length === 'number' && length > 0) setDuration(length)
                setPlaying(isPlaying())
            }, 200)
        }).catch(() => {
            if (!cancelled) callbacks.current.onError?.()
        })
        return () => {
            cancelled = true
            clearInterval(timer)
            if (controllerRef) controllerRef.current = null
            playerRef.current = null
            player?.destroy?.()
        }
    }, [videoId, controllerRef])

    const toggle = () => {
        const player = playerRef.current
        if (!player) return
        if (playing) {
            player.pauseVideo?.()
            setPlaying(false)
        } else {
            player.playVideo?.()
            setPlaying(true)
        }
    }

    const seek = (event) => {
        const seconds = Number(event.target.value)
        playerRef.current?.seekTo?.(seconds, true)
        setTime(seconds)
        callbacks.current.onTimeUpdate?.(seconds)
    }

    // A compact dock: the official player at its smallest allowed size (200 x 200) on one side,
    // Sinfonia's controls on the other, so the lyrics keep most of the screen.
    return (
        <div className="flex w-full items-stretch gap-3">
            <div className="h-[200px] w-[200px] shrink-0 overflow-hidden rounded-[calc(var(--radius)*0.6)] bg-black">
                <div ref={hostRef} title="A música no YouTube" className="h-full w-full" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 py-1">
                {(title || artist) && (
                    <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{title}</p>
                        <p className="truncate text-xs text-muted-foreground">{artist}</p>
                    </div>
                )}
                <div className="flex items-center gap-2">
                    <Button type="button" onClick={toggle} disabled={!ready} className="h-11 w-11 shrink-0 rounded-full p-0"
                        aria-label={playing ? 'Pausa' : 'Tocar a música'}>
                        {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                    </Button>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {formatClock(time)} / {formatClock(duration)}
                    </span>
                </div>
                <input type="range" min="0" max={Math.max(1, Math.round(duration))} step="1" value={Math.min(Math.round(time), Math.round(duration) || 0)}
                    onChange={seek} disabled={!ready || !duration} aria-label="Posição na música"
                    className="h-6 w-full accent-primary" />
                {children}
            </div>
        </div>
    )
}
