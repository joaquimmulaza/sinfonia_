// The share card: one verse, its translation and, when there is one, the expression explained.
// Drawn on a canvas so the same picture comes out on every phone, at the sizes the networks use:
// 1080 × 1920 for stories (Instagram, TikTok, WhatsApp status) and 1080 × 1350 for the feed.
// The layout follows the brand book: Noite background, the Encontro symbol escaping the corner,
// the original in white with the explained words marked in yellow, the translation in blue italic.

export const FORMATS = {
    story: { width: 1080, height: 1920, label: 'Stories' },
    feed: { width: 1080, height: 1350, label: 'Feed' },
}

export const COLORS = {
    night: '#101233',
    stage: '#1A1D4A',
    voice: '#FF6A4D',
    tongue: '#29C5F6',
    under: '#FFE45C',
    mist: '#B8BEDD',
    white: '#FFFFFF',
}

export const APP_URL = 'sinfonia-six.vercel.app'

export const SANS = '"Outfit Variable", Outfit, "Noto Sans", system-ui, sans-serif'
export const SERIF = '"Instrument Serif", "Noto Serif", Georgia, serif'
export const SHAPE_A = 'M110 360V210A100 100 0 0 1 210 110H226A100 100 0 0 1 326 210V260A100 100 0 0 1 226 360Z'
const SHAPE_B = 'M402 152V302A100 100 0 0 1 302 402H286A100 100 0 0 1 186 302V252A100 100 0 0 1 286 152Z'
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/
// Scripts written without spaces between words; these wrap between characters.
const NO_SPACES = /[぀-ヿ㐀-鿿豈-﫿฀-๿]/

// Where the text may go. Stories keep clear of the profile bar at the top and the reply bar at the bottom.
const LAYOUT = {
    story: { x: 96, top: 640, bottom: 1500, footer: 1600, mark: { size: 720, right: -170, top: -120 }, verse: [84, 52], tr: [66, 44], note: 40, small: 34 },
    feed: { x: 96, top: 430, bottom: 1130, footer: 1250, mark: { size: 540, right: -150, top: -120 }, verse: [76, 46], tr: [60, 40], note: 36, small: 30 },
}

export const isRtl = (text = '') => RTL.test(text)

// The original split into runs, with the explained phrases marked. Matches the first free
// occurrence of each phrase, case-insensitively, like the lyrics screen.
export function markRuns(text = '', phrases = []) {
    const lower = text.toLowerCase()
    const ranges = []
    for (const p of phrases) {
        const phrase = (p || '').toLowerCase().trim()
        if (!phrase) continue
        let start = lower.indexOf(phrase)
        while (start !== -1 && ranges.some((r) => start < r.end && start + phrase.length > r.start)) start = lower.indexOf(phrase, start + 1)
        if (start !== -1) ranges.push({ start, end: start + phrase.length })
    }
    ranges.sort((a, b) => a.start - b.start)
    const runs = []
    let at = 0
    for (const r of ranges) {
        if (r.start > at) runs.push({ text: text.slice(at, r.start), marked: false })
        runs.push({ text: text.slice(r.start, r.end), marked: true })
        at = r.end
    }
    if (at < text.length) runs.push({ text: text.slice(at), marked: false })
    return runs
}

// Words (or characters, for scripts without spaces), each made of pieces that keep their mark,
// so "mwangolé," stays one word with only "mwangolé" marked.
function words(runs) {
    const out = []
    let glue = false // the next piece joins the last word (no space between them)
    for (const run of runs) {
        const cjk = NO_SPACES.test(run.text)
        const parts = cjk ? run.text.split(/(\n)/).flatMap((p) => (p === '\n' ? [p] : Array.from(p))) : run.text.split(/(\n|[^\S\n]+)/)
        for (const part of parts) {
            if (!part) continue
            if (part === '\n') { out.push({ pieces: [], newline: true }); glue = false; continue }
            if (/^\s+$/.test(part)) { glue = false; continue }
            if (glue && out.length) out[out.length - 1].pieces.push({ text: part, marked: run.marked })
            else out.push({ pieces: [{ text: part, marked: run.marked }], tight: cjk })
            glue = !cjk
        }
        if (cjk) glue = false
    }
    return out
}

