import React, { useCallback, useEffect, useRef, useState } from 'react'
import { loadYouTubeApi } from '@/lib/youtube'
import { PlayIcon, PauseIcon } from '../icons'

export const formatClock = (seconds) => {
    const total = Math.max(0, Math.floor(seconds || 0))
    return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`
}

// The song on YouTube through the official IFrame player. YouTube's own controls are hidden and
// Sinfonia's drive it; the frame stays visible, uncovered and at least 200 by 200 px, as YouTube asks.
export function useYouTube(videoId, { onTimeUpdate, onError }) {
    const hostRef = useRef(null)
    const playerRef = useRef(null)
    const [ready, setReady] = useState(false)
    const [playing, setPlaying] = useState(false)
    const [time, setTime] = useState(0)
    const [duration, setDuration] = useState(0)
    const callbacks = useRef({ onTimeUpdate, onError })
    callbacks.current = { onTimeUpdate, onError }

    useEffect(() => {
        if (!videoId) return undefined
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
            playerRef.current = null
            player?.destroy?.()
        }
    }, [videoId])

    const play = useCallback(() => { playerRef.current?.playVideo?.(); setPlaying(true) }, [])
    const pause = useCallback(() => { playerRef.current?.pauseVideo?.(); setPlaying(false) }, [])
    const seek = useCallback((seconds) => {
        const to = Math.max(0, seconds)
        playerRef.current?.seekTo?.(to, true)
        setTime(to)
        callbacks.current.onTimeUpdate?.(to)
    }, [])
    const isPlaying = useCallback(() => {
        const p = playerRef.current
        return Boolean(p && window.YT && p.getPlayerState?.() === window.YT.PlayerState.PLAYING)
    }, [])
    // Slower or normal speed. YouTube takes it as a suggestion and rounds to a speed the video has.
    const setRate = useCallback((rate) => { try { playerRef.current?.setPlaybackRate?.(rate) } catch { /* not supported */ } }, [])

    return { hostRef, ready, playing, time, duration, play, pause, seek, isPlaying, setRate }
}

// The video frame. On a phone it is a 200 px square; on a computer it fills the column at 200 px high.
export function YouTubeFrame({ hostRef, wide }) {
    return (
        <div className={`h-[200px] shrink-0 overflow-hidden rounded-voice bg-black ${wide ? 'w-full' : 'w-[200px]'}`}>
            <div ref={hostRef} title="A música no YouTube" className="h-full w-full" />
        </div>
    )
}

// The user's own file, played by a plain <audio> element with Sinfonia's controls.
export function useFileAudio(src, onTimeUpdate) {
    const audioRef = useRef(null)
    const [playing, setPlaying] = useState(false)
    const [time, setTime] = useState(0)
    const [duration, setDuration] = useState(0)
    const cb = useRef(onTimeUpdate)
    cb.current = onTimeUpdate

    useEffect(() => {
        const audio = audioRef.current
        if (!audio) return undefined
        const tick = () => { setTime(audio.currentTime); cb.current?.(audio.currentTime) }
        const meta = () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
        const on = () => setPlaying(true)
        const off = () => setPlaying(false)
        audio.addEventListener('timeupdate', tick)
        audio.addEventListener('loadedmetadata', meta)
        audio.addEventListener('play', on)
        audio.addEventListener('pause', off)
        return () => {
            audio.removeEventListener('timeupdate', tick)
            audio.removeEventListener('loadedmetadata', meta)
            audio.removeEventListener('play', on)
            audio.removeEventListener('pause', off)
        }
    }, [src])

    const play = useCallback(() => { audioRef.current?.play?.()?.catch?.(() => { }) }, [])
    const pause = useCallback(() => { audioRef.current?.pause?.() }, [])
    const seek = useCallback((seconds) => {
        if (!audioRef.current) return
        audioRef.current.currentTime = Math.max(0, seconds)
        setTime(Math.max(0, seconds))
        cb.current?.(Math.max(0, seconds))
    }, [])
    const setRate = useCallback((rate) => { if (audioRef.current) audioRef.current.playbackRate = rate }, [])
    return { audioRef, playing, time, duration, play, pause, seek, setRate, ready: true }
}

export function PlayButton({ playing, onToggle, disabled, playLabel = 'Tocar a música', size = 64 }) {
    return (
        <button type="button" onClick={() => {
            try { navigator.vibrate?.(8) } catch { /* not supported */ }
            onToggle()
        }} disabled={disabled}
            aria-label={playing ? 'Pausa' : playLabel}
            style={{ width: size, height: size }}
            className="grid shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97] disabled:opacity-50 motion-reduce:active:scale-100">
            {playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
        </button>
    )
}

export function SeekBar({ time, duration, onSeek, disabled }) {
    const max = Math.max(1, Math.round(duration))
    return (
        <div className="flex w-full items-center gap-2 text-xs tabular-nums text-muted-foreground">
            <span className="w-9 text-right">{formatClock(time)}</span>
            <input type="range" min="0" max={max} step="1" value={Math.min(Math.round(time), max)}
                onChange={(e) => onSeek(Number(e.target.value))} disabled={disabled || !duration}
                aria-label="Posição na música"
                className="h-11 min-w-0 flex-1 accent-[hsl(var(--primary))]" />
            <span className="w-9">{formatClock(duration)}</span>
        </div>
    )
}

export function NudgeButtons({ onEarlier, onLater, earlierLabel, laterLabel }) {
    const cls = 'min-h-[44px] flex-1 rounded-full bg-card px-3 text-sm tabular-nums transition-colors duration-150 hover:bg-accent'
    return (
        <div className="flex gap-2">
            <button type="button" onClick={onEarlier} aria-label={earlierLabel} className={cls}>−0,5 s</button>
            <button type="button" onClick={onLater} aria-label={laterLabel} className={cls}>+0,5 s</button>
        </div>
    )
}
