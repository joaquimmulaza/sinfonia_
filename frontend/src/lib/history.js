// Keep the last analyses in localStorage so they can be reopened offline.
const KEY = 'sinfonia:history:v1'
export const MAX_ENTRIES = 15

function read() {
    try {
        const items = JSON.parse(localStorage.getItem(KEY) || '[]')
        return Array.isArray(items) ? items : []
    } catch {
        return []
    }
}

function write(items) {
    // If storage is full, drop the oldest entries until it fits.
    let list = items
    while (list.length > 0) {
        try {
            localStorage.setItem(KEY, JSON.stringify(list))
            return list
        } catch {
            list = list.slice(0, -1)
        }
    }
    try { localStorage.removeItem(KEY) } catch { /* ignore */ }
    return []
}

export function entryKey(entry) {
    return [entry.title, entry.artist, entry.language].map((v) => (v || '').toLowerCase()).join('|')
}

export function saveAnalysis({ title, artist, language, data }) {
    const entry = { id: `${Date.now()}`, title: title || 'Sem título', artist: artist || '', language, savedAt: new Date().toISOString(), data }
    const others = read().filter((item) => entryKey(item) !== entryKey(entry))
    return write([entry, ...others].slice(0, MAX_ENTRIES))[0] || null
}

export function listAnalyses() {
    return read().map(({ data: _data, ...meta }) => meta)
}

export function getAnalysis(id) {
    return read().find((item) => item.id === id) || null
}

export function removeAnalysis(id) {
    write(read().filter((item) => item.id !== id))
}

// Puts a deleted analysis back, including its place among the saved songs.
export function restoreAnalysis(entry) {
    if (!entry?.id) return read()
    const others = read().filter((item) => item.id !== entry.id && entryKey(item) !== entryKey(entry))
    return write([entry, ...others].slice(0, MAX_ENTRIES))
}
