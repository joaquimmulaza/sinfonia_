export const API_URL = 'https://sinfonia-api.vercel.app'
export const APP_URL = 'https://sinfonia-six.vercel.app'

export const SITES = {
    youtube: 'YouTube',
    ytmusic: 'YouTube Music',
    spotify: 'Spotify Web',
    apple: 'Apple Music',
    soundcloud: 'SoundCloud',
}

export const DEFAULT_SETTINGS = {
    enabled: true,
    quiet: false,
    sites: Object.fromEntries(Object.keys(SITES).map((id) => [id, true])),
}

export const withDefaults = (saved) => ({
    ...DEFAULT_SETTINGS,
    ...saved,
    sites: { ...DEFAULT_SETTINGS.sites, ...saved?.sites },
})
