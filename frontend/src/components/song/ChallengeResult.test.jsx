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

function renderResult() {
    const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
    return render(<ChallengeResult data={data} language="Portuguese" items={items} results={items.map(() => 'first')} seed={1}
        record={{ level: { level: 1, share: 0.5, mastered: 1, onTheWay: 1, toGo: 2 }, isBest: true, earned: [], newlyMastered: [] }}
        progress={{ plays: [], words: {}, weeks: [] }} onStreakToggle={() => {}} onAgain={() => {}} onShowLyrics={() => {}} />)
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
})

describe('ChallengeResult words, legend and replay', () => {
    it('shows the verse translation, the na hora legend, and Jogar de novo', async () => {
        const user = userEvent.setup()
        const again = vi.fn()
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        render(<ChallengeResult data={data} language="Portuguese" items={items} results={items.map((it, i) => (i === 0 ? 'now' : 'second'))} seed={1}
            record={{ level: { level: 1, share: 0.5, mastered: 1, onTheWay: 1, toGo: 2 }, isBest: true, earned: [], newlyMastered: [] }}
            progress={{ plays: [], words: {}, weeks: [] }} onStreakToggle={() => {}} onAgain={again} onShowLyrics={() => {}} />)
        expect(screen.getByText(/Azul: certa à segunda/)).toBeInTheDocument()
        expect(screen.getByText(/Na hora: certa à primeira, antes da palavra ser cantada/)).toBeInTheDocument()
        expect(screen.getByRole('region', { name: 'Palavras deste desafio' }).textContent).toMatch(/x /)
        await user.click(screen.getByRole('button', { name: 'Jogar de novo' }))
        expect(again).toHaveBeenCalled()
        expect(screen.getByRole('button', { name: /partilhar resultado/i })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /desafiar um amigo/i })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Descarregar imagem' })).toBeInTheDocument()
        expect(screen.getByRole('group', { name: 'Formato da imagem' })).toBeInTheDocument()
    })
})

describe('ChallengeResult sharing', () => {
    it('downloads the result image in Story or Feed', async () => {
        const user = userEvent.setup()
        const { renderResultCard } = await import('@/lib/challengeCard')
        renderResult()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Descarregar imagem' })).toBeEnabled())
        await user.click(screen.getByRole('button', { name: 'Descarregar imagem' }))
        expect(screen.getByRole('status')).toHaveTextContent('Imagem guardada.')
        await user.click(screen.getByRole('button', { name: 'Feed 4:5' }))
        await waitFor(() => expect(renderResultCard).toHaveBeenCalledWith(expect.anything(), 'feed'))
    })

    it('copies the result on a computer even when the share menu aborts', async () => {
        const user = userEvent.setup()
        renderResult()
        await user.click(screen.getByRole('button', { name: /partilhar resultado/i }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Resultado copiado!' })).toBeInTheDocument())
        expect(screen.getByRole('status')).toHaveTextContent('Resultado copiado!')
        expect(await navigator.clipboard.readText()).toMatch(/Sinfonia/)
        expect(navigator.share).not.toHaveBeenCalled()
    })

    it('copies the friend link on a computer and shows Link copiado', async () => {
        const user = userEvent.setup()
        renderResult()
        await user.click(screen.getByRole('button', { name: /desafiar um amigo/i }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Link copiado!' })).toBeInTheDocument())
        expect(screen.getByRole('status')).toHaveTextContent('Link copiado!')
        expect(await navigator.clipboard.readText()).toMatch(/desafio=/)
        expect(navigator.share).not.toHaveBeenCalled()
    })

    it('still copies when the clipboard API rejects', async () => {
        const user = userEvent.setup()
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
        })
        document.execCommand = vi.fn().mockReturnValue(true)
        renderResult()
        await user.click(screen.getByRole('button', { name: /desafiar um amigo/i }))
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Link copiado!'))
        expect(document.execCommand).toHaveBeenCalledWith('copy')
    })

    it('opens the system share menu on a phone and copies if that menu fails', async () => {
        window.matchMedia = (query) => ({ matches: query.includes('pointer: coarse'), addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
        const user = userEvent.setup()
        renderResult()
        await user.click(screen.getByRole('button', { name: /desafiar um amigo/i }))
        await waitFor(() => expect(navigator.share).toHaveBeenCalled())
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Link copiado!'))
    })
})

describe('ChallengeResult Encontro', () => {
    it('shows what both understood, with no winner and no daily streak', () => {
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        const mine = items.map((_, i) => (i % 2 ? 'missed' : 'first'))
        const theirs = items.map((_, i) => (i < 4 ? 'first' : 'missed'))
        render(<ChallengeResult data={data} language="Portuguese" items={items} results={mine} seed={1}
            challenge={{ source: 'friend', toBeat: { correct: 4, total: items.length, onTime: 0, results: theirs } }}
            record={{ level: { level: 1, share: 0.5, mastered: 1, onTheWay: 1, toGo: 2 }, isBest: true, earned: [], newlyMastered: [] }}
            progress={{ plays: [], words: {}, weeks: [] }} onStreakToggle={() => {}} onAgain={() => {}} onShowLyrics={() => {}} />)
        const both = mine.filter((r, i) => r !== 'missed' && theirs[i] !== 'missed').length
        expect(screen.getByText(`Perceberam juntos ${both} de ${items.length}.`)).toBeInTheDocument()
        expect(screen.queryByText(/Bateste|Revanche|dias seguidos/)).toBeNull()
    })

    it('offers to answer with a song in your own language, and goes back to the start screen', async () => {
        const user = userEvent.setup()
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        const home = vi.fn()
        window.addEventListener('sinfonia:go-home', home)
        render(<ChallengeResult data={data} language="Portuguese" items={items} results={items.map(() => 'first')} seed={1}
            challenge={{ source: 'friend', toBeat: { correct: 4, total: items.length, onTime: 0, results: null } }}
            record={{ level: { level: 1, share: 0.5, mastered: 1, onTheWay: 1, toGo: 2 }, isBest: true, earned: [], newlyMastered: [] }}
            progress={{ plays: [], words: {}, weeks: [] }} onStreakToggle={() => {}} onAgain={() => {}} onShowLyrics={() => {}} />)
        await user.click(screen.getByRole('button', { name: 'Responder com uma música na tua língua' }))
        expect(home).toHaveBeenCalled()
        expect(JSON.parse(sessionStorage.getItem('sinfonia:encontro:resposta'))).toEqual({ title: 'S', artist: 'A' })
        window.removeEventListener('sinfonia:go-home', home)
        sessionStorage.clear()
    })
})