// Greedy wrap by measured width. Returns lines of pieces with their x and width.
// A word wider than the line is broken between characters.
export function wrap(measure, runs, maxWidth) {
    const lines = []
    let line = []
    let width = 0
    const spaceW = measure(' ')
    const push = () => { if (line.length) lines.push(line); line = []; width = 0 }
    const place = (pieces, w, tight) => {
        const gap = line.length && !tight ? spaceW : 0
        if (line.length && width + gap + w > maxWidth) push()
        let x = width + (line.length && !tight ? spaceW : 0)
        for (const p of pieces) { const pw = measure(p.text); line.push({ ...p, x, w: pw }); x += pw }
        width = x
    }
    for (const word of words(runs)) {
        if (word.newline) { push(); continue }
        const w = word.pieces.reduce((sum, p) => sum + measure(p.text), 0)
        if (w <= maxWidth) { place(word.pieces, w, word.tight); continue }
        push()
        for (const p of word.pieces) {
            let chunk = ''
            for (const ch of Array.from(p.text)) {
                if (chunk && width + measure(chunk + ch) > maxWidth) {
                    line.push({ ...p, text: chunk, x: width, w: measure(chunk) }); push(); chunk = ''
                }
                chunk += ch
            }
            if (chunk) { const cw = measure(chunk); line.push({ ...p, text: chunk, x: width, w: cw }); width += cw }
        }
    }
    push()
    return lines
}

// Filled rounded rectangle; older Safari has no roundRect, so it gets square corners.
export function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r)
    else ctx.rect(x, y, w, h)
    ctx.fill()
}

const easeOut = (t) => 1 - Math.pow(1 - t, 4)

export function drawMark(ctx, x, y, size, progress, alpha = 1) {
    const k = size / 312
    // On the way in, the orange comes from the left and the blue from the right; they meet in place.
    const e = easeOut(progress)
    const travel = size * 0.55 * (1 - e)
    const a = new Path2D(SHAPE_A)
    const b = new Path2D(SHAPE_B)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(x - 100 * k, y - 100 * k)
    ctx.scale(k, k)
    ctx.save(); ctx.translate(-travel / k, 0); ctx.fillStyle = COLORS.voice; ctx.fill(a); ctx.restore()
    ctx.save(); ctx.translate(travel / k, 0); ctx.fillStyle = COLORS.tongue; ctx.fill(b); ctx.restore()
    // The yellow overlap only shows once the two shapes really meet.
    ctx.save()
    ctx.translate(-travel / k, 0); ctx.clip(a); ctx.translate((2 * travel) / k, 0)
    ctx.fillStyle = COLORS.under; ctx.fill(b)
    ctx.restore()
    ctx.restore()
}

function drawLines(ctx, lines, { x, y, width, lineHeight, size, rtl, color, markColor, markInk, markText }) {
    lines.forEach((line, i) => {
        const baseline = y + i * lineHeight
        const at = (t) => (rtl ? x + width - t.x - t.w : x + t.x)
        // Join neighbouring marked words into one highlight, like a marker pen.
        for (let j = 0; j < line.length && markColor; j++) {
            if (!line[j].marked) continue
            let k = j
            while (k + 1 < line.length && line[k + 1].marked) k++
            const left = Math.min(at(line[j]), at(line[k]))
            const right = Math.max(at(line[j]) + line[j].w, at(line[k]) + line[k].w)
            const pad = size * 0.12
            ctx.fillStyle = markColor
            roundRect(ctx, left - pad, baseline - size * 0.86, right - left + pad * 2, size * 1.12, size * 0.16)
            j = k
        }
        for (const t of line) {
            ctx.fillStyle = t.marked ? (markColor ? markInk : markText || color) : color
            ctx.fillText(t.text, at(t), baseline)
        }
    })
}

