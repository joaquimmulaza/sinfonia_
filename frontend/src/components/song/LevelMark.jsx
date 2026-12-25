import React from 'react'

// A song's level drawn with the Encontro shapes: 'none' is both outlines (no challenge yet), Ouvi
// is the orange shape alone, Percebi adds the blue one, Domino lights the yellow crossing.
// Official geometry from the brand book.
const A = 'M110 360V210A100 100 0 0 1 210 110H226A100 100 0 0 1 326 210V260A100 100 0 0 1 226 360Z'
const B = 'M402 152V302A100 100 0 0 1 302 402H286A100 100 0 0 1 186 302V252A100 100 0 0 1 286 152Z'

export default function LevelMark({ level, size = 28, className = '' }) {
    if (!level) return null
    const id = `lm-${level}-${size}`
    return (
        <svg viewBox="90 90 332 332" width={size} height={size} className={`shrink-0 ${className}`.trim()} aria-hidden="true">
            <defs><clipPath id={id}><path d={A} /></clipPath></defs>
            {level === 'none'
                ? <path d={A} fill="none" stroke="#B8BEDD" strokeWidth="14" />
                : <path d={A} fill="#FF6A4D" />}
            {level === 'ouvi' || level === 'none'
                ? <path d={B} fill="none" stroke="#B8BEDD" strokeWidth="14" />
                : <path d={B} fill="#29C5F6" />}
            {level === 'domino' && <path d={B} fill="#FFE45C" clipPath={`url(#${id})`} />}
        </svg>
    )
}
