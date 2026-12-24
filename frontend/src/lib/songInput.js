// What the user can give the app: a name to search, a Spotify, YouTube or Apple Music link, or a music file.

// name is what the API expects; label is what the user reads.
export const languages = [
    { id: 'en', name: 'English', label: 'Inglês' },
    { id: 'pt', name: 'Portuguese', label: 'Português' },
    { id: 'es', name: 'Spanish', label: 'Espanhol' },
    { id: 'fr', name: 'French', label: 'Francês' },
    { id: 'de', name: 'German', label: 'Alemão' },
    { id: 'it', name: 'Italian', label: 'Italiano' },
    { id: 'ja', name: 'Japanese', label: 'Japonês' },
]

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.webm']

export const isAudioFile = (file) =>
    file.type.startsWith('audio/') || AUDIO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext))

export const LINK_PATTERN = /(youtube\.com|youtu\.be|open\.spotify\.com|music\.apple\.com)/i

// Which service a pasted link belongs to, so the field can say it recognised it.
export function linkKind(text = '') {
    if (/open\.spotify\.com/i.test(text)) return 'Spotify'
    if (/music\.apple\.com/i.test(text)) return 'Apple Music'
    if (/(youtube\.com|youtu\.be)/i.test(text)) return 'YouTube'
    return null
}
