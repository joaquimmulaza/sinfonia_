import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const renderResultCard = vi.fn(async () => new Blob(['png'], { type: 'image/png' }))
vi.mock('@/lib/challengeCard', async (orig) => ({ ...(await orig()), renderResultCard: (...a) => renderResultCard(...a) }))

import ChallengeHistory from './ChallengeHistory'

const progress = { plays: [{ at: '2026-12-14', song: 's', title: 'Hov', artist: 'Jay-Z', correct: 7, total: 8, onTime: 2, grid: 'nnfffffm' }] }

describe('ChallengeHistory', () => {
    it('stays hidden with no challenges', () => {
        const { container } = render(<ChallengeHistory progress={{ plays: [] }} />)
        expect(container).toBeEmptyDOMElement()
    })

    it('downloads the card again as Story or Feed', async () => {
        globalThis.URL.createObjectURL = vi.fn(() => 'blob:x')
        globalThis.URL.revokeObjectURL = vi.fn()
        const user = userEvent.setup()
        render(<ChallengeHistory progress={progress} />)
        await user.click(screen.getByText('Os teus desafios'))
        expect(screen.getByText('7 de 8')).toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: /Feed \(4:5\) de Hov/ }))
        expect(renderResultCard).toHaveBeenCalledWith(expect.objectContaining({ big: '7', small: 'de 8' }), 'feed')
        expect(await screen.findByText('Imagem guardada.')).toBeInTheDocument()
    })

    it('keeps older plays reachable with Mostrar mais', async () => {
        const plays = Array.from({ length: 31 }, (_, i) => ({
            at: '2026-12-14', song: `s${i}`, title: `Música ${i + 1}`, artist: 'A', correct: 6, total: 8, onTime: 0,
        }))
        const user = userEvent.setup()
        render(<ChallengeHistory progress={{ plays }} />)
        await user.click(screen.getByText('Os teus desafios'))
        expect(screen.getByText('31 desafios · imagens para descarregar')).toBeInTheDocument()
        expect(screen.getByText('Música 30')).toBeInTheDocument()
        expect(screen.queryByText('Música 31')).toBeNull()
        await user.click(screen.getByRole('button', { name: 'Mostrar mais' }))
        expect(screen.getByText('Música 31')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Mostrar mais' })).toBeNull()
    })
})
