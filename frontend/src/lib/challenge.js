// The language challenge: eight short questions about one song, made only from what the app
// already has (lyrics, line times, translation and the explained expressions). No new requests.
// "Ouvir": a word is missing from a line while the song plays; pick it from four (or type it).
// "Perceber": what an explained expression means, from three explanations.
// Everything here is pure, so the same seed and the same song give the same questions, which is
// what lets a friend play exactly the same challenge from a link.

import { parseTime } from './time.js'

export const TOTAL = 8
export const MEANING_COUNT = 3
export const MAX_TRIES = 2

// mulberry32: a small seeded random generator, good enough to shuffle a few words.
export function seededRandom(seed) {
    let a = (Number(seed) >>> 0) || 1
    return () => {
        a = (a + 0x6D2B79F5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 31) + 1

function shuffle(list, rand) {
    const out = [...list]
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1))
        ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
}

// For comparing answers: no case, accents, apostrophes or punctuation.
export const normalize = (text = '') => text
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// A line's words with the punctuation around each one kept apart, so the gap shows only the word.
export function lineWords(text = '') {
    return text.split(/\s+/).filter(Boolean).map((raw) => {
        const m = raw.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u)
        return { raw, before: m[1], word: m[2], after: m[3] }
    })
}

// A word worth asking for: four letters or more, no digits, not a sound like "ooh" or "yeah".
const FILLERS = new Set(['yeah', 'ooh', 'oooh', 'uh', 'huh', 'woah', 'whoa', 'hey', 'baby', 'nah', 'yeh', 'gonna', 'wanna', 'gotta', 'lemme', 'ima'])
const STOPWORDS = new Set([
    'that', 'this', 'with', 'from', 'they', 'them', 'have', 'been', 'were', 'what', 'when', 'then', 'than',
    'just', 'like', 'your', 'will', 'would', 'could', 'should', 'there', 'their', 'about', 'into', 'over',
    'after', 'before', 'because', 'while', 'where', 'which', 'whose', 'these', 'those', 'some', 'more',
    'most', 'only', 'also', 'even', 'still', 'well', 'very', 'much', 'many', 'such', 'both', 'each',
    'other', 'here', 'once', 'onto', 'upon', 'does', 'dont', 'cant', 'wont', 'aint', 'youre', 'theyre',
])
const OBSCURE_SLANG = new Set(['thot', 'thots', 'simp', 'simps', 'yeet', 'rizz', 'gyatt', 'skibidi', 'bussin', 'lmao', 'lmfao', 'omg', 'wtf'])
const PARTICLES = new Set(['up', 'out', 'off', 'on', 'in', 'away', 'down', 'over', 'back', 'through', 'along', 'around', 'about', 'into'])

export const isGoodWord = (w, minLength = 4) => {
    const key = normalize(w)
    return key.length >= minLength && !/\d/.test(w) && !FILLERS.has(key) && !/^(.)\1+$/i.test(key)
}

const nameKeys = (data) => {
    const keys = new Set()
    for (const chunk of [data?.title, data?.artist]) {
        for (const token of String(chunk || '').split(/[^\p{L}\p{N}]+/u)) {
            const key = normalize(token)
            if (key.length >= 3) keys.add(key)
        }
    }
    return keys
}

// Capitalised in the middle of a line, or a token from the title or artist: Larry, Hov, Nike.
export const isProperName = (word, indexInLine, names) => {
    const raw = String(word || '').trim()
    const key = normalize(raw)
    if (names?.has(key)) return true
    const letters = raw.replace(/[^\p{L}]/gu, '')
    return indexInLine > 0 && letters.length >= 3 && letters[0] === letters[0].toUpperCase() && letters[0] !== letters[0].toLowerCase()
}

const phrasalHeads = (words) => {
    const heads = new Set()
    for (let i = 0; i < words.length - 1; i++) {
        const head = normalize(words[i].word)
        if (PARTICLES.has(normalize(words[i + 1].word)) && !head.endsWith('ly')) heads.add(head)
    }
    return heads
}

