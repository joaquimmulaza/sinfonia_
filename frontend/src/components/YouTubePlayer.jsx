import React, { useEffect, useRef } from 'react'
import { loadYouTubeApi } from '@/lib/youtube'

// The song's YouTube video, small, inside the app. Reports its time like an <audio> element
// and gives the parent seek/play/playing through controllerRef.
export default function YouTubePlayer({ videoId, onTimeUpdate, onError, controllerRef }) {
    const hostRef = useRef(null)
    const callbacks = useRef({ onTimeUpdate, onError })
    callbacks.current = { onTimeUpdate, onError }

    useEffect(() => {
        let player = null
        let timer = null
        let cancelled = false
        loadYouTubeApi().then((YT) => {
            if (cancelled || !hostRef.current) return
            player = new YT.Player(hostRef.current, {
                videoId,
                width: '100%',
                height: '100%',
                host: 'https://www.youtube-nocookie.com',
                playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
                events: {
                    onError: () => callbacks.current.onError?.(),
                },
            })
            if (controllerRef) {
                controllerRef.current = {
                    seek: (seconds) => player.seekTo?.(Math.max(0, seconds), true),
                    play: () => player.playVideo?.(),
                    playing: () => player.getPlayerState?.() === YT.PlayerState.PLAYING,
                }
            }
            timer = setInterval(() => {
                const time = player.getCurrentTime?.()
                if (typeof time === 'number') callbacks.current.onTimeUpdate?.(time)
            }, 200)
        }).catch(() => {
            if (!cancelled) callbacks.current.onError?.()
        })
        return () => {
            cancelled = true
            clearInterval(timer)
            if (controllerRef) controllerRef.current = null
            player?.destroy?.()
        }
    }, [videoId, controllerRef])

    return (
        <div className="w-full max-w-[260px] aspect-video overflow-hidden rounded-md bg-black">
            <div ref={hostRef} title="Vídeo da música no YouTube" className="w-full h-full" />
        </div>
    )
}
