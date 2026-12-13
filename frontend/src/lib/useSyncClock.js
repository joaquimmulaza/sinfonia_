import { useCallback, useEffect, useRef, useState } from 'react'

// A play/pause clock for following synced lyrics when the music plays somewhere else
// (Spotify, YouTube, the radio). nudge() moves it to catch up with the music.
export function useSyncClock({ tickMs = 100, now = () => performance.now() } = {}) {
    const [time, setTime] = useState(0)
    const [playing, setPlaying] = useState(false)
    const startedAt = useRef(0) // clock reading that corresponds to time 0
    const nowRef = useRef(now)
    nowRef.current = now

    useEffect(() => {
        if (!playing) return undefined
        const id = setInterval(() => setTime((nowRef.current() - startedAt.current) / 1000), tickMs)
        return () => clearInterval(id)
    }, [playing, tickMs])

    const play = useCallback(() => {
        setTime((current) => {
            startedAt.current = nowRef.current() - current * 1000
            return current
        })
        setPlaying(true)
    }, [])

    const pause = useCallback(() => setPlaying(false), [])

    const reset = useCallback(() => {
        setPlaying(false)
        setTime(0)
    }, [])

    const nudge = useCallback((seconds) => {
        setTime((current) => {
            const next = Math.max(0, current + seconds)
            startedAt.current = nowRef.current() - next * 1000
            return next
        })
    }, [])

    // Jump to a moment and keep (or start) playing from there: used when the user taps a line.
    const seek = useCallback((seconds) => {
        const next = Math.max(0, seconds)
        startedAt.current = nowRef.current() - next * 1000
        setTime(next)
        setPlaying(true)
    }, [])

    return { time, playing, play, pause, reset, nudge, seek }
}
