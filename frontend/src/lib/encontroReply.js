// The Encontro exchange: after playing a friend's song, the person can answer with a song in their
// own language. While they pick it, the friend's song waits here (this tab only), and the next
// challenge link they send says it is an answer to it.
const KEY = 'sinfonia:encontro:resposta'

export function startReply({ title, artist }, storage = globalThis.sessionStorage) {
    try { storage?.setItem(KEY, JSON.stringify({ title: String(title || '').slice(0, 120), artist: String(artist || '').slice(0, 120) })) } catch { /* blocked */ }
}

export function pendingReply(storage = globalThis.sessionStorage) {
    try {
        const v = JSON.parse(storage?.getItem(KEY) || 'null')
        return v && typeof v.title === 'string' && v.title ? v : null
    } catch {
        return null
    }
}

export function clearReply(storage = globalThis.sessionStorage) {
    try { storage?.removeItem(KEY) } catch { /* blocked */ }
}

export const GO_HOME_EVENT = 'sinfonia:go-home'
