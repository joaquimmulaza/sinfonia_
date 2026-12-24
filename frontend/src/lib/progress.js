// What the language challenge remembers on this phone (no account, no server): the words, the best
// score per song, the weeks played and the small achievements. Kept honest on purpose:
// a word only counts as mastered after it was right on two different days (spaced retrieval),
// the streak counts weeks and forgives one empty week, and it can be switched off.

import { gridCode, normalize, seededRandom } from './challenge'

export const PROGRESS_KEY = 'sinfonia:desafio:v1'
const MAX_PLAYS = 200

export const emptyProgress = () => ({ words: {}, best: {}, plays: [], weeks: [], streakOn: true, badges: [], expressions: {} })

export function loadProgress(storage = globalThis.localStorage) {
    try {
        const p = JSON.parse(storage?.getItem(PROGRESS_KEY) || 'null')
        if (!p || typeof p !== 'object') return emptyProgress()
        return { ...emptyProgress(), ...p }
    } catch {
        return emptyProgress()
    }
}

export function saveProgress(progress, storage = globalThis.localStorage) {
    try { storage?.setItem(PROGRESS_KEY, JSON.stringify(progress)) } catch { /* full or blocked: keep playing */ }
}

// Local calendar day and Monday-based week number, so a week starts on the person's Monday.
export const dayId = (date) => {
    const d = new Date(date)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const weekIndex = (date) => {
    const d = new Date(date)
    const days = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000)
    return Math.floor((days + 3) / 7) // 1 January 1970 was a Thursday
}

// Weeks in a row with a challenge. One empty week in between is a free week and does not break it;
// two empty weeks in a row start it again. Still alive if this week or last week was played.
export function streakOf(weeks = [], now = Date.now()) {
    const played = new Set(weeks)
    let w = weekIndex(now)
    if (!played.has(w)) w -= 1
    if (!played.has(w)) {
        // A free week: last week empty, but the week before played.
        if (played.has(w - 1)) w -= 1
        else return { weeks: 0, playedThisWeek: false, freeWeekUsed: false }
    }
    let count = 0
    let freeUsed = false
    while (true) {
        if (played.has(w)) { count++; w--; continue }
        if (played.has(w - 1)) { freeUsed = true; w--; continue }
        break
    }
    return { weeks: count, playedThisWeek: played.has(weekIndex(now)), freeWeekUsed: freeUsed }
}

export const isMastered = (entry) => (entry?.days?.length || 0) >= 2

// Levels by words mastered. Words right once count half: real progress on the way, not a gift.
export const LEVELS = [0, 5, 15, 30, 50, 80, 120, 170, 230, 300, 400]

export function levelOf(words = {}) {
    const list = Object.values(words)
    const mastered = list.filter(isMastered).length
    const onTheWay = list.filter((e) => !isMastered(e) && (e.days?.length || 0) === 1).length
    const points = mastered + onTheWay / 2
    let level = 1
    while (level < LEVELS.length && points >= LEVELS[level]) level++
    const from = LEVELS[level - 1]
    const to = LEVELS[level] ?? from + 100
    return { level, mastered, onTheWay, points, from, to, toGo: Math.max(0, Math.ceil(to - points)), share: Math.min(1, (points - from) / (to - from)) }
}

// Words missed and not yet mastered, most missed first: they come back in the next challenge.
export const missedWords = (progress, limit = 20) => Object.values(progress.words || {})
    .filter((e) => e.misses > 0 && !isMastered(e))
    .sort((a, b) => b.misses - a.misses)
    .slice(0, limit)
    .map((e) => e.word)

// The level of one song, from its plays: Ouvi (played), Percebi (6 of 8 or more), Domino
// (all right again, at least 24 real hours after an earlier Percebi). Mastery of a song, not points.
export const SONG_LEVELS = { ouvi: 'Ouvi', percebi: 'Percebi', domino: 'Domino' }
export const DOMINO_WAIT_MS = 24 * 60 * 60 * 1000
export const DOMINO_HINT = 'Volta depois de 24 horas e acerta em todas para confirmar que ficou na memória.'
const goodEnough = (x) => x.total > 0 && x.correct / x.total >= 0.75
const perfectScore = (x) => x.total > 0 && x.correct === x.total
const dayOnly = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '')
const instantOf = (play) => {
    if (!play?.playedAt) return null
    const t = Date.parse(play.playedAt)
    return Number.isFinite(t) ? t : null
}
// New plays carry playedAt (ISO UTC). Older plays only have `at` as YYYY-MM-DD: compare calendar days
// so legacy progress is never broken or downgraded.
const confirmsMemory = (later, earlier) => {
    const a = instantOf(later)
    const b = instantOf(earlier)
    if (a != null && b != null) return a - b >= DOMINO_WAIT_MS
    const laterDay = dayOnly(later.at) || (later.playedAt || '').slice(0, 10)
    const earlierDay = dayOnly(earlier.at) || (earlier.playedAt || '').slice(0, 10)
    return Boolean(laterDay && earlierDay && earlierDay < laterDay)
}
export function songLevelOf(plays = [], key) {
    const mine = plays.filter((x) => x.song === key)
    if (!mine.length) return null
    const good = mine.filter(goodEnough)
    const perfect = mine.filter(perfectScore)
    if (perfect.some((p) => good.some((g) => g !== p && confirmsMemory(p, g)))) return 'domino'
    if (good.length) return 'percebi'
    return 'ouvi'
}

