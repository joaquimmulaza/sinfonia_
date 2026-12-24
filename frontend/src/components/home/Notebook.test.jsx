import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import Notebook from './Notebook'

const progress = {
    expressions: {
        hov: { phrase: 'Hov', meaning: 'Jay-Z', line: 'Hov did that', title: 'S', artist: 'A', lang: 'English', days: ['2026-12-14'], misses: 0, toReview: false, last: '2026-12-14' },
        mwangole: { phrase: 'mwangolé', meaning: 'angolano', line: 'dança comigo', title: 'T', artist: 'B', lang: 'Portuguese', days: [], misses: 1, toReview: true, last: '2026-12-15' },
    },
}

describe('Notebook', () => {
    it('stays hidden while empty', () => {
        const { container } = render(<Notebook progress={{ expressions: {} }} />)
        expect(container).toBeEmptyDOMElement()
    })

    it('lists expressions with their line and filters the ones to review', async () => {
        const user = userEvent.setup()
        render(<Notebook progress={progress} />)
        expect(screen.getByText('O teu caderno')).toBeInTheDocument()
        expect(screen.getByText(/2 expressões · 2 línguas · 1 a rever/)).toBeInTheDocument()
        await user.click(screen.getByText('O teu caderno'))
        expect(screen.getByText('«Hov did that»')).toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'A rever' }))
        expect(screen.queryByText('Hov')).toBeNull()
        expect(screen.getByText('mwangolé')).toBeInTheDocument()
    })
})

describe('Notebook review', () => {
    it('asks three expressions, the one to review first, and keeps the answer', async () => {
        const user = userEvent.setup()
        const p = { expressions: { ...progress.expressions,
            beef: { phrase: 'beef', meaning: 'conflito', line: 'no beef', title: 'S', artist: 'A', lang: 'English', days: ['2026-12-10'], misses: 0, toReview: false, last: '2026-12-10' } } }
        render(<Notebook progress={p} />)
        await user.click(screen.getByText('O teu caderno'))
        await user.click(screen.getByRole('button', { name: 'Rever 3, as que falhaste primeiro' }))
        expect(screen.getByText('1 de 3 · o que quer dizer?')).toBeInTheDocument()
        expect(screen.getAllByText('mwangolé').length).toBeGreaterThan(0)
        await user.click(screen.getByRole('button', { name: 'angolano' }))
        expect(screen.getByText('Certa. Fica no caderno.')).toBeInTheDocument()
        expect(JSON.parse(localStorage.getItem('sinfonia:desafio:v1')).expressions.mwangole.days.length).toBe(1)
        localStorage.clear()
    })
})
