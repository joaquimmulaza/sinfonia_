import { render, screen } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import PercebidoView from './PercebidoView'
import { PROGRESS_KEY, emptyProgress } from '@/lib/progress'

const DATA = { title: 'Canção', artist: 'Artista', language: 'Portuguese' }

beforeEach(() => {
    localStorage.clear()
})

describe('PercebidoView', () => {
    it('keeps the challenge button in the page flow, below the explanation', () => {
        render(<PercebidoView data={DATA} onStart={() => {}} />)
        const button = screen.getByRole('button', { name: /fazer o desafio · 8 perguntas/i })
        expect(button.closest('.sticky, .fixed')).toBeNull()
        const how = screen.getByText(/São 8 perguntas sobre esta letra/)
        expect(how.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(screen.getByText('Sem nível')).toBeInTheDocument()
        expect(screen.getByText('Ainda não fizeste um desafio nesta música.')).toBeInTheDocument()
    })

    it('lets the Domino level description wrap instead of clipping on a narrow phone', async () => {
        const { default: userEvent } = await import('@testing-library/user-event')
        const user = userEvent.setup()
        render(<PercebidoView data={DATA} onStart={() => {}} />)
        await user.click(screen.getByRole('button', { name: 'O que querem dizer os níveis' }))
        const text = screen.getByText(/Domino · voltaste pelo menos 24 horas depois de uma tentativa com 75% ou mais e acertaste em todas/)
        expect(text.className).toMatch(/min-w-0/)
        expect(text.className).toMatch(/flex-1/)
        expect(text.className).not.toMatch(/whitespace-nowrap|overflow-hidden|truncate/)
        expect(text.parentElement.className).toMatch(/items-start/)
    })

    it('keeps the challenge button in the page flow after a first attempt', () => {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify({
            ...emptyProgress(),
            plays: [{ song: 'canção|artista', at: '2026-12-20', playedAt: '2026-12-20T12:00:00.000Z', correct: 6, total: 8, title: 'Canção', artist: 'Artista' }],
        }))
        render(<PercebidoView data={DATA} onStart={() => {}} />)
        expect(screen.getByText('Percebi')).toBeInTheDocument()
        const button = screen.getByRole('button', { name: /fazer o desafio · 8 perguntas/i })
        expect(button.closest('.sticky, .fixed')).toBeNull()
        const history = screen.getByText('Os teus desafios nesta música')
        expect(button.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})
