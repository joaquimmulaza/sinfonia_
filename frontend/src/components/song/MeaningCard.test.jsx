import fs from 'node:fs'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import MeaningCard from './MeaningCard'

const reduced = vi.hoisted(() => ({ on: false }))
vi.mock('framer-motion', async (original) => ({ ...(await original()), useReducedMotion: () => reduced.on }))

const MEANING = {
    summary: 'Resumo',
    context: 'Contexto da canção',
    sentiment: 'Calmo',
    emoji: '🎵',
    metaphors: [{ text: 'alpha', explanation: 'primeira' }],
}

describe('MeaningCard', () => {
    it('opens on a computer and keeps the details in the tree', () => {
        reduced.on = false
        render(<MeaningCard meaning={MEANING} compact={false} />)
        expect(screen.getByText('Contexto da canção')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /ver contexto/i })).toBeNull()
        expect(document.querySelector('.meaning-fold.is-open')).not.toBeNull()
    })

    it('folds on a phone and reveals with compositor classes, not a layout transition', async () => {
        reduced.on = false
        const user = userEvent.setup()
        render(<MeaningCard meaning={MEANING} compact />)
        const fold = document.querySelector('.meaning-fold')
        expect(fold).not.toHaveClass('is-open')
        expect(fold.className).not.toMatch(/grid-template-rows|transition-\[/)
        await user.click(screen.getByRole('button', { name: /ver contexto e metáforas/i }))
        expect(document.querySelector('.meaning-fold.is-open')).not.toBeNull()
        expect(screen.getByRole('button', { name: /ver menos/i })).toHaveAttribute('aria-expanded', 'true')
        const css = fs.readFileSync('src/index.css', 'utf8')
        expect(css).toMatch(/\.meaning-fold-inner/)
        expect(css).toMatch(/clip-path/)
        expect(css).not.toMatch(/transition-\[grid-template-rows/)
        expect(css).not.toMatch(/transition:.*grid-template-rows/)
    })

    it('skips the compositor reveal when motion is reduced', () => {
        reduced.on = true
        render(<MeaningCard meaning={MEANING} compact />)
        expect(document.querySelector('.meaning-fold.is-reduced')).not.toBeNull()
    })
})