// Drop this song's challenge history and best score, for a delete that can still be undone.
export function withoutSongProgress(progress, key) {
    const best = { ...(progress?.best || {}) }
    delete best[key]
    return { ...emptyProgress(), ...progress, best, plays: (progress?.plays || []).filter((p) => p.song !== key) }
}

// The Caderno: every expression understood in "Perceber", with the line it came from. The ones
// missed stay marked "a rever" until they are right on another day.
export function notebookOf(progress, { language = null, review = false } = {}) {
    return Object.values(progress?.expressions || {})
        .filter((e) => (!language || e.lang === language) && (!review || e.toReview))
        .sort((a, b) => (b.toReview - a.toReview) || (b.last || '').localeCompare(a.last || ''))
}

// A quick review inside the Caderno: up to three expressions, the ones to review first, each with
// its meaning and two others from the Caderno to choose from. Needs three expressions or more.
export function buildReview(progress, { seed = 1, count = 3 } = {}) {
    const all = Object.entries(progress?.expressions || {}).map(([key, e]) => ({ key, ...e }))
    if (all.length < 3) return []
    const rand = seededRandom(seed)
    const mix = (list) => list.map((v) => [rand(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v)
    const order = [...mix(all.filter((e) => e.toReview)), ...mix(all.filter((e) => !e.toReview))].slice(0, count)
    return order.map((e) => ({
        key: e.key,
        phrase: e.phrase,
        line: e.line,
        answer: e.meaning,
        options: mix([e.meaning, ...mix(all.filter((o) => o.key !== e.key && o.meaning !== e.meaning)).slice(0, 2).map((o) => o.meaning)]),
    }))
}

export const newSeedFor = () => Math.floor(Math.random() * 2 ** 31) + 1

// One answer in the review: right on a new day counts, a miss marks it to review again.
export function reviewExpression(progress, key, right, now = Date.now()) {
    const prev = progress?.expressions?.[key]
    if (!prev) return progress
    const today = dayId(now)
    const entry = { ...prev }
    if (right && !entry.days.includes(today)) entry.days = [...entry.days, today].slice(-5)
    if (!right) entry.misses = (entry.misses || 0) + 1
    entry.toReview = !right || (entry.misses > 0 && entry.days.length < 2)
    entry.last = today
    return { ...progress, expressions: { ...progress.expressions, [key]: entry } }
}

export const songKey = (data) => [data?.title, data?.artist].map((v) => (v || '').toLowerCase().trim()).join('|')

export const BADGES = {
    first: 'Primeiro desafio',
    perfect: '8 de 8',
    onTime5: '5 na hora numa música',
    songs10: '10 músicas',
    words50: '50 palavras dominadas',
    friend: 'Aceitaste um desafio de um amigo',
    weekly: 'Desafio da semana',
}

// One finished challenge into the progress. Returns the new progress and what changed, for the result screen.
export function recordPlay(progress, { data, items, results, language, source = null, theirs = null, now = Date.now() }) {
    const p = { ...emptyProgress(), ...progress, words: { ...progress.words }, best: { ...progress.best } }
    const today = dayId(now)
    const before = levelOf(p.words)
    const newlyMastered = []
    items.forEach((item, i) => {
        if (item.type !== 'listen') return
        const key = normalize(item.answer)
        if (!key) return
        const entry = { word: item.answer, lang: language || '', days: [], misses: 0, ...(p.words[key] || {}) }
        const wasMastered = isMastered(entry)
        if (results[i] === 'missed') entry.misses = (entry.misses || 0) + 1
        else if (!entry.days.includes(today)) entry.days = [...entry.days, today].slice(-5)
        entry.last = today
        p.words[key] = entry
        if (!wasMastered && isMastered(entry)) newlyMastered.push(entry.word)
    })
    p.expressions = { ...(p.expressions || {}) }
    items.forEach((item, i) => {
        if (item.type !== 'meaning') return
        const k = normalize(item.phrase)
        if (!k) return
        const right = results[i] !== 'missed'
        const prev = p.expressions[k]
        if (!prev && !right) return // only what was met: a miss before any hit just comes back in a replay
        const line = data?.lyrics?.[item.lineIndex]?.text || ''
        const entry = { phrase: item.phrase, meaning: item.answer, line, title: data?.title || '', artist: data?.artist || '', lang: language || '', days: [], misses: 0, ...(prev || {}) }
        if (right && !entry.days.includes(today)) entry.days = [...entry.days, today].slice(-5)
        if (!right) entry.misses = (entry.misses || 0) + 1
        entry.toReview = !right || (entry.misses > 0 && entry.days.length < 2)
        entry.last = today
        p.expressions[k] = entry
    })
    const correct = results.filter((r) => r !== 'missed').length
    const onTime = results.filter((r) => r === 'now').length
    const key = songKey(data)
    const songBefore = songLevelOf(p.plays, key)
    const prevBest = p.best[key]
    const isBest = !prevBest || correct > prevBest.correct || (correct === prevBest.correct && onTime > prevBest.onTime)
    if (isBest) p.best[key] = { correct, total: results.length, onTime, at: today }
    // The grid (and the friend's, in an Encontro) is kept so the card can be made again later, in the Histórico.
    const play = { at: today, playedAt: new Date(now).toISOString(), song: key, title: data?.title || '', artist: data?.artist || '', correct, total: results.length, onTime, language: language || '', grid: gridCode(results) }
    if (data?.trackId) play.trackId = data.trackId
    if (theirs?.length) play.theirs = gridCode(theirs)
    p.plays = [play, ...(p.plays || [])].slice(0, MAX_PLAYS)
    const week = weekIndex(now)
    if (!p.weeks.includes(week)) p.weeks = [...p.weeks, week].slice(-60)

    const after = levelOf(p.words)
    const songAfter = songLevelOf(p.plays, key)
    const songs = new Set(p.plays.map((x) => x.song)).size
    const earned = []
    const earn = (id, cond) => { if (cond && !p.badges.includes(id)) earned.push(id) }
    earn('first', true)
    earn('perfect', results.length >= 8 && correct === results.length)
    earn('onTime5', onTime >= 5)
    earn('songs10', songs >= 10)
    earn('words50', after.mastered >= 50)
    earn('friend', source === 'friend')
    earn('weekly', source === 'weekly')
    p.badges = [...p.badges, ...earned]
    return { progress: p, isBest, prevBest: prevBest || null, newlyMastered, earned, levelUp: after.level > before.level, level: after, song: { before: songBefore, after: songAfter } }
}

// «Percebeste»: a month or a year, for a summary to share, like a small Wrapped. What was understood
// (expressions, words), in how many songs and languages, the expression of the period and the song
// played most. Only what this phone saw.
export function summaryOf(progress, { period = 'month', now = Date.now() } = {}) {
    const prefix = period === 'year' ? dayId(now).slice(0, 4) : dayId(now).slice(0, 7)
    const plays = (progress.plays || []).filter((x) => x.at.startsWith(prefix))
    const counts = new Map()
    for (const x of plays) counts.set(x.song, { ...x, n: (counts.get(x.song)?.n || 0) + 1 })
    const top = [...counts.values()].sort((a, b) => b.n - a.n)[0] || null
    const mastered = Object.values(progress.words || {}).filter((e) => isMastered(e) && e.days[1]?.startsWith(prefix))
    const expressions = Object.values(progress.expressions || {}).filter((e) => e.days?.some((d) => d.startsWith(prefix)))
    const expression = [...expressions].sort((a, b) => (b.days.length - a.days.length) || (b.last || '').localeCompare(a.last || ''))[0] || null
    const languages = [...new Set(plays.map((x) => x.language).filter(Boolean))]
    const right = plays.reduce((n, x) => n + x.correct, 0)
    const asked = plays.reduce((n, x) => n + x.total, 0)
    return {
        period, [period]: prefix, plays: plays.length, songs: counts.size, mastered: mastered.length,
        words: mastered.slice(-6).map((e) => e.word), expressions: expressions.length,
        expression: expression ? { phrase: expression.phrase, meaning: expression.meaning } : null,
        languages: languages.length, rate: asked ? Math.round((right / asked) * 100) : 0, top,
    }
}

export const monthSummary = (progress, now = Date.now()) => summaryOf(progress, { period: 'month', now })
export const yearSummary = (progress, now = Date.now()) => summaryOf(progress, { period: 'year', now })
