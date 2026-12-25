import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { Close, DownloadIcon, ShareIcon } from '../icons'
import { FORMATS, APP_URL, MAX_CARD_CHARS, cardFileName, cardFromSong, drawShareCard, loadCardFonts, renderShareCard } from '@/lib/shareCard'
import { track } from '@/lib/metrics'

const FORMAT_KEY = 'sinfonia:share-format'
const OPENING_MS = 800
const SLIDE_MS = 400
// The preview is about 1200 px high on the sharpest phones; the picture that is shared has its own canvas.
const PREVIEW_SCALE = 0.625

const readFormat = () => {
    try { return localStorage.getItem(FORMAT_KEY) === 'feed' ? 'feed' : 'story' } catch { return 'story' }
}

// The text that goes with the picture, for the apps that keep it (WhatsApp, X, messages).
export const shareText = (card) => {
    const song = [card.title, card.artist].filter(Boolean).join(' · ')
    return `«${card.verse.replace(/\n/g, ' / ')}»${song ? ` (${song})` : ''}. Percebe o que a música diz no Sinfonia:`
}

// Words that can be marked in yellow: the explained phrases first, then the other words of the lines.
export function markableWords(lines, phrases) {
    const seen = new Set(phrases.map((p) => p.toLowerCase()))
    const words = []
    for (const line of lines) {
        for (const raw of line.split(/\s+/)) {
            const w = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
            const key = w.toLowerCase()
            if (w.length < 3 || seen.has(key) || phrases.some((p) => p.toLowerCase().includes(key))) continue
            seen.add(key)
            words.push(w)
        }
    }
    return [...phrases, ...words]
}

// Lines stay together: tap a neighbour to add it, an end line to drop it, any other line to start again.
export function nextSelection(sel, i) {
    if (sel.includes(i)) {
        return sel.length > 1 && (i === sel[0] || i === sel[sel.length - 1]) ? sel.filter((x) => x !== i) : sel
    }
    if (i === sel[0] - 1 || i === sel[sel.length - 1] + 1) return [...sel, i].sort((a, b) => a - b)
    return [i]
}

const canShareFile = (file) => {
    try { return Boolean(file && navigator.canShare?.({ files: [file] })) } catch { return false }
}

