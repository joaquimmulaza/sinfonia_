// Parse "m:ss", "m:ss.xx" or "h:mm:ss" into seconds. Empty or invalid input gives null.
export function parseTime(timeStr) {
    if (timeStr === null || timeStr === undefined) return null
    const text = String(timeStr).trim()
    if (!text) return null
    const parts = text.split(':').map(Number)
    if (parts.some((n) => Number.isNaN(n))) return null
    return parts.reduce((total, part) => total * 60 + part, 0)
}

// Index of the last line whose start time is <= currentTime, or -1.
export function activeIndexAt(lineTimes, currentTime) {
    let index = -1
    for (let i = 0; i < lineTimes.length; i++) {
        if (lineTimes[i] === null) continue
        if (currentTime >= lineTimes[i]) index = i
        else break
    }
    return index
}
