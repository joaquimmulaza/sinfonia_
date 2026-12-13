import React, { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'

export default function AudioPlayer({ src, onTimeUpdate, audioRef: externalRef }) {
    const internalRef = useRef(null)
    const audioRef = externalRef || internalRef

    useEffect(() => {
        const audio = audioRef.current
        if (!audio) return

        const handleTimeUpdate = () => {
            onTimeUpdate(audio.currentTime)
        }

        audio.addEventListener('timeupdate', handleTimeUpdate)
        return () => audio.removeEventListener('timeupdate', handleTimeUpdate)
    }, [onTimeUpdate])

    return (
        <motion.div
            initial={{ y: 100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 100, opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="fixed bottom-0 left-0 right-0 bg-background/90 backdrop-blur-md border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] z-50 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]"
        >
            <div className="container max-w-screen-2xl mx-auto flex items-center justify-center">
                <audio
                    ref={audioRef}
                    controls
                    className="w-full max-w-2xl h-10 accent-primary"
                    src={src}
                    autoPlay
                />
            </div>
        </motion.div>
    )
}
