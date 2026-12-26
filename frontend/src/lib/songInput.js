// What the user can give the app: a name to search, a Spotify, YouTube or Apple Music link, or a music file.

// name is what the API expects; label is what the user reads.
// label: the name in Portuguese, the app's language. native: the name in the language itself, so a
// reader of that language spots it at once (W3C Internationalization, Richard Ishida).
export const languages = [
    { id: 'en', name: 'English', label: 'Inglês', native: 'English' },
    { id: 'pt', name: 'Portuguese', label: 'Português', native: 'Português' },
    { id: 'es', name: 'Spanish', label: 'Espanhol', native: 'Español' },
    { id: 'fr', name: 'French', label: 'Francês', native: 'Français' },
    { id: 'de', name: 'German', label: 'Alemão', native: 'Deutsch' },
    { id: 'it', name: 'Italian', label: 'Italiano', native: 'Italiano' },
    { id: 'ja', name: 'Japanese', label: 'Japonês', native: '日本語' },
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
