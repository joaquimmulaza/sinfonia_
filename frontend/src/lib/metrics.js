// Measuring whether Sinfonia works, without accounts and without personal data.
// Design: docs/medicao/README.md and the page «Medição de sucesso do Sinfonia".
//
// The phone counts, the server only adds up. What stays on the phone: the day of the first visit and the
// marks "already counted today / this week". What travels: an event name and fixed values from the list
// below, never an id, an exact date, a song or anything the person typed. The server adds +1 to a row for
// that day. On by default (Joaquim's decision, 25 Dec 2026) with a switch in the home screen: switched off,
// nothing is sent and the marks are deleted.

import { dayId, weekIndex } from './progress'

export const METRICS_KEY = 'sinfonia:medicao:v1'
const MAX_BATCH = 20
const FLUSH_MS = 2000
const DAY_MS = 24 * 60 * 60 * 1000
// A minute on the lyrics, so a quick scroll to the end does not count as reading.
export const READ_MS = 60 * 1000

// The only events and values the server accepts (backend/app/services/metrics.py keeps the same list).
export const EVENTS = {
    primeira_visita: { origem: ['direto', 'convite', 'musica', 'partilha'], instalada: ['sim', 'nao'] },
    dia_ativo: { semana: ['0', '1', '2', '3+'] },
    semana_ativa: {},
    regresso: { semana: ['1', '2'], instalada: ['sim', 'nao'] },
    musica_pedida: { como: ['nome', 'link', 'ficheiro'] },
    letra_mostrada: { como: ['nome', 'link', 'ficheiro', 'desafio', 'partilha'], espera: ['ate5', '5a15', '15a30', 'mais30'] },
    musica_nao_encontrada: { como: ['nome', 'link', 'ficheiro'], motivo: ['nao_reconhecida', 'sem_resultados', 'erro', 'limite'] },
    musica_percebida: { como: ['leitura', 'desafio'], primeira_da_semana: ['sim', 'nao'] },
    desafio_feito: { nivel: ['ouvi', 'percebi', 'domino'], origem: ['musica', 'convite', 'semana'] },
    cartao_partilhado: { tipo: ['verso', 'resultado'], formato: ['story', 'feed'], acao: ['partilhar', 'descarregar'] },
    convite_criado: { tipo: ['desafio', 'encontro'] },
    convite_aberto: { tipo: ['desafio', 'encontro'] },
    convite_feito: { tipo: ['desafio', 'encontro'] },
    expressao_revista: { certa: ['sim', 'nao'] },
}

// Keeps only names and values from the list. Anything else is dropped here and again on the server.
export function cleanEvent(name, props = {}) {
    const allowed = EVENTS[name]
    if (!allowed) return null
    const p = {}
    for (const [key, values] of Object.entries(allowed)) {
        const value = props[key] == null ? null : String(props[key])
        if (value == null) continue
        if (!values.includes(value)) return null
        p[key] = value
    }
    if (Object.keys(props).some((key) => !(key in allowed))) return null
    return { e: name, p }
}

const storageOf = (storage) => {
    if (storage !== undefined) return storage
    try { return globalThis.localStorage } catch { return null }
}

export function readState(storage) {
    try {
        const raw = JSON.parse(storageOf(storage)?.getItem(METRICS_KEY) || 'null')
        return raw && typeof raw === 'object' ? raw : {}
    } catch {
        return {}
    }
}

function writeState(state, storage) {
    try { storageOf(storage)?.setItem(METRICS_KEY, JSON.stringify(state)) } catch { /* full or blocked: measure nothing */ }
}

export const isOn = (storage) => readState(storage).on !== false

// Off: only the choice itself is kept, so it is remembered. Every mark is deleted and nothing waits to be sent.
// On again: counting starts fresh from today, without a new first visit.
export function setOn(on, { storage, now = Date.now() } = {}) {
    queue.length = 0
    clearTimeout(timer)
    writeState(on ? { on: true, notice: true, first: dayId(now), regresso: [] } : { on: false, notice: true }, storage)
}

