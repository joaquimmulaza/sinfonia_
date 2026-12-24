// From what a page says is playing to an artist and a title, or a reason to stay quiet.
// Pure functions: no DOM and no chrome.* here, so they run in the tests as they are.
import { APP_URL } from './config.js'

const MIN_SECONDS = 45
const MAX_SECONDS = 15 * 60
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

const NOISE_WORDS = String.raw`official|oficial|officiel|video|vídeo|audio|áudio|lyrics?|letra|legendado|visuali[sz]er|hd|hq|4k|uhd|m\/?v|remaster(?:ed|izado)?|clip|clipe|videoclip(?:e)?|live|ao vivo|en vivo|en directo|explicit|clean version|soundtrack|motion picture`
const BRACKET_NOISE = new RegExp(String.raw`[(\[【][^)\]】]*(?<![\p{L}\p{N}])(?:${NOISE_WORDS})(?![\p{L}\p{N}])[^)\]】]*[)\]】]`, 'giu')
const BRACKET_CREDIT = /[([]\s*(?:prod|produced|beat by|feat|ft|featuring|with|com|c\/)(?![\p{L}\p{N}])[^)\]]*[)\]]/giu
const INLINE_FEAT = /\s+(?:feat|ft|featuring)(?![\p{L}\p{N}])\.?\s+[^\-–—([|]*/giu
const TRAILING_PROD = /\s+(?:prod(?:uced)?(?:\.|\s+by)|beat by)(?![\p{L}\p{N}]).*$/iu
// "Hello Official Music Video", without brackets.
const TRAILING_NOISE = /[\s\-–—]+(?:official|oficial)?\s*(?:(?:music|lyrics?)\s+)?(?:official (?:video|audio)|video oficial|vídeo oficial|music video|lyrics? video|official m\/?v|clipe oficial|videoclipe?(?: oficial)?|visuali[sz]er|(?:áudio|audio) oficial|lyrics|letra)\s*$/iu
// "Bohemian Rhapsody - Remastered 2011", as Spotify writes versions.
const VERSION_SUFFIX = /\s+[-–—]\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|live|ao vivo|en vivo|acoustic|acústico|radio edit|single version|album version|mono|stereo)(?![\p{L}\p{N}]).*$/iu
const DASH = /\s+[-–—]\s*|\s*[-–—]\s+/u
// The space before a straight quote keeps apostrophes out: "Don't Stop 'Til You Get Enough".
const QUOTED = /^(.+?)(?:\s+(?:'([^']{3,})'|"([^"]+)"|“([^”]+)”|‘([^’]{3,})’)(?=\s|$)|\s*「([^」]+)」)/u

// Words that say a YouTube video is about music without being a song, or is not music at all.
const NOT_A_SONG = /(?<![\p{L}\p{N}])(?:trailer|teaser|reaction|reação|reacción|reacts?|reagindo|interview|entrevista|podcast|tutorial|how to|como tocar|lesson|aula|review|unboxing|gameplay|walkthrough|vlog|behind the scenes|bastidores|making of|full album|álbum completo|album completo|playlist|compilation|compilação|megamix|mixtape|dj mix|dj set|top \d+|\d+ hours?|\d+ horas?|episode|episódio|ep\.? ?\d+|explained|documentary|documentário|news|notícias)(?![\p{L}\p{N}])/iu
const SAYS_SONG = /(?<![\p{L}\p{N}])(?:official (?:music |lyrics? )?(?:video|audio)|official m\/?v|music video|lyrics?(?: video)?|visuali[sz]er|(?:video|vídeo|videoclipe?|clipe|clip|áudio|audio) (?:oficial|officiel)|letra)(?![\p{L}\p{N}])/iu
const AD_TITLE = /^(?:advertisement|publicidade|anúncio|anuncio|publicidad|werbung|publicité|spotify|ad)$/iu

const squeeze = (text) => text.replace(/\s{2,}/g, ' ').replace(/^[\s\-–—|]+|[\s\-–—|]+$/g, '')
const plain = (text = '') => String(text ?? '').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()

export function cleanTitle(raw) {
    const full = plain(raw).replace(/_/g, ' ')
    let title = full
        .replace(BRACKET_NOISE, '')
        .replace(BRACKET_CREDIT, '')
        .replace(INLINE_FEAT, ' ')
        .replace(TRAILING_PROD, '')
        .split(/\s*[|｜]\s*/)[0]
        .replace(TRAILING_NOISE, '')
        .replace(VERSION_SUFFIX, '')
    title = squeeze(title)
    // A song can be called just "Lyrics" or "(Official)": never clean a name down to nothing.
    return title || full
}

export function cleanArtist(raw) {
    const artist = plain(raw)
    return artist
        .replace(/\s*[-–—]\s*(?:Topic|Tópico|Tema)$/iu, '')
        .replace(/VEVO$/i, '')
        .replace(/\s+(?:Official|Oficial)$/iu, '')
        .trim() || artist
}

export function primaryArtist(raw) {
    const artist = plain(raw)
    const first = artist.split(/\s*[,;•]\s*|\s+(?:feat|ft|featuring|x)\.?\s+/iu)[0].trim()
    return first || artist
}

export const words = (text) =>
    plain(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
const joined = (text) => words(text).join('')

const sameName = (a, b) => {
    if (!a || !b) return false
    if (a === b) return true
    const [short, long] = a.length < b.length ? [a, b] : [b, a]
    return short.length >= 4 && long.includes(short)
}

function splitVideoTitle(raw, channel) {
    const title = cleanTitle(raw)
    const dash = title.match(DASH)
    if (dash && dash.index > 0) {
        const left = title.slice(0, dash.index).trim()
        const right = title.slice(dash.index + dash[0].length).trim()
        if (left && right) {
            const owner = joined(cleanArtist(channel))
            // "Hello - Adele" on Adele's channel.
            const reversed = owner && joined(right) === owner && joined(left) !== owner
            const [artist, song] = reversed ? [right, left] : [left, right]
            const quoted = song.match(/^["“'‘](.+)["”'’]$/u)
            return { artist, title: quoted ? quoted[1] : song }
        }
    }
    // BTS (방탄소년단) 'Dynamite' Official MV
    const quoted = plain(raw).match(QUOTED)
    const inQuotes = quoted?.slice(2).find(Boolean)
    if (inQuotes) {
        return { artist: squeeze(quoted[1].replace(/\([^)]*\)/g, '')) || quoted[1].trim(), title: inQuotes.trim() }
    }
    return { artist: cleanArtist(channel), title }
}

function splitTrack({ site, title, artist, topic }) {
    if ((site === 'youtube' && !topic) || site === 'soundcloud') return splitVideoTitle(title, artist)
    const named = splitVideoTitle(title, artist)
    // YouTube Music also plays plain videos: "Adele - Hello (Official Music Video)" by Adele.
    if (!topic && site === 'ytmusic' && sameName(joined(named.artist), joined(cleanArtist(artist)))) return named
    return { artist: cleanArtist(artist), title: cleanTitle(title) }
}

// Is this YouTube video worth looking up? The lyrics lookup has the last word, so this only has to
// keep ordinary videos from being looked up at all.
export function looksLikeSong({ title, pageTitle, artist, album, official }) {
    const topic = /\s[-–—]\s(?:Topic|Tópico|Tema)$/iu.test(plain(artist))
    if (topic || plain(album)) return true
    const text = `${plain(title)} ${plain(pageTitle)}`
    if (NOT_A_SONG.test(text)) return false
    return Boolean(official) || /VEVO$/i.test(plain(artist)) || SAYS_SONG.test(text) || DASH.test(cleanTitle(title))
}

/** @returns {{ track: object } | { skip: string }} */
export function identify(snapshot) {
    const site = snapshot?.site
    const title = plain(snapshot?.title)
    const artist = plain(snapshot?.artist)
    if (!title) return { skip: 'empty' }
    if (snapshot.ad || AD_TITLE.test(title)) return { skip: 'ad' }
    if (snapshot.short) return { skip: 'short' }
    if (snapshot.podcast) return { skip: 'podcast' }
    if (snapshot.live) return { skip: 'live' }
    const seconds = Number(snapshot.duration) || 0
    if (seconds && (seconds > MAX_SECONDS || seconds < MIN_SECONDS)) return { skip: 'length' }
    if (site === 'youtube' && !looksLikeSong(snapshot)) return { skip: 'not-music' }

    const topic = /\s[-–—]\s(?:Topic|Tópico|Tema)$/iu.test(artist)
    const found = splitTrack({ site, title, artist, topic })
    if (!found.title || !found.artist) return { skip: 'no-artist' }
    const videoId = VIDEO_ID.test(snapshot.videoId || '') ? snapshot.videoId : null
    const key = `${joined(primaryArtist(found.artist))}|${joined(found.title)}`
    return { track: { site, artist: found.artist, title: found.title, videoId, key } }
}

// The same song on YouTube, then on Spotify, gives the same key, so it is announced once.
export const searchText = ({ artist, title }) => `${primaryArtist(artist)} ${title}`.trim().slice(0, 200)

const overlap = (a, b) => {
    const left = new Set(a)
    const right = new Set(b)
    if (!left.size || !right.size) return 0
    const shared = [...left].filter((w) => right.has(w)).length
    return shared / (left.size + right.size - shared)
}

// The search is fuzzy, so a result counts only when both the artist and the title agree.
export function matchCandidate(track, candidates = []) {
    const artist = joined(primaryArtist(track.artist))
    const title = words(track.title)
    const all = new Set([...words(primaryArtist(track.artist)), ...title])
    return candidates.find((candidate) => {
        const theirArtist = words(primaryArtist(candidate.artist))
        const theirTitle = words(cleanTitle(candidate.title))
        const everything = new Set([...theirArtist, ...theirTitle])
        if (overlap(all, everything) === 1) return true
        const artistOk = sameName(artist, theirArtist.join('')) || (artist.length >= 4 && joined(candidate.title).includes(artist))
        if (!artistOk) return false
        // Uploads named "Adele - Hello" repeat the artist in the title.
        const names = [...theirArtist, ...words(primaryArtist(track.artist))]
        const bare = theirTitle.filter((w) => !names.includes(w))
        return Math.max(overlap(title, theirTitle), overlap(title, bare)) >= 0.6
    }) || null
}

export function songUrl({ artist, title, videoId }) {
    if (videoId) return `${APP_URL}/?song=${videoId}`
    return `${APP_URL}/?q=${encodeURIComponent(`${artist} ${title}`.trim().slice(0, 200))}`
}