// Draw the card. `progress` (0 to 1) runs the opening: the two shapes meet behind the verse (800 ms
// in the app), then the words appear. At 1 it is the finished card that gets shared.
export function drawShareCard(ctx, card, format = 'story', progress = 1) {
    const { width, height } = FORMATS[format]
    const L = LAYOUT[format]
    const textW = width - L.x * 2
    ctx.save()
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = COLORS.night
    ctx.fillRect(0, 0, width, height)

    const m = L.mark
    drawMark(ctx, width - m.size - m.right, m.top, m.size, Math.min(1, progress / 0.85))

    const textAlpha = Math.max(0, Math.min(1, (progress - 0.45) / 0.55))
    const rise = (1 - easeOut(textAlpha)) * 24
    ctx.globalAlpha = textAlpha

    // Each lyric line with its translation under it, like the lyrics screen. Several lines are
    // separated by a little air. Everything shrinks together until the block fits its zone.
    const verses = (card.verse || '').split('\n')
    const translations = (card.translation || '').split('\n')
    const pairs = verses.map((v, i) => ({ verse: v, translation: verses.length === translations.length ? translations[i] : '' }))
    if (verses.length !== translations.length && card.translation) pairs[pairs.length - 1].translation = card.translation
    const layoutAt = (scale) => {
        const vSize = Math.round(L.verse[0] * scale)
        const tSize = Math.round(L.tr[0] * scale)
        const out = pairs.map((p) => {
            ctx.font = `600 ${vSize}px ${SANS}`
            const v = wrap((x) => ctx.measureText(x).width, markRuns(p.verse, card.marks || []), textW)
            ctx.font = `italic 400 ${tSize}px ${SERIF}`
            const t = p.translation ? wrap((x) => ctx.measureText(x).width, [{ text: p.translation, marked: false }], textW) : []
            const h = v.length * vSize * 1.14 + (t.length ? vSize * 0.3 + t.length * tSize * 1.2 : 0)
            return { ...p, v, t, h }
        })
        const pairGap = vSize * 0.7
        const h = out.reduce((sum, p) => sum + p.h, 0) + pairGap * (out.length - 1)
        return { vSize, tSize, pairs: out, pairGap, h }
    }
    // The explained expression, in a speech-bubble tile (three round corners, one square), set like
    // the app's verse sheet: the phrase in yellow, the explanation in the serif under it.
    let note = null
    const notePad = 36
    if (card.note?.phrase && card.note?.explanation) {
        const inner = textW - notePad * 2
        ctx.font = `600 ${L.note}px ${SANS}`
        const head = wrap((s) => ctx.measureText(s).width, [{ text: card.note.phrase, marked: true }], inner).slice(0, 2)
        const bodySize = Math.round(L.note * 1.2)
        ctx.font = `400 ${bodySize}px ${SERIF}`
        const body = wrap((s) => ctx.measureText(s).width, [{ text: card.note.explanation, marked: false }], inner).slice(0, 4)
        const headLH = L.note * 1.25
        const bodyLH = bodySize * 1.25
        note = { head, body, bodySize, headLH, bodyLH, h: notePad * 2 + head.length * headLH + 8 + body.length * bodyLH - bodyLH * 0.25 }
    }
    const noteH = note ? note.h : 0

    const gap2 = note ? 56 : 0
    const room = L.bottom - L.top - gap2 - noteH
    let lay = layoutAt(1)
    for (let scale = 0.96; lay.h > room && scale >= 0.4; scale -= 0.04) lay = layoutAt(scale)
    const blockH = lay.h + gap2 + noteH
    let y = Math.max(L.top, L.top + (L.bottom - L.top - blockH) / 2) + rise

    // Words are placed one by one (right to left for Arabic and Hebrew), each drawn left-aligned.
    ctx.textAlign = 'left'
    lay.pairs.forEach((p, i) => {
        if (i) y += lay.pairGap
        ctx.font = `600 ${lay.vSize}px ${SANS}`
        drawLines(ctx, p.v, { x: L.x, y: y + lay.vSize * 0.9, width: textW, lineHeight: lay.vSize * 1.14, size: lay.vSize, rtl: isRtl(p.verse), color: COLORS.white, markColor: COLORS.under, markInk: COLORS.night })
        y += p.v.length * lay.vSize * 1.14
        if (p.t.length) {
            y += lay.vSize * 0.3
            ctx.font = `italic 400 ${lay.tSize}px ${SERIF}`
            drawLines(ctx, p.t, { x: L.x, y: y + lay.tSize * 0.9, width: textW, lineHeight: lay.tSize * 1.2, size: lay.tSize, rtl: isRtl(p.translation), color: COLORS.tongue })
            y += p.t.length * lay.tSize * 1.2
        }
    })
    y += gap2

    if (note) {
        ctx.fillStyle = COLORS.stage
        roundRect(ctx, L.x, y, textW, noteH, [40, 40, 40, 10])
        const inner = textW - notePad * 2
        let ny = y + notePad + L.note * 0.85
        ctx.font = `600 ${L.note}px ${SANS}`
        drawLines(ctx, note.head, { x: L.x + notePad, y: ny, width: inner, lineHeight: note.headLH, size: L.note, rtl: isRtl(card.note.phrase), color: COLORS.under })
        ny += note.head.length * note.headLH + 8 + (note.bodySize - L.note) * 0.85
        ctx.font = `400 ${note.bodySize}px ${SERIF}`
        drawLines(ctx, note.body, { x: L.x + notePad, y: ny, width: inner, lineHeight: note.bodyLH, size: note.bodySize, rtl: isRtl(card.note.explanation), color: COLORS.white })
    }

    // Footer: the song on the left, the brand and where to find it on the right.
    ctx.globalAlpha = textAlpha
    const fy = L.footer
    ctx.textAlign = 'left'
    ctx.fillStyle = COLORS.white
    ctx.font = `600 ${L.small}px ${SANS}`
    const maxSongW = width / 2 - L.x
    ctx.fillText(clip(ctx, card.title || '', maxSongW), L.x, fy - L.small * 1.3)
    ctx.fillStyle = COLORS.mist
    ctx.font = `400 ${L.small}px ${SANS}`
    ctx.fillText(clip(ctx, card.artist || '', maxSongW), L.x, fy)

    const brandSize = L.small * 1.35
    ctx.font = `600 ${brandSize}px ${SANS}`
    const wordW = ctx.measureText('sinfonia').width
    const markS = brandSize * 1.1
    const right = width - L.x
    ctx.fillStyle = COLORS.white
    ctx.fillText('sinfonia', right - wordW, fy - L.small * 1.3)
    drawMark(ctx, right - wordW - markS - 12, fy - L.small * 1.3 - markS * 0.82, markS, 1)
    ctx.font = `400 ${L.small * 0.85}px ${SANS}`
    ctx.fillStyle = COLORS.mist
    ctx.textAlign = 'right'
    ctx.fillText(APP_URL, right, fy)
    ctx.restore()
}