// The one-time note after the first song understood, with «Entendi» and «Desligar».
export const noticeDue = (storage) => {
    const s = readState(storage)
    return s.on !== false && Boolean(s.percebida) && !s.notice
}
export function markNoticeSeen(storage) {
    const s = readState(storage)
    writeState({ ...s, notice: true }, storage)
}

export const installedApp = () => {
    try {
        return Boolean(globalThis.matchMedia?.('(display-mode: standalone)').matches || globalThis.navigator?.standalone)
    } catch {
        return false
    }
}

const daysBetween = (fromDay, now) => Math.round((Date.parse(`${dayId(now)}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / DAY_MS)

// Once per app start: first visit, active day, active week and the return in week 1 and week 2.
// Returns the events it queued (handy for tests).
export function startSession({ origem = 'direto', installed = installedApp(), now = Date.now(), storage } = {}) {
    const state = readState(storage)
    if (state.on === false) return []
    const out = []
    const instalada = installed ? 'sim' : 'nao'
    const today = dayId(now)
    if (!state.first) {
        state.first = today
        state.regresso = []
        out.push(['primeira_visita', { origem, instalada }])
    }
    const days = Math.max(0, daysBetween(state.first, now))
    if (state.day !== today) {
        state.day = today
        const weeks = Math.floor(days / 7)
        out.push(['dia_ativo', { semana: weeks >= 3 ? '3+' : String(weeks) }])
    }
    const week = weekIndex(now)
    if (state.week !== week) {
        state.week = week
        out.push(['semana_ativa', {}])
    }
    const back = days >= 14 && days <= 20 ? 2 : days >= 7 && days <= 13 ? 1 : null
    const seen = Array.isArray(state.regresso) ? state.regresso : []
    if (back && !seen.includes(back)) {
        state.regresso = [...seen, back]
        out.push(['regresso', { semana: String(back), instalada }])
    }
    writeState(state, storage)
    out.forEach(([name, props]) => track(name, props, { storage }))
    return out
}

// A song understood: the challenge done, or a minute on the lyrics down to the last verse.
export function trackUnderstood(como, { now = Date.now(), storage } = {}) {
    const state = readState(storage)
    if (state.on === false) return
    const week = weekIndex(now)
    const first = state.percebidaWeek !== week
    writeState({ ...state, percebidaWeek: week, percebida: true }, storage)
    track('musica_percebida', { como, primeira_da_semana: first ? 'sim' : 'nao' }, { storage })
}

// The clock, behind a function so components can read it inside handlers and effects.
export const clockNow = () => Date.now()

export const waitBucket = (ms) => (ms < 5000 ? 'ate5' : ms < 15000 ? '5a15' : ms < 30000 ? '15a30' : 'mais30')

// How the song was asked for, in the words of the events.
const ASKED = { search: 'nome', link: 'link', file: 'ficheiro', challenge: 'desafio', deep: 'partilha' }
export const askedHow = (mode) => ASKED[mode] || null

const queue = []
let timer = 0

const apiBase = () => {
    try { return (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/+$/, '') } catch { return 'http://localhost:8000' }
}

export function flush() {
    clearTimeout(timer)
    if (!queue.length) return
    const events = queue.splice(0, MAX_BATCH)
    try {
        const body = JSON.stringify({ events })
        const url = `${apiBase()}/api/m`
        const sent = globalThis.navigator?.sendBeacon?.(url, new Blob([body], { type: 'text/plain' }))
        if (!sent) globalThis.fetch?.(url, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } })?.catch?.(() => {})
    } catch { /* measuring never gets in the way */ }
    if (queue.length) timer = setTimeout(flush, FLUSH_MS)
}

export function track(name, props = {}, { storage } = {}) {
    if (!isOn(storage)) return false
    const event = cleanEvent(name, props)
    if (!event) return false
    queue.push(event)
    clearTimeout(timer)
    timer = setTimeout(flush, FLUSH_MS)
    return true
}

export const pendingEvents = () => queue.slice()

// Send what is waiting when the page is hidden (switching apps, closing the tab).
if (typeof document !== 'undefined') {
    document.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
}