const wordRank = (key, { expressionWords, phrasal, missedSet }) => {
    if (expressionWords.has(key) || phrasal.has(key)) return 0
    if (missedSet.has(key)) return 1
    if (STOPWORDS.has(key) || OBSCURE_SLANG.has(key)) return 3
    return 2
}

// Useful vocabulary first. If the lyric is short, relax the filter so the challenge still has questions.
export function selectChallengeWords(data, { missed = [], timed = false, spans = null } = {}) {
    const lyrics = data?.lyrics || []
    const names = nameKeys(data)
    const expressionWords = new Set((data?.expressions || []).flatMap((e) => normalize(e.phrase).split(' ').filter(Boolean)))
    const missedSet = new Set((missed || []).map(normalize))
    const remote = Array.isArray(data?.challenge_words) ? data.challenge_words : []
    const remoteKeys = new Set(remote.map((item) => normalize(item.word || item)).filter(Boolean))

    const collect = ({ minLength, allowNames, allowNoise }) => {
        const out = []
        lyrics.forEach((line, lineIndex) => {
            if (timed && spans && (!spans[lineIndex] || spans[lineIndex].start < 8)) return
            const words = lineWords(line.text)
            const phrasal = phrasalHeads(words)
            words.forEach((w, wordIndex) => {
                if (!isGoodWord(w.word, minLength)) return
                const key = normalize(w.word)
                const name = isProperName(w.word, wordIndex, names)
                const noise = STOPWORDS.has(key) || OBSCURE_SLANG.has(key)
                if (name && !allowNames) return
                if (noise && !allowNoise && !expressionWords.has(key)) return
                out.push({
                    lineIndex, wordIndex, answer: w.word, key,
                    rank: wordRank(key, { expressionWords, phrasal, missedSet }),
                    name,
                })
            })
        })
        return out
    }

    let candidates = collect({ minLength: 4, allowNames: false, allowNoise: false })
    const unique = (list) => new Set(list.map((c) => c.key)).size
    if (unique(candidates) < 8) candidates = collect({ minLength: 4, allowNames: false, allowNoise: true })
    if (unique(candidates) < 8) candidates = collect({ minLength: 3, allowNames: false, allowNoise: true })
    if (unique(candidates) < 4) candidates = collect({ minLength: 3, allowNames: true, allowNoise: true })

    if (remoteKeys.size) {
        const preferred = candidates.filter((c) => remoteKeys.has(c.key))
        if (unique(preferred) >= 4) candidates = preferred
    }
    return candidates
}

// Short Portuguese gloss and the verse already loaded with the song. Missing pieces stay empty.
export function wordContext(data, item) {
    const line = data?.lyrics?.[item?.lineIndex]?.text || item?.verse || ''
    const translation = data?.translation?.[item?.lineIndex]?.text || item?.translation || ''
    const key = normalize(item?.answer || item?.phrase || '')
    const expression = (data?.expressions || []).find((e) => {
        if (item?.lineIndex != null && e.line_index !== item.lineIndex) return false
        return normalize(e.phrase).split(' ').includes(key) || normalize(e.phrase) === key
    })
    const gloss = expression?.explanation ? shortExplanation(expression.explanation) : (item?.gloss || '')
    return { verse: line, translation, gloss }
}

// When a line starts and when the next one does, so a question knows when its moment is over.
function lineSpans(lyrics) {
    const starts = lyrics.map((l) => parseTime(l.time))
    return starts.map((start, i) => {
        if (start === null) return null
        let end = null
        for (let j = i + 1; j < starts.length; j++) if (starts[j] !== null && starts[j] > start) { end = starts[j]; break }
        return { start, end: end ?? start + 6 }
    })
}

