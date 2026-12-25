import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildChallenge } from '@/lib/challenge'
import ChallengeResult from './ChallengeResult'

vi.mock('framer-motion', async (original) => ({ ...(await original()), useReducedMotion: () => true }))
vi.mock('@/lib/challengeCard', () => ({
    renderResultCard: vi.fn().mockResolvedValue(new Blob(['card'], { type: 'image/png' })),
    resultCard: vi.fn(() => ({})),
    monthCard: vi.fn(() => ({})),
    encontroCard: vi.fn(() => ({})),
}))

const lines = ['Intro sounds here tonight', 'Call me when the city sleeps', 'Started from the bottom with nothing', 'Money coming quickly through the door', 'Never ever sleeping when the city calls', 'Diamonds dancing brightly on my wrist', 'Everybody watching while engines roar', 'Remember every promise that we made']
const data = {
    trackId: 42,
    title: 'S',
    artist: 'A',
    lyrics: lines.map((text, i) => ({ time: `0:${10 + i * 4}`, text })),
    translation: lines.map((text) => ({ text: `x ${text}` })),
}

function renderResult(extra = {}) {
    const items = extra.items || buildChallenge(data, { seed: 1, missed: [], timed: false })
    return render(<ChallengeResult data={data} language="Portuguese" items={items} results={extra.results || items.map(() => 'first')} seed={1}
        record={{ level: { level: 1, share: 0.5, mastered: 1, onTheWay: 1, toGo: 2 }, isBest: true, earned: extra.earned || [], newlyMastered: [], song: extra.song }}
        progress={{ plays: [], words: {}, weeks: [] }} challenge={extra.challenge} onAgain={extra.onAgain || (() => {})} onShowLyrics={() => {}} />)
}

beforeEach(() => {
    window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
    Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: vi.fn().mockRejectedValue(Object.assign(new Error('Share canceled'), { name: 'AbortError' })),
    })
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: vi.fn().mockReturnValue(false) })
    window.URL.createObjectURL = vi.fn().mockReturnValue('blob:card')
    window.URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
})

