import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { existsSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import * as api from '@/services/api'
import { EXTENSION_ZIP } from './DetectSheet'

vi.mock('@/services/api')

const CONFIG = { spotify_configured: true, push_configured: true, vapid_public_key: 'k' }
const FOUND = { query: 'q', candidates: [{ id: 1, title: 'Hello', artist: 'Adele' }, { id: 2, title: 'Hello', artist: 'Other' }] }
const agent = (value) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value)
const visit = (path) => window.history.replaceState(null, '', path)

window.matchMedia = () => ({ matches: false, addEventListener() { }, removeEventListener() { } })

beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    visit('/')
    api.getSpotifyConfig.mockResolvedValue(CONFIG)
    api.getSpotifyNowPlaying.mockResolvedValue({ playing: true, title: 'Skyfall', artist: 'Adele' })
    api.searchSongs.mockResolvedValue(FOUND)
    api.resolveLink.mockResolvedValue({ ...FOUND, video_id: '9bZkp7q19f0' })
})
afterEach(() => vi.restoreAllMocks())

const openSheet = async (user) => {
    await user.click(screen.getByRole('button', { name: /detetar a música que estás a ouvir/i }))
    return within(screen.getByRole('dialog', { name: /detetar o que estás a ouvir/i }))
}

describe('detection sheet', () => {
    it('shows the three ways, with the extension open on a computer', async () => {
        const user = userEvent.setup()
        render(<App />)
        const sheet = await openSheet(user)
        expect(sheet.getByRole('button', { name: /extensão de browser/i })).toHaveAttribute('aria-expanded', 'true')
        expect(sheet.getByRole('button', { name: /atalho ios/i })).toHaveAttribute('aria-expanded', 'false')
        expect(sheet.getByRole('link', { name: /descarregar a extensão/i })).toHaveAttribute('href', EXTENSION_ZIP)
        expect(existsSync(`public${EXTENSION_ZIP}`)).toBe(true)
        await user.keyboard('{Escape}')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: /detetar a música que estás a ouvir/i })).toHaveFocus()
    })

    it('opens the shortcut on an iPhone, and copies its address', async () => {
        agent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')
        const user = userEvent.setup()
        render(<App />)
        const sheet = await openSheet(user)
        expect(sheet.getByRole('button', { name: /atalho ios/i })).toHaveAttribute('aria-expanded', 'true')
        await user.click(sheet.getByRole('button', { name: 'Copiar' }))
        expect(await navigator.clipboard.readText()).toBe('https://sinfonia-six.vercel.app/?q=')
        expect(sheet.getByText('Copiado.')).toBeInTheDocument()
    })

    it('still connects Spotify, with the note about Premium', async () => {
        const user = userEvent.setup()
        api.getSpotifyAuthUrl.mockRejectedValue(new Error('x'))
        render(<App />)
        const sheet = await openSheet(user)
        await user.click(sheet.getByRole('button', { name: /^spotify/i }))
        expect(sheet.getByText(/contas premium/i)).toBeInTheDocument()
        await user.click(await sheet.findByRole('button', { name: /ligar spotify/i }))
        expect(api.getSpotifyAuthUrl).toHaveBeenCalledWith('Portuguese')
        expect(await sheet.findByText(/não foi possível abrir o spotify/i)).toBeInTheDocument()
    })

    it('says so when the server has no Spotify', async () => {
        const user = userEvent.setup()
        api.getSpotifyConfig.mockResolvedValue({ spotify_configured: false })
        render(<App />)
        const sheet = await openSheet(user)
        await user.click(sheet.getByRole('button', { name: /^spotify/i }))
        expect(await sheet.findByText(/não está disponível/i)).toBeInTheDocument()
    })

    it('a connected Spotify stays on the home screen until it is disconnected', async () => {
        const user = userEvent.setup()
        visit('/?spotify_connected=connection-1')
        render(<App />)
        expect(await screen.findByText('Skyfall')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /ativar notificações/i })).toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Desligar' }))
        await waitFor(() => expect(screen.queryByText('Skyfall')).not.toBeInTheDocument())
        expect(screen.queryByRole('button', { name: /ligar spotify/i })).not.toBeInTheDocument()
        const sheet = await openSheet(user)
        await user.click(sheet.getByRole('button', { name: /^spotify/i }))
        expect(await sheet.findByRole('button', { name: /ligar spotify/i })).toBeInTheDocument()
    })
})

describe('addresses from the extension, the shortcut and the share menu', () => {
    it('?song= with a YouTube video keeps that video', async () => {
        visit('/?song=9bZkp7q19f0')
        render(<App />)
        expect(await screen.findByText('Encontrámos algumas versões. Qual é a tua?')).toBeInTheDocument()
        expect(api.resolveLink).toHaveBeenCalledWith('https://www.youtube.com/watch?v=9bZkp7q19f0')
        expect(api.getLyrics).not.toHaveBeenCalled()
        expect(window.location.search).toBe('')
    })

    it('?song= with a number still opens the song from Web Push', async () => {
        api.getLyrics.mockReturnValue(new Promise(() => { }))
        visit('/?song=42&lang=Portuguese&t=30')
        render(<App />)
        await waitFor(() => expect(api.getLyrics).toHaveBeenCalledWith(42))
        expect(api.resolveLink).not.toHaveBeenCalled()
    })

    it('?q= searches a name, even with a percent sign', async () => {
        visit(`/?q=${encodeURIComponent('Mary Kiani 100% Love')}`)
        render(<App />)
        expect(await screen.findByText('Encontrámos algumas versões. Qual é a tua?')).toBeInTheDocument()
        expect(api.searchSongs).toHaveBeenCalledWith('Mary Kiani 100% Love', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    })

    it('?q= with a link from the shortcut opens the link', async () => {
        const url = 'https://open.spotify.com/track/4sPmO7WMQUAf45kwMOtONw?si=a&b=c'
        visit(`/?q=${encodeURIComponent(url)}`)
        render(<App />)
        await waitFor(() => expect(api.resolveLink).toHaveBeenCalledWith(url))
    })

    it('Android shares the YouTube link inside the text', async () => {
        visit(`/?title=Adele&text=${encodeURIComponent('https://youtu.be/YQHsXMglC9A?si=x')}`)
        render(<App />)
        await waitFor(() => expect(api.resolveLink).toHaveBeenCalledWith('https://youtu.be/YQHsXMglC9A?si=x'))
    })

    it('says so when what was shared is not a song', async () => {
        visit(`/?text=${encodeURIComponent('https://example.com/x')}`)
        render(<App />)
        expect(await screen.findByRole('alert')).toHaveTextContent(/não encontrei uma música no que partilhaste/i)
    })
})
