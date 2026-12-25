import React from 'react'
import { scoreLabel } from '../src/lib/invite.js'

// The 1200×630 share card: song, score and the spoiler-free grid. No answer words.
export const OG_SIZE = { width: 1200, height: 630 }

const SHAPE_A = 'M110 360V210A100 100 0 0 1 210 110H226A100 100 0 0 1 326 210V260A100 100 0 0 1 226 360Z'
const SHAPE_B = 'M402 152V302A100 100 0 0 1 302 402H286A100 100 0 0 1 186 302V252A100 100 0 0 1 286 152Z'

const cellLook = (result) => {
    if (result === 'second') return { background: '#29C5F6' }
    if (result === 'missed' || !result) return { background: 'transparent', border: '4px solid #B8BEDD' }
    return { background: '#FFE45C' }
}

export function gridCells(challenge) {
    if (challenge?.results?.length) return challenge.results.slice(0, 8)
    const total = Math.min(8, Math.max(0, challenge?.total || 8))
    const correct = Math.min(total, Math.max(0, challenge?.correct || 0))
    return Array.from({ length: total || 8 }, (_, i) => (i < correct ? 'first' : 'missed'))
}

export function ogCardElement(challenge) {
    const title = challenge?.title || 'Sinfonia'
    const artist = challenge?.artist || ''
    const correct = challenge?.correct ?? 0
    const total = challenge?.total ?? 8
    const cells = gridCells(challenge)
    // Satori lays this out as content-box: height plus padding grew past 630 px and the grid
    // sat in the clipped strip. Border-box keeps the canvas, and the grid row never shrinks.
    return React.createElement('div', {
        style: {
            width: '1200px',
            height: '630px',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            background: '#101233',
            color: '#FFFFFF',
            padding: '48px 64px 52px',
            overflow: 'hidden',
        },
    },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', flexShrink: 0 } },
        React.createElement('svg', { width: 56, height: 56, viewBox: '100 100 312 312' },
            React.createElement('path', { d: SHAPE_A, fill: '#FF6A4D' }),
            React.createElement('path', { d: SHAPE_B, fill: '#29C5F6' }),
        ),
        React.createElement('div', { style: { fontSize: 32, fontWeight: 600, marginLeft: 16 } }, 'sinfonia'),
    ),
    React.createElement('div', { style: { display: 'flex', flexDirection: 'column', flexGrow: 1, flexShrink: 1, justifyContent: 'center', minHeight: 0, overflow: 'hidden', paddingTop: 12, paddingBottom: 20 } },
        React.createElement('div', {
            style: {
                fontSize: 52, fontWeight: 600, lineHeight: 1.15,
                overflow: 'hidden', maxHeight: 120,
            },
        }, title),
        React.createElement('div', { style: { fontSize: 30, color: '#B8BEDD', marginTop: 8, overflow: 'hidden', maxHeight: 40 } }, artist),
        React.createElement('div', { style: { fontSize: 40, color: '#29C5F6', marginTop: 14 } }, scoreLabel(correct, total, challenge?.shareLocale, challenge?.language)),
    ),
    React.createElement('div', { style: { display: 'flex', flexShrink: 0, height: 64, alignItems: 'center' } },
        ...cells.map((result, i) => React.createElement('div', {
            key: String(i),
            style: {
                width: 56,
                height: 56,
                flexShrink: 0,
                borderRadius: '16px 16px 16px 4px',
                marginRight: i === cells.length - 1 ? 0 : 14,
                ...cellLook(result),
            },
        })),
    ))
}