export function clip(ctx, text, max) {
    if (ctx.measureText(text).width <= max) return text
    let s = text
    while (s && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1)
    return `${s.trimEnd()}…`
}

// Wait for the brand fonts, so the first card is not drawn in a fallback face.
export async function loadCardFonts(doc = typeof document !== 'undefined' ? document : null) {
    if (!doc?.fonts?.load) return
    try {
        await Promise.all([
            doc.fonts.load(`600 80px ${SANS}`, 'sinfonia'),
            doc.fonts.load(`400 40px ${SANS}`, 'sinfonia'),
            doc.fonts.load(`italic 400 60px ${SERIF}`, 'translation'),
        ])
    } catch { /* draw with what is there */ }
}

// The finished card as a PNG.
export async function renderShareCard(card, format = 'story') {
    await loadCardFonts()
    const { width, height } = FORMATS[format]
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    drawShareCard(canvas.getContext('2d'), card, format, 1)
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'))
}

// The card's content from the song and its chosen lines (one, or a few in a row).
// Marked words start as the expressions the app explained; the person can mark others.
export const MAX_CARD_CHARS = 150

export function cardFromSong(data, indexes, expressions = []) {
    const list = (Array.isArray(indexes) ? indexes : [indexes]).filter((i) => data?.lyrics?.[i])
    const first = expressions[0]
    return {
        verse: list.map((i) => data.lyrics[i].text).join('\n'),
        translation: list.map((i) => data?.translation?.[i]?.text).filter(Boolean).join('\n'),
        marks: expressions.map((e) => e.phrase),
        note: first ? { phrase: first.phrase, explanation: first.explanation } : null,
        title: data?.title || '',
        artist: data?.artist || '',
    }
}

const slug = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
export const cardFileName = (card, format) => `sinfonia-${slug(card.title) || 'verso'}-${format}.png`