// Pick the words to ask for in the "Ouvir" part. Words from explained expressions first, then the
// words missed last time, then the rest, shuffled by the seed. One question per line, never the
// same word twice, never in the first seconds of the song.
export function pickListenItems(data, { seed = 1, count = TOTAL - MEANING_COUNT, missed = [], timed = true } = {}) {
    const lyrics = data?.lyrics || []
    const rand = seededRandom(seed)
    const spans = lineSpans(lyrics)
    const candidates = selectChallengeWords(data, { missed, timed, spans }).map((c) => ({ ...c, r: rand() }))
    candidates.sort((a, b) => a.rank - b.rank || a.r - b.r)
    const usedLines = new Set()
    const usedWords = new Set()
    const chosen = []
    for (const c of candidates) {
        if (chosen.length >= count) break
        if (usedLines.has(c.lineIndex) || usedWords.has(c.key)) continue
        usedLines.add(c.lineIndex)
        usedWords.add(c.key)
        chosen.push(c)
    }
    // Same song, other plausible words: of a similar length, from other lines.
    const pool = [...new Map(candidates.map((c) => [c.key, c.answer])).entries()]
    return chosen.sort((a, b) => a.lineIndex - b.lineIndex).map((c) => {
        const others = shuffle(pool.filter(([k]) => k !== c.key), rand)
            .sort((a, b) => Math.abs(a[1].length - c.answer.length) - Math.abs(b[1].length - c.answer.length))
            .slice(0, 3).map(([, w]) => w)
        const span = spans[c.lineIndex]
        const words = lineWords(lyrics[c.lineIndex].text)
        // When the word is sung, roughly: its place in the line times the line's length.
        const at = span ? span.start + ((span.end - span.start) * c.wordIndex) / Math.max(1, words.length) : null
        const context = wordContext(data, { lineIndex: c.lineIndex, answer: c.answer })
        return {
            type: 'listen',
            lineIndex: c.lineIndex,
            wordIndex: c.wordIndex,
            answer: c.answer,
            options: shuffle([c.answer, ...others], rand),
            start: span?.start ?? null,
            end: span?.end ?? null,
            sungAt: at,
            verse: context.verse,
            translation: context.translation,
            gloss: context.gloss,
        }
    })
}

// The first sentence of an explanation, short enough to read as an option.
export const shortExplanation = (text = '') => {
    const first = text.split(/(?<=[.!?])\s+/)[0] || text
    return first.length > 140 ? `${first.slice(0, 137).trimEnd()}…` : first
}

// "Perceber": what an expression means. The right explanation and two from other expressions.
export function pickMeaningItems(data, { seed = 1, count = MEANING_COUNT } = {}) {
    const expressions = (data?.expressions || []).filter((e) => e.phrase && e.explanation)
    const unique = [...new Map(expressions.map((e) => [normalize(e.phrase), e])).values()]
    if (unique.length < 3) return []
    const rand = seededRandom(seed * 7 + 3)
    return shuffle(unique, rand).slice(0, count).map((e) => {
        const others = shuffle(unique.filter((o) => o !== e), rand).slice(0, 2)
        const answer = shortExplanation(e.explanation)
        return {
            type: 'meaning',
            lineIndex: e.line_index,
            phrase: e.phrase,
            answer,
            full: e.explanation,
            options: shuffle([answer, ...others.map((o) => shortExplanation(o.explanation))], rand),
        }
    })
}

// The whole challenge. Fewer than three explained expressions: all eight questions are "Ouvir".
export function buildChallenge(data, { seed = 1, missed = [], timed = true } = {}) {
    const meaning = pickMeaningItems(data, { seed })
    const listen = pickListenItems(data, { seed, missed, timed, count: TOTAL - meaning.length })
    return [...listen, ...meaning]
}

// Whether an answer is right. Typed answers forgive case, accents and punctuation.
export const isRight = (item, answer) => normalize(answer) === normalize(item.answer)

// One result per question: 'now' (right before the word was sung), 'first', 'second' or 'missed'.
export function resultFor({ right, tries, answeredAt, item }) {
    if (!right) return 'missed'
    if (tries === 1 && item.type === 'listen' && item.sungAt !== null && answeredAt !== null && answeredAt <= item.sungAt) return 'now'
    return tries === 1 ? 'first' : 'second'
}

export function summarize(results) {
    const correct = results.filter((r) => r !== 'missed').length
    const onTime = results.filter((r) => r === 'now').length
    return { correct, total: results.length, onTime }
}

