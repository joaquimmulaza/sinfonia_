import { splitByExpressions } from './expressions'
import { parseTime } from './time'

const clamp01 = (n) => Math.max(0, Math.min(1, n))
const lengthOf = (text) => [...text].length

export const PAUSE_SECONDS = 4
export const COUNT_SECONDS = 3
export const LINES_AHEAD = 2

// Scripts written without spaces: a "word" there can be the whole line, so it is cut where it may wrap.
const NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff]/
let segmenter
const cutWord = (word) => {
    if (!NO_SPACES.test(word)) return word.match(/[^-–—]+[-–—]*|[-–—]+/g) || [word]
    if (!globalThis.Intl?.Segmenter) return [word]
    segmenter ||= new Intl.Segmenter(undefined, { granularity: 'word' })
    return Array.from(segmenter.segment(word), (s) => s.segment)
}

// A line cut into expressions and the pieces that never break across two rows: words, or parts of one
// around a hyphen. Each word knows which characters of the line it holds
// (spaces apart), so one progress for the line fills every word, inside an expression or not.
export function karaokeParts(text = '', expressions = []) {
    let total = 0
    const parts = splitByExpressions(text, expressions).map((part) => ({
        ...part,
        tokens: part.text.split(/(\s+)/).filter(Boolean).flatMap((t) => (/^\s+$/.test(t) ? [t] : cutWord(t))).map((token) => {
            if (/^\s+$/.test(token)) return { text: token, space: true }
            const from = total
            total += lengthOf(token)
            return { text: token, from, to: total }
        }),
    }))
    return { parts, total }
}

export const tokenFill = (token, sung) => clamp01((sung - token.from) / (token.to - token.from))

// When a line is being sung. LRC only says when lines start, so a line before a long pause is given
// the time its length asks for (about 15 characters every 2 seconds, with room) instead of the pause.
export function lineTiming(line, start, nextStart) {
    const chars = lengthOf((line?.text || '').replace(/\s+/g, ''))
    const natural = Math.max(4, chars * 0.15)
    const gap = nextStart != null && nextStart > start ? nextStart - start : null
    const end = start + (gap === null ? natural : Math.min(gap * 0.92, natural * 1.5))
    const marks = wordMarks(line?.words, end)
    return { start, end: marks ? marks[marks.length - 1].until : end, marks }
}

function wordMarks(words, end) {
    if (!words?.length) return null
    const starts = words.map((w) => parseTime(w.start_time))
    if (starts.some((s, i) => s === null || (i > 0 && s < starts[i - 1]))) return null
    const lengths = words.map((w) => Math.max(1, lengthOf(String(w.word || '').trim())))
    const total = lengths.reduce((a, b) => a + b, 0)
    let sum = 0
    return words.map((w, i) => {
        const from = sum / total
        sum += lengths[i]
        const next = starts[i + 1] ?? Math.max(end, starts[i] + 0.2)
        const own = parseTime(w.end_time)
        const until = own !== null && own > starts[i] ? Math.min(own, next) : next
        return { at: starts[i], until, from, to: sum / total }
    })
}

// How much of the line has been sung, from 0 to 1.
export function lineProgress(time, { start, end, marks }) {
    if (!marks) return end > start ? clamp01((time - start) / (end - start)) : Number(time >= start)
    let mark = null
    for (const m of marks) { if (time >= m.at) mark = m; else break }
    if (!mark) return 0
    const share = mark.until > mark.at ? clamp01((time - mark.at) / (mark.until - mark.at)) : 1
    return mark.from + (mark.to - mark.from) * share
}

// The song time at which `lineProgress` reaches `progress`. Used to give each word its own
// compositor animation instead of writing a transform on every frame.
export function timeAtProgress(progress, timing) {
    const p = clamp01(progress)
    const { start, end, marks } = timing
    if (!marks) return end > start ? start + p * (end - start) : start
    if (p <= 0) return marks[0].at
    for (const m of marks) {
        if (p <= m.to || m === marks[marks.length - 1]) {
            const span = m.to - m.from
            const share = span > 0 ? clamp01((p - m.from) / span) : 1
            return m.at + share * Math.max(0, m.until - m.at)
        }
    }
    return marks[marks.length - 1].until
}

// When a word starts and finishes being sung, in song seconds.
export function tokenSpan(token, total, timing) {
    if (!total) return { start: timing.start, end: timing.end }
    return {
        start: timeAtProgress(token.from / total, timing),
        end: timeAtProgress(token.to / total, timing),
    }
}

// The three dots before a line comes in: null when there is no pause, 0 while waiting,
// then 1, 2 and 3 through the last three seconds. Leave `start` out for the intro.
export function countdownAt(time, { start = -Infinity, sungAt = -Infinity, next }) {
    if (next == null || next - start <= PAUSE_SECONDS) return null
    const left = next - time
    if (left <= 0) return null
    if (left <= COUNT_SECONDS) return COUNT_SECONDS + 1 - Math.ceil(left)
    return time >= sungAt ? 0 : null
}

// "+0,75 s": how far the lyrics were moved. Empty when they were not.
export function formatShift(seconds) {
    if (Math.abs(seconds) < 0.005) return ''
    const digits = Math.abs(seconds).toFixed(2).replace(/0$/, '').replace('.', ',')
    return `${seconds < 0 ? '−' : '+'}${digits} s`
}
