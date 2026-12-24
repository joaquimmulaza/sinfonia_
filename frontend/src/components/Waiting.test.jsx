import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import Waiting from './Waiting'

describe('Waiting', () => {
    it('one line leaves before the next comes in, and it goes round', async () => {
        render(<Waiting messages={['Um', 'Dois']} />)
        const status = screen.getByRole('status')
        const first = screen.getByText('Um')
        const seen = []
        const watch = new MutationObserver(() => seen.push(status.textContent))
        watch.observe(status, { childList: true, subtree: true })
        let faded = 1
        await waitFor(() => { faded = Math.min(faded, Number(first.style.opacity || 1)); expect(status).toHaveTextContent('Dois') }, { timeout: 3500, interval: 15 })
        watch.disconnect()
        expect(faded).toBeLessThan(1)
        expect(seen).not.toContain('UmDois')
        await waitFor(() => expect(status).toHaveTextContent('Um'), { timeout: 3500 })
    }, 9000)

    it('a new list starts from its first line, even in the middle of a change', async () => {
        const { rerender } = render(<Waiting messages={['Um', 'Dois']} />)
        await waitFor(() => expect(Number(screen.getByText('Um').style.opacity || 1)).toBeLessThan(1), { timeout: 3500, interval: 10 })
        rerender(<Waiting messages={['Três', 'Quatro']} />)
        await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Três'))
    }, 6000)
})
