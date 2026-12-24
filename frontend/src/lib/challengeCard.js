// The picture to share after a challenge (and the month's summary), drawn like the verse cards:
// Noite background, the Encontro symbol out of the corner, the result in large type and one
// Encontro shape per question, which shows how it went without giving away any answer (like Wordle).
import { APP_URL, COLORS, FORMATS, SANS, SERIF, SHAPE_A, clip, drawMark, loadCardFonts } from './shareCard'

const SHAPE_FOR = {
    now: { fill: COLORS.under },
    first: { fill: COLORS.under },
    second: { fill: COLORS.tongue },
    missed: { stroke: COLORS.mist },
}

function drawShape(ctx, x, y, size, look) {
    const k = size / 216
    ctx.save()
    ctx.translate(x - 110 * k, y - 110 * k)
    ctx.scale(k, k)
    const path = typeof Path2D === 'function' ? new Path2D(SHAPE_A) : null
    if (path) {
        if (look.fill) { ctx.fillStyle = look.fill; ctx.fill(path) }
        if (look.stroke) { ctx.strokeStyle = look.stroke; ctx.lineWidth = 14; ctx.stroke(path) }
    }
    ctx.restore()
}

// card: { kicker, big, small, grid (results), lines: [text], title, artist }
// Story (9:16) and Feed (4:5) share the drawing; the Feed is shorter, so it starts higher and the mark is smaller.
const LAYOUT = {
    story: { top: 700, footer: 1600, mark: 720 },
    feed: { top: 470, footer: 1250, mark: 400 },
}

export function drawResultCard(ctx, card, progress = 1, format = 'story') {
    const { width, height } = FORMATS[format] || FORMATS.story
    const layout = LAYOUT[format] || LAYOUT.story
    const x = 96
    ctx.save()
    ctx.fillStyle = COLORS.night
    ctx.fillRect(0, 0, width, height)
    const m = layout.mark / 720
    drawMark(ctx, width - layout.mark + 170 * m, -120 * m, layout.mark, Math.min(1, progress / 0.85))
    ctx.globalAlpha = Math.max(0, Math.min(1, (progress - 0.45) / 0.55))
    ctx.textAlign = 'left'

    let y = layout.top
    ctx.fillStyle = COLORS.mist
    ctx.font = `400 44px ${SANS}`
    ctx.fillText(clip(ctx, card.kicker || '', width - x * 2), x, y)
    y += 190
    ctx.fillStyle = COLORS.white
    ctx.font = `600 200px ${SANS}`
    ctx.fillText(card.big || '', x - 8, y)
    if (card.small) {
        const w = ctx.measureText(card.big || '').width
        ctx.fillStyle = COLORS.mist
        ctx.font = `600 80px ${SANS}`
        const beside = x + w + 20
        const room = width - x - beside
        // «expressões percebidas» does not fit beside a two-digit score: keep the whole phrase on the next line.
        if (ctx.measureText(card.small).width <= room) {
            ctx.fillText(card.small, beside, y)
            y += 80
        } else {
            y += 100
            ctx.fillText(clip(ctx, card.small, width - x * 2), x, y)
            y += 36
        }
    } else {
        y += 80
    }

    if (card.rows?.length) {
        // The Encontro: each person's grid in their colour, then what both understood in yellow.
        // Feed is shorter, so the three rows sit a little tighter and leave the caption clear of the footer.
        const feed = format === 'feed'
        const size = feed ? 64 : 72
        const gap = feed ? 14 : 18
        const rowExtra = feed ? 10 : 14
        const labelW = 230
        for (const row of card.rows) {
            ctx.fillStyle = COLORS.mist
            ctx.font = `500 40px ${SANS}`
            ctx.fillText(clip(ctx, row.label, labelW - 20), x, y + size * 0.62)
            row.grid.forEach((r, i) => {
                const look = r === 'missed' || r === false ? { stroke: row.stroke } : { fill: row.fill }
                drawShape(ctx, x + labelW + i * (size + gap), y, size, look)
            })
            y += size + gap + rowExtra
        }
        y += feed ? 18 : 30
    }

    if (card.grid?.length) {
        const size = 104
        const gap = 28
        const perRow = Math.min(4, card.grid.length)
        card.grid.forEach((r, i) => {
            const col = i % perRow
            const row = Math.floor(i / perRow)
            drawShape(ctx, x + col * (size + gap), y + row * (size + gap), size, SHAPE_FOR[r] || SHAPE_FOR.missed)
        })
        y += Math.ceil(card.grid.length / perRow) * (size + gap) + 40
    }

    ctx.font = `italic 400 60px ${SERIF}`
    ctx.fillStyle = COLORS.tongue
    for (const line of card.lines || []) {
        ctx.fillText(clip(ctx, line, width - x * 2), x, y + 50)
        y += 76
    }

    // Footer: the song, the brand and where to find it.
    const fy = layout.footer
    ctx.fillStyle = COLORS.white
    ctx.font = `600 34px ${SANS}`
    ctx.fillText(clip(ctx, card.title || '', width / 2 - x), x, fy - 44)
    ctx.fillStyle = COLORS.mist
    ctx.font = `400 34px ${SANS}`
    ctx.fillText(clip(ctx, card.artist || '', width / 2 - x), x, fy)
    const right = width - x
    ctx.font = `600 46px ${SANS}`
    const wordW = ctx.measureText('sinfonia').width
    ctx.fillStyle = COLORS.white
    ctx.fillText('sinfonia', right - wordW, fy - 44)
    drawMark(ctx, right - wordW - 62, fy - 44 - 42, 50, 1)
    ctx.textAlign = 'right'
    ctx.font = `400 29px ${SANS}`
    ctx.fillStyle = COLORS.mist
    ctx.fillText(APP_URL, right, fy)
    ctx.restore()
}

