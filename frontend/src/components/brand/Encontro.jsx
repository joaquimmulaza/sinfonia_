import React, { useId } from 'react'
import { motion, useReducedMotion } from 'framer-motion'

// The Encontro mark: two equal shapes, one per language. Where they overlap, understanding appears.
// Paths are drawn on a 512 grid; the viewBox crops to the shapes.
const SHAPE_A = 'M110 360V210A100 100 0 0 1 210 110H226A100 100 0 0 1 326 210V260A100 100 0 0 1 226 360Z'
const SHAPE_B = 'M402 152V302A100 100 0 0 1 302 402H286A100 100 0 0 1 186 302V252A100 100 0 0 1 286 152Z'

export const BRAND = { voice: '#FF6A4D', tongue: '#29C5F6', under: '#FFE45C', night: '#101233' }

export function EncontroMark({ size = 24, title, className = '' }) {
    const clip = useId()
    return (
        <svg width={size} height={size} viewBox="100 100 312 312" className={className}
            role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
            <defs><clipPath id={clip}><path d={SHAPE_A} /></clipPath></defs>
            <path d={SHAPE_A} fill={BRAND.voice} />
            <path d={SHAPE_B} fill={BRAND.tongue} />
            <path d={SHAPE_B} fill={BRAND.under} clipPath={`url(#${clip})`} />
        </svg>
    )
}

export function Wordmark({ className = '' }) {
    return (
        <span className={`inline-flex items-center gap-2 text-xl font-semibold tracking-[-0.02em] lowercase ${className}`}>
            <EncontroMark size={26} />
            sinfonia
        </span>
    )
}

// Waiting state: the two shapes drift apart and meet again, so the yellow overlap fades and returns.
// Built from rounded boxes so the overlap can be clipped while both shapes move.
const RADII_A = (k) => `${100 * k}px ${100 * k}px ${100 * k}px 0`
const RADII_B = (k) => `${100 * k}px 0 ${100 * k}px ${100 * k}px`

export function EncontroThinking({ size = 120 }) {
    const reduce = useReducedMotion()
    const k = size / 312
    const w = 216 * k
    const h = 250 * k
    const a = { left: 10 * k, top: 10 * k }
    const b = { left: 86 * k, top: 52 * k }
    const d = 26 * k
    const loop = reduce ? undefined : { duration: 2.2, ease: [0.77, 0, 0.175, 1], repeat: Infinity, repeatType: 'mirror' }
    const box = { position: 'absolute', width: w, height: h }

    return (
        <div aria-hidden="true" style={{ position: 'relative', width: size, height: size }} data-testid="encontro-thinking">
            <motion.div style={{ ...box, ...a, borderRadius: RADII_A(k), background: BRAND.voice }}
                animate={reduce ? undefined : { x: [0, -d], y: [0, d * 0.3] }} transition={loop} />
            <motion.div style={{ ...box, ...b, borderRadius: RADII_B(k), background: BRAND.tongue }}
                animate={reduce ? undefined : { x: [0, d], y: [0, -d * 0.3] }} transition={loop} />
            <motion.div style={{ ...box, ...a, borderRadius: RADII_A(k), overflow: 'hidden' }}
                animate={reduce ? undefined : { x: [0, -d], y: [0, d * 0.3] }} transition={loop}>
                <motion.div style={{ ...box, left: b.left - a.left, top: b.top - a.top, borderRadius: RADII_B(k), background: BRAND.under }}
                    animate={reduce ? undefined : { x: [0, 2 * d], y: [0, -d * 0.6] }} transition={loop} />
            </motion.div>
        </div>
    )
}
