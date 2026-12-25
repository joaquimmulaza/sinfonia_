import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { loadYouTubeApi } from '@/lib/youtube'
import { createPollReader } from '@/lib/playbackClock'
import { formatShift } from '@/lib/karaoke'
import { PlayIcon, PauseIcon } from '../icons'

export const formatClock = (seconds) => {
    const total = Math.max(0, Math.floor(seconds || 0))
    return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`
}

// The song on YouTube through the official IFrame player. YouTube's own controls are hidden and
// Sinfonia's drive it; the frame stays visible, uncovered and at least 200 by 200 px, as YouTube asks.
// The position goes to `clock`, not to React state, so playing doesn't render the screen again.
const START_WAIT_MS = 2500

export function useYouTube(videoId, { clock, onError }) {
    const hostRef = useRef(null)
    const playerRef = useRef(null)
    const askedToPlay = useRef(0) // until when a play() still loading counts as playing
    const [ready, setReady] = useState(false)
    const [playing, setPlaying] = useState(false)
    const [duration, setDuration] = useState(0)
    const callbacks = useRef({ onError })
    callbacks.current = { onError }

    useEffect(() => {
        if (!videoId) return undefined
        let player = null
        let timer = null
        let cancelled = false
        setReady(false)
        setPlaying(false)
        askedToPlay.current = 0
        clock.sample(0, false)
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
            const read = createPollReader()
            timer = setInterval(() => {
                const state = player.getPlayerState?.()
                const running = state === YT.PlayerState.PLAYING
                const now = player.getCurrentTime?.()
                const reading = typeof now === 'number' ? read(now, running) : null
                if (reading) clock.sample(reading.time, reading.running)
                const length = player.getDuration?.()
                if (typeof length === 'number' && length > 0) setDuration(length)
                if (running) askedToPlay.current = 0
                // Loading counts as playing for the buttons, so they don't flicker while the song starts.
                setPlaying(running || state === YT.PlayerState.BUFFERING || performance.now() < askedToPlay.current)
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
    }, [videoId, clock])

    const play = useCallback(() => {
        askedToPlay.current = performance.now() + START_WAIT_MS
        playerRef.current?.playVideo?.()
        setPlaying(true)
    }, [])
    const pause = useCallback(() => {
        askedToPlay.current = 0
        playerRef.current?.pauseVideo?.()
        setPlaying(false)
    }, [])
    const seek = useCallback((seconds) => {
        const to = Math.max(0, seconds)
        playerRef.current?.seekTo?.(to, true)
        clock.set(to, { settle: true })
    }, [clock])
    const isPlaying = useCallback(() => {
        const p = playerRef.current
        return Boolean(p && window.YT && p.getPlayerState?.() === window.YT.PlayerState.PLAYING)
    }, [])
    // Slower or normal speed. YouTube takes it as a suggestion and rounds to a speed the video has.
    const setRate = useCallback((rate) => {
        try {
            playerRef.current?.setPlaybackRate?.(rate)
            clock.setRate(rate)
        } catch { /* not supported */ }
    }, [clock])

    return { hostRef, ready, playing, duration, play, pause, seek, isPlaying, setRate }
}

// The video frame. On a phone it is a 200 px square; on a computer it fills the column at 200 px high.
// Only CSS tells the two apart: moving the frame in the page would stop the video.
export function YouTubeFrame({ hostRef, className = '', compact = false }) {
    const size = compact ? 'h-[112px] w-[112px]' : 'h-[200px] w-[200px] lg:w-full'
    return (
        <div className={`${size} shrink-0 overflow-hidden rounded-voice bg-black ${className}`}>
            <div ref={hostRef} title="A música no YouTube" className="h-full w-full" />
        </div>
    )
}

// The user's own file, played by a plain <audio> element with Sinfonia's controls.
export function useFileAudio(src, clock) {
    const audioRef = useRef(null)
    const [playing, setPlaying] = useState(false)
    const [duration, setDuration] = useState(0)

    useEffect(() => {
        const audio = audioRef.current
        if (!audio) return undefined
        const tick = () => clock.sample(audio.currentTime, !audio.paused)
        const stall = () => clock.sample(audio.currentTime, false)
        const meta = () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
        const on = () => setPlaying(true)
        const off = () => { stall(); setPlaying(false) }
        const moving = ['timeupdate', 'playing', 'seeked']
        moving.forEach((name) => audio.addEventListener(name, tick))
        audio.addEventListener('waiting', stall)
        audio.addEventListener('loadedmetadata', meta)
        audio.addEventListener('play', on)
        audio.addEventListener('pause', off)
        return () => {
            moving.forEach((name) => audio.removeEventListener(name, tick))
            audio.removeEventListener('waiting', stall)
            audio.removeEventListener('loadedmetadata', meta)
            audio.removeEventListener('play', on)
            audio.removeEventListener('pause', off)
        }
    }, [src, clock])

    const play = useCallback(() => { audioRef.current?.play?.()?.catch?.(() => { }) }, [])
    const pause = useCallback(() => { audioRef.current?.pause?.() }, [])
    const seek = useCallback((seconds) => {
        if (!audioRef.current) return
        const to = Math.max(0, seconds)
        audioRef.current.currentTime = to
        clock.set(to, { settle: true })
    }, [clock])
    const setRate = useCallback((rate) => {
        if (!audioRef.current) return
        audioRef.current.playbackRate = rate
        clock.setRate(rate)
    }, [clock])
    return { audioRef, playing, duration, play, pause, seek, setRate, ready: true }
}

export function PlayButton({ playing, onToggle, disabled, playLabel = 'Tocar a música', size = 64, quiet = false, className = '' }) {
    return (
        <button type="button" onClick={() => {
            try { navigator.vibrate?.(8) } catch { /* not supported */ }
            onToggle()
        }} disabled={disabled}
            aria-label={playing ? 'Pausa' : playLabel}
            style={{ width: size, height: size }}
            className={`pressable grid shrink-0 place-items-center rounded-full disabled:opacity-50 ${quiet ? 'bg-card text-foreground' : 'bg-primary text-primary-foreground'} ${className}`}>
            {playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
        </button>
    )
}

export const SEEK_STEP = 0.2
// Parts of the bar the thumb moves in: finer than a pixel of a phone, so most frames write nothing.
const BAR_PARTS = 2000

// The bar follows the clock by writing to the page, not to React: it renders when the song's length
// changes. What is seen is a line that scales and a thumb that slides; the real slider lies on top,
// invisible, for the finger, the keyboard and screen readers.
// While the thumb is held it follows the finger and nothing else; the song moves when it is let go.
export function SeekBar({ clock, duration, onSeek, disabled, className = '' }) {
    const input = useRef(null)
    const fill = useRef(null)
    const thumb = useRef(null)
    const label = useRef(null)
    const show = useRef(() => {})
    const held = useRef(null) // { value } while a pointer is down
    const release = useRef(null)
    useEffect(() => () => release.current?.(), [])

    const max = Math.max(1, Math.round(duration))

    useLayoutEffect(() => {
        const painted = {}
        const animated = typeof fill.current.animate === 'function'
        let motion = null // { fill, thumb, from, stamp, rate } while the song carries the bar
        const place = (share) => {
            fill.current.style.transform = `scaleX(${share})`
            thumb.current.style.transform = `translate3d(${share * 100}%, 0, 0)`
        }
        const stopMotion = () => {
            motion?.fill.cancel()
            motion?.thumb.cancel()
            motion = null
        }
        const startMotion = (at, rate) => {
            stopMotion()
            const share = Math.min(1, Math.max(0, at / max))
            const durationMs = Math.max(1, ((max - at) / rate) * 1000)
            const frames = (from, to) => [{ transform: from }, { transform: to }]
            motion = {
                fill: fill.current.animate(frames(`scaleX(${share})`, 'scaleX(1)'), { duration: durationMs, fill: 'both', easing: 'linear' }),
                thumb: thumb.current.animate(frames(`translate3d(${share * 100}%, 0, 0)`, 'translate3d(100%, 0, 0)'), { duration: durationMs, fill: 'both', easing: 'linear' }),
                from: at,
                stamp: performance.now(),
                rate,
            }
        }
        const paint = (time) => {
            const at = Math.min(Math.max(0, time), max)
            const text = formatClock(at)
            if (text !== painted.text) {
                painted.text = text
                label.current.textContent = text
                input.current.setAttribute('aria-valuetext', `${text} de ${formatClock(duration)}`)
                // Once a second is enough to keep the invisible thumb under the drawn one, and moving it
                // costs a layout. A held slider already has the finger's value.
                if (!held.current) input.current.value = String(Math.round(at * 10) / 10)
            }
            const rate = clock.getRate?.() || 1
            const carrying = animated && !held.current && Boolean(clock.isRunning?.()) && at < max && rate > 0
            if (carrying) {
                const implied = motion ? motion.from + ((performance.now() - motion.stamp) / 1000) * motion.rate : null
                if (!motion || motion.rate !== rate || Math.abs(implied - at) > 0.2) startMotion(at, rate)
                return
            }
            stopMotion()
            const part = Math.round((at / max) * BAR_PARTS)
            if (part !== painted.part) {
                painted.part = part
                place(part / BAR_PARTS)
            }
        }
        show.current = paint
        const follow = () => { if (!held.current) paint(clock.peek()) }
        const stop = clock.subscribe(follow)
        paint(held.current?.value ?? clock.peek())
        return () => { stop(); stopMotion() }
    }, [clock, max, duration])

    const hold = () => {
        release.current?.()
        const pointer = { value: null }
        held.current = pointer
        // The bar stops where the song is; from here only the finger moves it.
        show.current(clock.peek())
        const events = ['pointerup', 'pointercancel']
        const stop = () => {
            events.forEach((name) => window.removeEventListener(name, drop))
            held.current = null
            release.current = null
        }
        const drop = () => {
            stop()
            if (pointer.value !== null) onSeek(pointer.value)
            show.current(clock.get())
        }
        events.forEach((name) => window.addEventListener(name, drop))
        release.current = stop
    }
    const change = (e) => {
        const value = Number(e.target.value)
        if (!held.current) { onSeek(value); return }
        held.current.value = value
        show.current(value)
    }
    // The fine step is for the finger; the arrow keys still move a whole second.
    const arrows = (e) => {
        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
        if (!step) return
        e.preventDefault()
        onSeek(Math.min(max, Math.max(0, clock.get() + step)))
    }

    const off = disabled || !duration
    return (
        <div className={`flex w-full min-w-0 items-center gap-2 text-xs tabular-nums text-muted-foreground ${className}`}>
            <span ref={label} className="w-9 text-right" />
            <div className={`relative h-11 min-w-0 flex-1 ${off ? 'opacity-50' : ''}`}>
                <input ref={input} type="range" min="0" max={max} step={SEEK_STEP} defaultValue="0"
                    onChange={change} onPointerDown={hold} onKeyDown={arrows} disabled={off}
                    aria-label="Posição na música" className="seek-input peer" />
                <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 -mt-0.5 h-1 overflow-hidden rounded-full bg-accent">
                    <span ref={fill} data-testid="seek-fill" className="seek-fill block h-full origin-left bg-primary will-change-transform" />
                </span>
                {/* As wide as the way the thumb travels, so moving it by a percentage needs no measuring. */}
                <span aria-hidden="true" ref={thumb} data-testid="seek-thumb" className="seek-thumb will-change-transform" />
            </div>
            <span className="w-9">{formatClock(duration)}</span>
        </div>
    )
}

export function ClockTime({ clock, className }) {
    const ref = useRef(null)
    useLayoutEffect(() => {
        const paint = () => {
            const text = formatClock(clock.peek())
            if (ref.current && ref.current.textContent !== text) ref.current.textContent = text
        }
        const stop = clock.subscribe(paint)
        paint()
        return stop
    }, [clock])
    return <span ref={ref} className={className} />
}

export const NUDGE_STEP = 0.25
export const nudgeClass = 'pressable min-h-[44px] whitespace-nowrap rounded-full bg-card px-1.5 text-sm tabular-nums hover:bg-accent'

export function NudgeButtons({ onEarlier, onLater, earlierLabel, laterLabel }) {
    return (
        <div className="flex gap-2">
            <button type="button" onClick={onEarlier} aria-label={earlierLabel} className={`flex-1 ${nudgeClass}`}>−0,25 s</button>
            <button type="button" onClick={onLater} aria-label={laterLabel} className={`flex-1 ${nudgeClass}`}>+0,25 s</button>
        </div>
    )
}

// How far the lyrics were moved, and the way back to where they started.
export function ShiftChip({ seconds, onReset }) {
    const shift = formatShift(seconds)
    return (
        <AnimatePresence>
            {shift && (
                <motion.div key="shift" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
                    className="flex justify-center">
                    <button type="button" onClick={onReset} aria-label={`Letra ajustada ${shift}. Repor`}
                        className="pressable min-h-[44px] whitespace-nowrap rounded-full px-3 text-sm tabular-nums text-tongue hover:bg-card">
                        {shift} · Repor
                    </button>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