// "Partilhar este verso": the card for the stories or the feed, with the phone's own share menu,
// or a download where there is none. The person chooses the lines (in a row, up to 150 characters)
// and the words in yellow; the frame is always Sinfonia's. The picture is made before the button is
// pressed, because phones only open the share menu straight after a tap.
export default function ShareSheet({ data, index, expressionsByLine, desktop, onClose }) {
    const reduce = useReducedMotion()
    const present = useIsPresent()
    const [format, setFormatState] = useState(readFormat)
    const [status, setStatus] = useState('')
    const [sel, setSel] = useState([index])
    const expressionsOf = useCallback((ids) => ids.flatMap((i) => expressionsByLine?.get(i) || []), [expressionsByLine])
    const [marks, setMarks] = useState(() => expressionsOf([index]).map((e) => e.phrase))
    const lines = data?.lyrics || []
    const chars = (ids) => ids.reduce((n, i) => n + (lines[i]?.text?.length || 0), 0)

    const card = useMemo(() => {
        const exprs = expressionsOf(sel)
        const base = cardFromSong(data, sel, exprs)
        const explained = exprs.find((e) => marks.some((m) => m.toLowerCase() === e.phrase.toLowerCase()))
        return { ...base, marks, note: explained ? { phrase: explained.phrase, explanation: explained.explanation } : null }
    }, [data, sel, marks, expressionsOf])

    const pickLine = (i) => {
        const next = nextSelection(sel, i)
        if (next === sel) return
        if (chars(next) > MAX_CARD_CHARS) { setStatus(`Passa dos ${MAX_CARD_CHARS} caracteres. Escolhe menos versos.`); return }
        setStatus('')
        const text = next.map((k) => lines[k].text.toLowerCase())
        const kept = marks.filter((m) => text.some((t) => t.includes(m.toLowerCase())))
        const added = expressionsOf(next.filter((k) => !sel.includes(k))).map((e) => e.phrase)
        setMarks([...new Set([...kept, ...added])])
        setSel(next)
    }
    const toggleMark = (w) => setMarks((m) => (m.includes(w) ? m.filter((x) => x !== w) : [...m, w]))
    const words = markableWords(sel.map((i) => lines[i].text), [...new Set(expressionsOf(sel).map((e) => e.phrase))])
    const near = lines.map((l, i) => ({ ...l, i })).filter(({ i }) => i >= sel[0] - 2 && i <= sel[sel.length - 1] + 2)
    const [file, setFile] = useState(null)
    const canvasRef = useRef(null)
    const closeRef = useRef(null)
    // The opening plays when the sheet opens and when the format changes; picks redraw at once.
    const openingRef = useRef(true)
    // Drawing waits for the sheet to finish sliding in, so the two don't fight for the same frames.
    const [settled, setSettled] = useState(Boolean(reduce || desktop))
    useEffect(() => {
        if (settled) return undefined
        const timer = setTimeout(() => setSettled(true), SLIDE_MS)
        return () => clearTimeout(timer)
    }, [settled])

    const setFormat = (f) => {
        openingRef.current = true
        setFormatState(f)
        try { localStorage.setItem(FORMAT_KEY, f) } catch { /* ignore */ }
    }

    useEffect(() => { closeRef.current?.focus({ preventScroll: true }) }, [])
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    // The preview: the two shapes meet in the corner (800 ms), then the verse appears.
    useEffect(() => {
        const canvas = canvasRef.current
        const ctx = canvas?.getContext?.('2d')
        if (!ctx || !present) return undefined
        const draw = (p) => {
            const { width: w, height: h } = FORMATS[format]
            const pw = Math.round(w * PREVIEW_SCALE)
            const ph = Math.round(h * PREVIEW_SCALE)
            if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph }
            ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0)
            drawShareCard(ctx, card, format, p)
        }
        let frame = 0
        let cancelled = false
        loadCardFonts().then(() => {
            if (cancelled) return
            const opening = openingRef.current
            if (opening && !settled) { draw(0); return }
            openingRef.current = false
            if (reduce || !opening) { draw(1); return }
            const start = performance.now()
            const step = (now) => {
                const p = Math.min(1, (now - start) / OPENING_MS)
                draw(p)
                if (p < 1) frame = requestAnimationFrame(step)
            }
            frame = requestAnimationFrame(step)
        })
        return () => { cancelled = true; cancelAnimationFrame(frame) }
    }, [card, format, reduce, present, settled])

    // The file to share, ready before the tap.
    useEffect(() => {
        let cancelled = false
        setFile(null)
        if (!settled || !canvasRef.current?.getContext?.('2d')) return undefined
        renderShareCard(card, format)
            .then((blob) => { if (!cancelled) setFile(new File([blob], cardFileName(card, format), { type: 'image/png' })) })
            .catch(() => { if (!cancelled) setStatus('Não consegui fazer a imagem. Tenta outra vez.') })
        return () => { cancelled = true }
    }, [card, format, settled])

    const shareable = canShareFile(file)

    const share = async () => {
        if (!file) return
        setStatus('')
        try {
            await navigator.share({ files: [file], text: shareText(card), url: `https://${APP_URL}` })
            track('cartao_partilhado', { tipo: 'verso', formato: format, acao: 'partilhar' })
        } catch (e) {
            if (e?.name !== 'AbortError') setStatus('A partilha não abriu. Guarda a imagem e partilha-a a partir da galeria.')
        }
    }

    const save = () => {
        if (!file) return
        const url = URL.createObjectURL(file)
        const a = document.createElement('a')
        a.href = url
        a.download = file.name
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        setStatus('Imagem guardada.')
        track('cartao_partilhado', { tipo: 'verso', formato: format, acao: 'descarregar' })
    }

    const { width, height } = FORMATS[format]
    const body = (
        <>
            <div className="flex items-center gap-2">
                <h2 className="flex-1 text-lg font-semibold">Partilhar este verso</h2>
                <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar"
                    className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-background/40">
                    <Close size={20} />
                </button>
            </div>
            <div role="group" aria-label="Formato" className="mt-2 grid grid-cols-2 rounded-full bg-background/60 p-1">
                {Object.entries(FORMATS).map(([id, f]) => (
                    <button key={id} type="button" aria-pressed={format === id} onClick={() => setFormat(id)}
                        className={`min-h-[44px] rounded-full text-sm font-medium transition-colors duration-200 ${format === id ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                        {f.label}
                    </button>
                ))}
            </div>
            <div className="relative mt-3 min-h-[200px] flex-1">
                <canvas ref={canvasRef} width={width} height={height} role="img"
                    aria-label={`Cartão: ${card.verse.replace(/\n/g, ' / ')}${card.translation ? `. ${card.translation.replace(/\n/g, ' / ')}` : ''}`}
                    className="absolute left-1/2 top-0 h-full max-w-full -translate-x-1/2 rounded-2xl object-contain shadow-[0_0_0_1px_hsl(var(--border))]"
                    style={{ aspectRatio: `${width} / ${height}`, width: 'auto' }} />
            </div>
            <div className="mt-3 flex flex-col gap-2">
                <p id="share-lines" className="text-sm text-muted-foreground">
                    Versos <span className="tabular-nums">· {chars(sel)} de {MAX_CARD_CHARS} caracteres</span>
                </p>
                <div role="group" aria-labelledby="share-lines" className="flex max-h-28 flex-col gap-1 overflow-y-auto overscroll-contain lg:max-h-40">
                    {near.map(({ text, i }) => (
                        <button key={i} type="button" aria-pressed={sel.includes(i)} onClick={() => pickLine(i)}
                            className={`rounded-voice px-3 py-2 text-left text-sm transition-colors duration-150 ${sel.includes(i) ? 'bg-background/70 shadow-[inset_0_0_0_1.5px_hsl(var(--tongue))]' : 'text-muted-foreground hover:bg-background/40'}`}>
                            <span dir="auto">{text}</span>
                        </button>
                    ))}
                </div>
                {words.length > 0 && (
                    <>
                        <p id="share-words" className="text-sm text-muted-foreground">Palavras a amarelo</p>
                        <div role="group" aria-labelledby="share-words" className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1">
                            {words.map((w) => {
                                const on = marks.includes(w)
                                return (
                                    <button key={w} type="button" aria-pressed={on} onClick={() => toggleMark(w)}
                                        className={`min-h-[44px] shrink-0 rounded-full px-3.5 text-sm transition-colors duration-150 ${on ? 'bg-under font-semibold text-background' : 'bg-background/60 hover:bg-background/80'}`}>
                                        <span dir="auto">{w}</span>
                                    </button>
                                )
                            })}
                        </div>
                    </>
                )}
            </div>
            <div className="mt-3 flex gap-2">
                {shareable && (
                    <button type="button" onClick={share}
                        className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground pressable">
                        <ShareIcon size={20} /> Partilhar
                    </button>
                )}
                <button type="button" onClick={save} disabled={!file}
                    className={`flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full font-semibold pressable disabled:opacity-50 ${shareable ? 'shadow-[inset_0_0_0_1.5px_hsl(var(--border))]' : 'bg-primary text-primary-foreground'}`}>
                    <DownloadIcon size={20} /> Guardar imagem
                </button>
            </div>
            <p role="status" className="mt-2 min-h-[1.25rem] text-center text-sm text-muted-foreground">{status}</p>
        </>
    )

    return (
        <div inert={!present} aria-hidden={present ? undefined : true} className="fixed inset-0 z-50 flex items-end justify-center lg:items-center">
            <motion.div aria-hidden="true" onClick={onClose}
                initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
                className="absolute inset-0 bg-[#05061a]" />
            <motion.section role="dialog" aria-modal="true" aria-label="Partilhar este verso"
                initial={reduce ? { opacity: 0 } : desktop ? { opacity: 0, y: 8 } : { y: '100%' }}
                animate={reduce ? { opacity: 1 } : desktop ? { opacity: 1, y: 0 } : { y: 0 }}
                exit={reduce ? { opacity: 0, transition: { duration: 0.15 } } : desktop
                    ? { opacity: 0, y: 8, transition: { duration: 0.15 } }
                    : { y: '100%', transition: { duration: 0.3, ease: [0.32, 0.72, 0, 1] } }}
                transition={desktop ? { duration: 0.25, ease: [0.23, 1, 0.32, 1] } : { duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                className={`relative flex flex-col bg-card px-5 pt-4 ${desktop
                    ? 'h-[min(88dvh,820px)] w-[min(92vw,460px)] rounded-[28px] pb-4'
                    : 'h-[92dvh] w-full rounded-t-[28px] pb-[max(1rem,env(safe-area-inset-bottom))]'}`}>
                {body}
            </motion.section>
        </div>
    )
}
