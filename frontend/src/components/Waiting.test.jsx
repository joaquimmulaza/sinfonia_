import React from 'react'
import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import Waiting from './Waiting'

describe('Waiting', () => {
    it('always shows a line, and a new list starts from its first line', () => {
        vi.useFakeTimers()
        const { rerender } = render(<Waiting messages={['Um', 'Dois']} />)
        expect(screen.getByRole('status')).toHaveTextContent('Um')
        act(() => { vi.advanceTimersByTime(2200) })
        expect(screen.getByRole('status')).toHaveTextContent('Dois')
        act(() => { vi.advanceTimersByTime(2200) })
        expect(screen.getByRole('status')).toHaveTextContent('Um')
        act(() => { vi.advanceTimersByTime(2200) })
        rerender(<Waiting messages={['Um', 'Dois', 'Três']} />)
        expect(screen.getByRole('status')).toHaveTextContent('Um')
        vi.useRealTimers()
    })
})