export async function renderResultCard(card, format = 'story') {
    await loadCardFonts()
    const { width, height } = FORMATS[format] || FORMATS.story
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext?.('2d')
    if (!ctx) throw new Error('no canvas')
    drawResultCard(ctx, card, 1, format)
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'))
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const monthName = (month) => MONTHS[Number(month.slice(5, 7)) - 1] || ''

// The card content for one challenge.
export const resultCard = ({ data, summary, results }) => ({
    kicker: summary.onTime ? `Percebi esta música · ${summary.onTime} na hora` : 'Percebi esta música',
    big: String(summary.correct),
    small: `de ${summary.total}`,
    grid: results,
    lines: [],
    title: data?.title || '',
    artist: data?.artist || '',
})

// The Encontro card: two grids over the same questions, and in yellow what both understood.
export const encontroCard = ({ data, mine, theirs, together }) => ({
    kicker: 'Um Encontro no Sinfonia',
    big: String(together.count),
    small: `de ${together.total} juntos`,
    grid: [],
    rows: [
        { label: 'Tu', grid: mine, fill: COLORS.voice, stroke: COLORS.voice },
        { label: 'Amigo', grid: theirs, fill: COLORS.tongue, stroke: COLORS.tongue },
        { label: 'Juntos', grid: together.both, fill: COLORS.under, stroke: COLORS.mist },
    ],
    lines: ['Perceberam juntos esta música.'],
    title: data?.title || '',
    artist: data?.artist || '',
})

// The «Percebeste» card for the month (or the year, in December): what was understood, not points.
export const monthCard = (m) => {
    const isYear = m.period === 'year'
    const byExpressions = m.expressions > 0
    const big = byExpressions ? m.expressions : m.mastered
    const what = byExpressions ? (big === 1 ? 'expressão percebida' : 'expressões percebidas') : (big === 1 ? 'palavra dominada' : 'palavras dominadas')
    return {
        kicker: isYear ? `O meu ${m.year} em versos · Sinfonia` : `Percebi em ${monthName(m.month)} · Sinfonia`,
        big: String(big),
        small: what,
        grid: [],
        lines: [
            `${m.songs} ${m.songs === 1 ? 'música' : 'músicas'}${m.languages > 1 ? ` · ${m.languages} línguas` : ''}`,
            ...(m.expression ? [`«${m.expression.phrase}»: ${m.expression.meaning}`] : m.words?.length ? [m.words.join(' · ')] : []),
        ],
        title: m.top?.title || '',
        artist: m.top?.artist || '',
    }
}
