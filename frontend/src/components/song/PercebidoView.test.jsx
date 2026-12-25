import { render, screen } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import PercebidoView from './PercebidoView'
import { PROGRESS_KEY, emptyProgress } from '@/lib/progress'

const DATA = { title: 'Canção', artist: 'Artista', language: 'Portuguese' }

beforeEach(() => {
    localStorage.clear()
})

describe('PercebidoView', () => {
    it('keeps the challenge button in the page flow, below the explanation and above the levels', () => {
        render(<PercebidoView data={DATA} onStart={() => {}} />)
        const button = screen.getByRole('button', { name: /fazer o desafio · 8 perguntas/i })
        expect(button.closest('.sticky, .fixed')).toBeNull()
        const how = screen.getByText('Como é o desafio')
        const levels = screen.getByText('Os níveis desta música')
        expect(how.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(button.compareDocumentPosition(levels) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('lets the Domino level description wrap instead of clipping on a narrow phone', () => {
        render(<PercebidoView data={DATA} onStart={() => {}} />)
        const text = screen.getByText('Domino: 8 de 8 depois de 24 horas, já com Percebi')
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
