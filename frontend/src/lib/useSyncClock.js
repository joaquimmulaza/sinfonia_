import { useCallback, useMemo, useState } from 'react'
import { createPlaybackClock } from './playbackClock'

// A play/pause clock for following synced lyrics when the music plays somewhere else
// (Spotify, YouTube, the radio). nudge() moves it to catch up with the music, and `nudged`
// is how far it was moved in all.
export function useSyncClock(options) {
    const [clock] = useState(() => createPlaybackClock(options))
    const [playing, setPlaying] = useState(false)
    const [nudged, setNudged] = useState(0)

    const play = useCallback(() => { clock.run(true); setPlaying(true) }, [clock])
    const pause = useCallback(() => { clock.run(false); setPlaying(false) }, [clock])

    const reset = useCallback(() => {
        clock.run(false)
        clock.set(0)
        setPlaying(false)
        setNudged(0)
    }, [clock])

    const nudge = useCallback((seconds) => {
        const from = clock.get()
        const to = Math.max(0, from + seconds)
        clock.set(to)
        setNudged((n) => n + (to - from))
    }, [clock])

    // Jump to a moment and keep (or start) playing from there: used when the user taps a line.
    const seek = useCallback((seconds) => {
        clock.set(Math.max(0, seconds))
        clock.run(true)
        setPlaying(true)
        setNudged(0)
    }, [clock])

    return useMemo(() => ({ clock, playing, nudged, play, pause, reset, nudge, seek }), [clock, playing, nudged, play, pause, reset, nudge, seek])
}
