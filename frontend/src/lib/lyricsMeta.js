// Lyrics API fields: `has_timestamps` (preferred) and legacy `synced`, plus `source` for attribution.

/** Whether lyrics lines can be followed in time (karaoke, click-to-seek, sync clock). */
export function hasSyncedTimestamps(song) {
    if (song?.has_timestamps === true) return true
    if (song?.has_timestamps === false) return false
    return song?.synced !== false
}

/** Short label for a subtle source badge (null = hide badge). */
export function sourceBadgeLabel(source) {
    if (source === null || source === undefined || source === '') return null
    const key = String(source).trim().toLowerCase()
    const labels = {
        lrclib: 'LRCLIB',
        lyrica: 'Lyrica',
        syncedlyrics: 'Outras fontes',
        musixmatch: 'Musixmatch',
        ytmusic: 'YouTube Music',
        netease: 'NetEase',
        megalobiz: 'Megalobiz',
        lrcmux: 'Lrcmux',
        genius: 'Genius',
        gemini_audio: 'IA',
        gemini_video: 'IA',
        gemini: 'IA',
    }
    if (key in labels) return labels[key]
    return null
}

const ATTRIBUTION = {
    lrclib: { withTranslation: 'Letra do LRCLIB, tradução e sentido por IA', sameLanguage: 'Letra do LRCLIB, sentido por IA' },
    lyrica: { withTranslation: 'Letra da Lyrica, tradução e sentido por IA', sameLanguage: 'Letra da Lyrica, sentido por IA' },
    syncedlyrics: { withTranslation: 'Letra de outras fontes, tradução e sentido por IA', sameLanguage: 'Letra de outras fontes, sentido por IA' },
    musixmatch: { withTranslation: 'Letra do Musixmatch, tradução e sentido por IA', sameLanguage: 'Letra do Musixmatch, sentido por IA' },
    ytmusic: { withTranslation: 'Letra do YouTube Music, tradução e sentido por IA', sameLanguage: 'Letra do YouTube Music, sentido por IA' },
    netease: { withTranslation: 'Letra do NetEase, tradução e sentido por IA', sameLanguage: 'Letra do NetEase, sentido por IA' },
    megalobiz: { withTranslation: 'Letra do Megalobiz, tradução e sentido por IA', sameLanguage: 'Letra do Megalobiz, sentido por IA' },
    lrcmux: { withTranslation: 'Letra do Lrcmux, tradução e sentido por IA', sameLanguage: 'Letra do Lrcmux, sentido por IA' },
    genius: { withTranslation: 'Letra do Genius, tradução e sentido por IA', sameLanguage: 'Letra do Genius, sentido por IA' },
    gemini_audio: { withTranslation: 'Letra transcrita, tradução e sentido por IA', sameLanguage: 'Letra transcrita, sentido por IA' },
    gemini_video: { withTranslation: 'Letra ouvida no vídeo, tradução e sentido por IA', sameLanguage: 'Letra ouvida no vídeo, sentido por IA' },
    gemini: { withTranslation: 'Letra por IA, tradução e sentido por IA', sameLanguage: 'Letra por IA, sentido por IA' },
}

/** Subtitle under the song title: where lyrics / analysis come from. */
export function sourceAttributionLine(source, sameLanguage) {
    const key = String(source || 'gemini_audio').trim().toLowerCase()
    const entry = ATTRIBUTION[key] || ATTRIBUTION.gemini_audio
    return sameLanguage ? entry.sameLanguage : entry.withTranslation
}

/** Sources that resolve from the lyrics database (not from uploaded audio / a single pasted video). */
export function isDatabaseLyricsSource(source) {
    if (!source) return true
    const key = String(source).toLowerCase()
    return key === 'lrclib' || key === 'lyrica' || key === 'syncedlyrics' || key === 'musixmatch' || key === 'ytmusic' || key === 'netease' || key === 'megalobiz' || key === 'lrcmux' || key === 'genius' || key === 'cache'
}

/** Map GET /api/lyrics JSON into fields stored on song `data`. */
export function songDataFromLyricsResponse(lyrics) {
    const synced = hasSyncedTimestamps(lyrics)
    return {
        synced,
        has_timestamps: lyrics.has_timestamps ?? synced,
        source: lyrics.source || 'lrclib',
    }
}