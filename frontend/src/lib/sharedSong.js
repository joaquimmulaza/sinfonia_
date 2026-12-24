// What arrives from outside the app in the address: Android's share menu (?title=&text=&url=), the
// iPhone shortcut and the browser extension (?q=). It can be a link, a sentence with a link, or a name.
import { LINK_PATTERN } from './songInput'

const URL_IN_TEXT = /https?:\/\/[^\s<>"]+/gi

// The sentences music apps write when they share a song.
const SENTENCES = [
    /\bshazam to discover (?<title>.+?) by (?<artist>.+?)\.?$/i,
    /\bshazam para (?:descobrir|identificar|descubrir) (?<title>.+?) (?:de|por) (?<artist>.+?)\.?$/i,
    /^(?:listen to|ouve|ouça|escuta|escucha) (?<title>.+?) (?:by|de|por) (?<artist>.+?)(?: (?:on|no|en) #?\w+)?\.?$/i,
]

/** @returns {{ mode: 'link', url: string } | { mode: 'search', query: string } | null} */
export function songFromText(...parts) {
    const texts = parts.map((part) => (part || '').trim()).filter(Boolean)
    const links = texts.flatMap((text) => text.match(URL_IN_TEXT) || [])
    const link = links.find((url) => LINK_PATTERN.test(url))
    if (link) return { mode: 'link', url: link.replace(/[).,;!?]+$/, '') }

    for (const text of texts) {
        const words = text.replace(URL_IN_TEXT, ' ').replace(/\s+/g, ' ').trim()
        if (words.length < 2) continue
        const named = SENTENCES.map((pattern) => words.match(pattern)?.groups).find(Boolean)
        return { mode: 'search', query: (named ? `${named.artist} ${named.title}` : words).slice(0, 200) }
    }
    return null
}

// ?song= is a LRCLIB number (Web Push) or a YouTube video id (the extension). A video id can start with
// digits ("9bZkp7q19f0"), so the whole value has to match.
export function songParam(value) {
    if (/^[1-9]\d{0,9}$/.test(value || '')) return { trackId: Number(value) }
    if (/^[A-Za-z0-9_-]{11}$/.test(value || '')) return { videoUrl: `https://www.youtube.com/watch?v=${value}` }
    return null
}
