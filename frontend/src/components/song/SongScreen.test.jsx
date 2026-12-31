import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import SongScreen from './SongScreen'

vi.mock('./Player', async (original) => ({
    ...(await original()),
    useYouTube: () => ({ hostRef: { current: null }, ready: false, playing: false, duration: 0, seek: vi.fn(), play: vi.fn(), pause: vi.fn(), isPlaying: () => false }),
    YouTubeFrame: () => <div data-testid="yt" />,
    useFileAudio: () => ({ playing: false, duration: 0, seek: vi.fn(), play: vi.fn(), pause: vi.fn(), audioRef: { current: null } }),
    PlayButton: () => null,
    SeekBar: () => null,
    NudgeButtons: () => null,
}))

window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
window.HTMLElement.prototype.scrollTo = vi.fn()

const MEANING = {
    summary: 'Resumo',
    context: 'Contexto',
    sentiment: 'Calmo',
    emoji: '🎵',
    metaphors: [],
}

const SYNCED_DATA = {
    title: 'Canção',
    artist: 'Artista',
    source: 'lrclib',
    synced: true,
    has_timestamps: true,
    lyrics: [{ time: '0:05.00', text: 'Linha um' }],
    translation: [{ time: '0:05.00', text: 'Line one' }],
    meaning: MEANING,
    videoId: null,
}

const PLAIN_DATA = {
    ...SYNCED_DATA,
    source: 'syncedlyrics',
    synced: false,
    has_timestamps: false,
    lyrics: [{ time: '', text: 'Primeira linha' }, { time: '', text: 'Segunda linha' }],
    translation: [{ time: '', text: 'First line' }, { time: '', text: 'Second line' }],
}

describe('SongScreen lyrics UX', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows source badge and synced karaoke for timestamped lyrics', () => {
        render(<SongScreen data={SYNCED_DATA} language="Portuguese" onBack={vi.fn()} />)
        expect(screen.getByTitle(/fonte da letra: LRCLIB/i)).toHaveTextContent('LRCLIB')
        expect(screen.getByRole('tab', { name: /karaoke/i })).not.toBeDisabled()
        expect(screen.queryByText(/letra sem sincronização/i)).not.toBeInTheDocument()
    })

    it('shows plain-text notice, source badge, and disables karaoke when has_timestamps is false', () => {
        render(<SongScreen data={PLAIN_DATA} language="Portuguese" onBack={vi.fn()} />)
        expect(screen.getByTitle(/fonte da letra: Outras fontes/i)).toHaveTextContent('Outras fontes')
        expect(screen.getByText(/letra sem sincronização/i)).toBeInTheDocument()
        expect(screen.getByRole('tab', { name: /karaoke/i })).toBeDisabled()
        expect(screen.queryByRole('button', { name: /seguir a letra/i })).not.toBeInTheDocument()
    })

    it('omits badge when source is unknown', () => {
        render(<SongScreen data={{ ...SYNCED_DATA, source: 'unknown_catalog' }} language="Portuguese" onBack={vi.fn()} />)
        expect(screen.queryByTitle(/fonte da letra/i)).not.toBeInTheDocument()
    })
})