describe('ChallengeResult order and copy', () => {
    it('keeps Palavras before Partilhar, then Mais and Voltar à letra', async () => {
        const user = userEvent.setup()
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        renderResult({ items, results: items.map((it, i) => (i === 0 ? 'now' : i === 1 ? 'missed' : 'second')) })
        const result = screen.getByRole('region', { name: 'Resultado' })
        const words = screen.getByRole('region', { name: 'Palavras deste desafio' })
        const share = screen.getByRole('button', { name: 'Partilhar' })
        const more = screen.getByText('Mais')
        const back = screen.getByRole('button', { name: 'Voltar à letra' })
        expect(result.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(words.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(share.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(more.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(words.textContent).toMatch(/x /)
        await user.click(more)
        expect(screen.getByRole('button', { name: 'Jogar outra vez, com a falhada primeiro' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Descarregar imagem' })).toBeInTheDocument()
        expect(screen.getByRole('group', { name: 'Formato da imagem' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /desafiar um amigo/i })).toBeInTheDocument()
    })

    it('pluralizes the replay line for several misses and for none', async () => {
        const user = userEvent.setup()
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        const { unmount } = renderResult({ items, results: items.map((_, i) => (i < 3 ? 'missed' : 'first')) })
        await user.click(screen.getByText('Mais'))
        expect(screen.getByRole('button', { name: 'Jogar outra vez, com as 3 falhadas primeiro' })).toBeInTheDocument()
        unmount()
        renderResult({ items, results: items.map(() => 'first') })
        await user.click(screen.getByText('Mais'))
        expect(screen.getByRole('button', { name: 'Jogar outra vez, com outras palavras' })).toBeInTheDocument()
    })
})

describe('ChallengeResult sharing', () => {
    it('downloads the result image in Story or Feed from Mais', async () => {
        const user = userEvent.setup()
        const { renderResultCard } = await import('@/lib/challengeCard')
        renderResult()
        await user.click(screen.getByText('Mais'))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Descarregar imagem' })).toBeEnabled())
        await user.click(screen.getByRole('button', { name: 'Descarregar imagem' }))
        expect(screen.getByRole('status')).toHaveTextContent('Imagem guardada.')
        await user.click(screen.getByRole('button', { name: 'Feed 4:5' }))
        await waitFor(() => expect(renderResultCard).toHaveBeenCalledWith(expect.anything(), 'feed'))
    })

    it('copies the whole share message on a computer even when the share menu aborts', async () => {
        const user = userEvent.setup()
        renderResult()
        await user.click(screen.getByRole('button', { name: 'Partilhar' }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Mensagem copiada!' })).toBeInTheDocument())
        expect(await navigator.clipboard.readText()).toMatch(/\/d\//)
        expect(navigator.share).not.toHaveBeenCalled()
    })

    it('copies the entire friend invite, not just the bare URL', async () => {
        const user = userEvent.setup()
        Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
        renderResult()
        await user.click(screen.getByText('Mais'))
        await user.click(screen.getByRole('button', { name: /desafiar um amigo/i }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Mensagem copiada!' })).toBeInTheDocument())
        expect(screen.getByRole('status')).toHaveTextContent('Mensagem copiada!')
        const copied = await navigator.clipboard.readText()
        expect(copied).toMatch(/Desafio-te a perceber a letra/)
        expect(copied.split('\n')).toHaveLength(2)
        expect(copied.split('\n').at(-1)).toMatch(/^Aceita o desafio: https?:\/\/.+\/d\/.+/)
        expect(copied.trim()).not.toMatch(/^https?:\/\//)
    })

    it('still copies when the clipboard API rejects', async () => {
        const user = userEvent.setup()
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
        })
        document.execCommand = vi.fn().mockReturnValue(true)
        renderResult()
        await user.click(screen.getByText('Mais'))
        await user.click(screen.getByRole('button', { name: /desafiar um amigo/i }))
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Mensagem copiada!'))
        expect(document.execCommand).toHaveBeenCalledWith('copy')
    })

    it('opens the system share menu on a phone and copies if that menu fails', async () => {
        window.matchMedia = (query) => ({ matches: query.includes('pointer: coarse'), addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
        const user = userEvent.setup()
        renderResult()
        await user.click(screen.getByText('Mais'))
        await user.click(screen.getByRole('button', { name: /desafiar um amigo/i }))
        await waitFor(() => expect(navigator.share).toHaveBeenCalled())
        expect(navigator.share.mock.calls[0][0].text).toMatch(/Desafio-te/)
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Mensagem copiada!'))
    })
})

describe('ChallengeResult Encontro', () => {
    it('shows what both understood, with no winner and no daily streak', () => {
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        const mine = items.map((_, i) => (i % 2 ? 'missed' : 'first'))
        const theirs = items.map((_, i) => (i < 4 ? 'first' : 'missed'))
        renderResult({ items, results: mine, challenge: { source: 'friend', toBeat: { correct: 4, total: items.length, onTime: 0, results: theirs } } })
        const both = mine.filter((r, i) => r !== 'missed' && theirs[i] !== 'missed').length
        expect(screen.getByText(`Perceberam juntos ${both} de ${items.length}.`)).toBeInTheDocument()
        expect(screen.queryByText(/Bateste|Revanche|dias seguidos/)).toBeNull()
    })

    it('offers Responder and goes back to the start screen', async () => {
        const user = userEvent.setup()
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        const home = vi.fn()
        window.addEventListener('sinfonia:go-home', home)
        renderResult({ items, challenge: { source: 'friend', toBeat: { correct: 4, total: items.length, onTime: 0, results: null } } })
        await user.click(screen.getByText('Mais'))
        await user.click(screen.getByRole('button', { name: 'Responder' }))
        expect(home).toHaveBeenCalled()
        expect(JSON.parse(sessionStorage.getItem('sinfonia:encontro:resposta'))).toEqual({ title: 'S', artist: 'A' })
        window.removeEventListener('sinfonia:go-home', home)
    })
})
