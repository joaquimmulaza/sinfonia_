// Progressive layers for a first visit (chapter 8). Nothing is removed: each piece appears
// when it already has something to say. The key only goes up. History can be deleted and
// capped at 15, so it is never the counter after the first read.
import { loadProgress } from './progress'

export const LAYERS_KEY = 'sinfonia:camadas:v1'
export const HISTORY_KEY = 'sinfonia:history:v1'

export const NOTES = {
    start: 'start',
    invite: 'invite',
    levels: 'levels',
    caderno: 'caderno',
    weekly: 'weekly',
    friend: 'friend',
}

export const emptyLayers = () => ({
    songsOpened: 0,
    challengesDone: 0,
    friendChallengeDone: false,
    reached: 0,
    dismissed: [],
})

export function layerFromCounts({ songsOpened = 0, challengesDone = 0, friendChallengeDone = false } = {}) {
    if (challengesDone >= 3 || friendChallengeDone) return 3
    if (challengesDone >= 1) return 2
    if (songsOpened >= 1) return 1
    return 0
}

const asCount = (value) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
const asReached = (value) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return 0
    return Math.min(3, Math.max(0, Math.floor(n)))
}

export function normalizeLayers(raw) {
    const base = emptyLayers()
    if (!raw || typeof raw !== 'object') return base
    const next = {
        songsOpened: asCount(raw.songsOpened),
        challengesDone: asCount(raw.challengesDone),
        friendChallengeDone: Boolean(raw.friendChallengeDone),
        reached: asReached(raw.reached),
        dismissed: Array.isArray(raw.dismissed) ? raw.dismissed.filter((id) => typeof id === 'string') : [],
    }
    next.reached = Math.max(next.reached, layerFromCounts(next))
    return next
}

function historyCount(storage) {
    try {
        const items = JSON.parse(storage?.getItem(HISTORY_KEY) || '[]')
        return Array.isArray(items) ? items.length : 0
    } catch {
        return 0
    }
}

// First read: lift the layer from what this phone already kept. Later reads never look at
// history again, so deleting songs cannot send someone back to the first visit.
export function migrateLayers(storage = globalThis.localStorage) {
    const progress = loadProgress(storage)
    const plays = progress.plays?.length || 0
    const friendChallengeDone = Boolean(progress.badges?.includes('friend'))
    const songs = historyCount(storage)
    const songsOpened = songs > 0 || plays > 0 ? Math.max(1, songs) : 0
    const reached = layerFromCounts({ songsOpened, challengesDone: plays, friendChallengeDone })
    const dismissed = []
    if (reached >= 1) dismissed.push(NOTES.start)
    if (reached >= 2) dismissed.push(NOTES.invite, NOTES.levels, NOTES.caderno)
    if (reached >= 3) dismissed.push(NOTES.weekly, NOTES.friend)
    return { songsOpened, challengesDone: plays, friendChallengeDone, reached, dismissed }
}

export function saveLayers(layers, storage = globalThis.localStorage) {
    const incoming = normalizeLayers(layers)
    try {
        const raw = storage?.getItem(LAYERS_KEY)
        if (raw) {
            const current = normalizeLayers(JSON.parse(raw))
            incoming.songsOpened = Math.max(current.songsOpened, incoming.songsOpened)
            incoming.challengesDone = Math.max(current.challengesDone, incoming.challengesDone)
            incoming.friendChallengeDone = current.friendChallengeDone || incoming.friendChallengeDone
            incoming.reached = Math.max(current.reached, incoming.reached)
            incoming.dismissed = [...new Set([...current.dismissed, ...incoming.dismissed])]
        }
        storage?.setItem(LAYERS_KEY, JSON.stringify(incoming))
    } catch { /* full or blocked: keep using the app */ }
}

export function loadLayers(storage = globalThis.localStorage) {
    try {
        const raw = storage?.getItem(LAYERS_KEY)
        if (raw) return normalizeLayers(JSON.parse(raw))
    } catch { /* broken key: migrate from what is still there */ }
    const migrated = migrateLayers(storage)
    saveLayers(migrated, storage)
    return migrated
}

function raise(patch, storage = globalThis.localStorage) {
    const current = loadLayers(storage)
    const next = normalizeLayers({ ...current, ...patch, reached: Math.max(current.reached, patch.reached || 0) })
    next.reached = Math.max(current.reached, next.reached, layerFromCounts(next))
    saveLayers(next, storage)
    return next
}

export function noteSongOpened(storage = globalThis.localStorage) {
    const current = loadLayers(storage)
    return raise({ songsOpened: current.songsOpened + 1 }, storage)
}

export function noteChallengeDone({ friend = false } = {}, storage = globalThis.localStorage) {
    const current = loadLayers(storage)
    return raise({
        challengesDone: current.challengesDone + 1,
        friendChallengeDone: current.friendChallengeDone || Boolean(friend),
    }, storage)
}

export function dismissNote(id, storage = globalThis.localStorage) {
    const current = loadLayers(storage)
    if (!id || current.dismissed.includes(id)) return current
    return raise({ dismissed: [...current.dismissed, id] }, storage)
}

export function noteDismissed(layers, id) {
    return Boolean(layers?.dismissed?.includes(id))
}