// The spoiler-free grid, like Wordle: one square per question.
const GRID = { now: '🟨', first: '🟨', second: '🟦', missed: '⬜' }
export const gridText = (results) => results.map((r) => GRID[r]).join('')

// The grid in a link: one letter per question, so a friend's Encontro card can show both grids.
const GRID_CODE = { now: 'n', first: 'f', second: 's', missed: 'm' }
const GRID_FROM = Object.fromEntries(Object.entries(GRID_CODE).map(([k, v]) => [v, k]))
export const gridCode = (results = []) => results.map((r) => GRID_CODE[r] || 'm').join('')
export function gridFromCode(code) {
    if (typeof code !== 'string' || !code || code.length > 20 || !/^[nfsm]+$/.test(code)) return null
    return [...code].map((c) => GRID_FROM[c])
}

// The Encontro: question by question, what both people understood. Same questions, same order.
export function together(mine = [], theirs = []) {
    if (!theirs?.length || theirs.length !== mine.length) return null
    const both = mine.map((r, i) => r !== 'missed' && theirs[i] !== 'missed')
    return { both, count: both.filter(Boolean).length, total: mine.length }
}

// A link that opens the same challenge for a friend: song, language, seed, the result and its grid.
// The app's own address, no server: everything sits in the link.
export function encodeChallenge({ trackId, language, seed, correct, total, onTime, title, artist, results, replyTo, shareLocale }) {
    const payload = { t: String(trackId), l: language, s: seed, c: correct, n: total, h: onTime, ti: title, a: artist }
    if (results?.length) payload.g = gridCode(results)
    if (replyTo?.title) payload.rt = String(replyTo.title).slice(0, 120)
    // Interface locale of the person who shared. Older links only have `l`, the song language.
    if (shareLocale) payload.sl = String(shareLocale).slice(0, 8)
    const json = JSON.stringify(payload)
    const b64 = typeof btoa === 'function'
        ? btoa(unescape(encodeURIComponent(json)))
        : Buffer.from(json, 'utf8').toString('base64')
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeChallenge(code) {
    if (!code || typeof code !== 'string' || code.length > 2000) return null
    try {
        const b64 = code.replace(/-/g, '+').replace(/_/g, '/')
        const json = typeof atob === 'function'
            ? decodeURIComponent(escape(atob(b64)))
            : Buffer.from(b64, 'base64').toString('utf8')
        const p = JSON.parse(json)
        if (!p || typeof p.t !== 'string' || !/^\d{1,12}$/.test(p.t) || !Number.isInteger(p.s) || p.s <= 0) return null
        const num = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null)
        return {
            trackId: p.t,
            language: typeof p.l === 'string' ? p.l.slice(0, 40) : 'Portuguese',
            seed: p.s,
            correct: num(p.c, 20),
            total: num(p.n, 20),
            onTime: num(p.h, 20),
            title: typeof p.ti === 'string' ? p.ti.slice(0, 120) : '',
            artist: typeof p.a === 'string' ? p.a.slice(0, 120) : '',
            results: gridFromCode(p.g),
            replyTo: typeof p.rt === 'string' && p.rt ? { title: p.rt.slice(0, 120) } : null,
            shareLocale: typeof p.sl === 'string' && p.sl ? p.sl.slice(0, 8) : null,
        }
    } catch {
        return null
    }
}

export const CHALLENGE_PARAM = 'desafio'
export const challengePath = (code) => `/d/${code}`
export const challengeUrl = (origin, code) => `${String(origin || '').replace(/\/$/, '')}${challengePath(code)}`

// New links are /d/{code}. Older shares still use ?desafio={code}. Both open the same challenge.
export function challengeCodeFromLocation(loc = globalThis.location) {
    if (!loc) return null
    const path = String(loc.pathname || '')
    const short = path.match(/^\/d\/([^/]+)\/?$/)
    if (short) {
        try { return decodeURIComponent(short[1]) } catch { return short[1] }
    }
    try { return new URLSearchParams(loc.search || '').get(CHALLENGE_PARAM) } catch { return null }
}
