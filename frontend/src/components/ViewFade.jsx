import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion, useIsPresent, useReducedMotion } from 'framer-motion'

// One screen or tab giving way to another: a 150 ms crossfade with a 4 px rise. For use inside
// AnimatePresence. The one leaving is out of reach at once, for taps, focus and screen readers.
const EXIT_LIMIT_MS = 300

export default function ViewFade({ ref, children, style, ...props }) {
    const present = useIsPresent()
    const reduce = useReducedMotion()
    const node = useRef(null)
    const setNode = useCallback((el) => {
        node.current = el
        if (typeof ref === 'function') ref(el)
        else if (ref) ref.current = el
    }, [ref])

    // The page goes back to the top for the new screen; the old one fades where it was.
    useLayoutEffect(() => {
        if (node.current) node.current.style.marginTop = present || !window.scrollY ? '' : `${-window.scrollY}px`
    }, [present])

    // AnimatePresence can keep a child whose exit ended in the same moment as another render, and it
    // waits for animation frames a background tab doesn't get. The content goes on time either way,
    // so a song that was closed never keeps playing.
    const [gone, setGone] = useState(false)
    useEffect(() => {
        if (present) { setGone(false); return undefined }
        const timer = setTimeout(() => setGone(true), EXIT_LIMIT_MS)
        return () => clearTimeout(timer)
    }, [present])

    return (
        <motion.div ref={setNode} inert={!present} aria-hidden={present ? undefined : true}
            initial={{ opacity: 0, y: reduce ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduce ? 0 : -4 }}
            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }} style={gone ? { ...style, display: 'none' } : style} {...props}>
            {gone ? null : children}
        </motion.div>
    )
}
