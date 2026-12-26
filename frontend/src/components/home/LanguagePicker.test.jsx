import React, { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LanguagePicker from './LanguagePicker'
import { languages } from '@/lib/songInput'

function setMobile(mobile) {
    window.matchMedia = (query) => ({
        matches: mobile && query.includes('max-width'), media: query,
        addEventListener: () => {}, removeEventListener: () => {},
    })
}

function Harness({ onChange = () => {} }) {
    const [value, setValue] = useState(languages[1])
    return (
        <div>
            <span id="lbl">Traduzir para</span>
            <LanguagePicker labelId="lbl" value={value} onChange={(l) => { setValue(l); onChange(l) }} />
            <button type="button">depois</button>
        </div>
    )
}

const settle = () => act(() => { vi.advanceTimersByTime(400) })

describe('LanguagePicker on a computer (select-only combobox)', () => {
    beforeEach(() => { setMobile(false); vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('shows the chosen language in its own name and is labelled', () => {
        render(<Harness />)
        const box = screen.getByRole('combobox', { name: 'Traduzir para' })
        expect(box).toHaveTextContent('Português')
        expect(box).toHaveAttribute('aria-expanded', 'false')
    })

    it('opens with the arrow key on the chosen language and picks with Enter', () => {
        const onChange = vi.fn()
        render(<Harness onChange={onChange} />)
        const box = screen.getByRole('combobox')
        box.focus()
        fireEvent.keyDown(box, { key: 'ArrowDown' })
        expect(box).toHaveAttribute('aria-expanded', 'true')
        const list = screen.getByRole('listbox')
        expect(box).toHaveAttribute('aria-activedescendant', expect.stringContaining('-pt'))
        fireEvent.keyDown(box, { key: 'ArrowDown' })
        expect(box.getAttribute('aria-activedescendant')).toMatch(/-es$/)
        expect(list.querySelector('[aria-selected="true"]')).toHaveTextContent('Español')
        fireEvent.keyDown(box, { key: 'Enter' })
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'es' }))
        settle()
        expect(box).toHaveAttribute('aria-expanded', 'false')
        expect(box).toHaveTextContent('Español')
    })

    it('jumps with a letter and closes with Escape without changing', () => {
        const onChange = vi.fn()
        render(<Harness onChange={onChange} />)
        const box = screen.getByRole('combobox')
        fireEvent.keyDown(box, { key: 'd' })
        expect(box).toHaveAttribute('aria-expanded', 'true')
        expect(box.getAttribute('aria-activedescendant')).toMatch(/-de$/)
        fireEvent.keyDown(box, { key: 'Escape' })
        expect(box).toHaveAttribute('aria-expanded', 'false')
        expect(onChange).not.toHaveBeenCalled()
    })

    it('writes each name with its language so it is read and drawn right', () => {
        render(<Harness />)
        fireEvent.click(screen.getByRole('combobox'))
        expect(screen.getByText('日本語')).toHaveAttribute('lang', 'ja')
        expect(screen.getByText('Japonês')).toBeInTheDocument()
        expect(screen.getAllByText('Italiano')).toHaveLength(1)
    })

    it('picks with a click and closes', () => {
        const onChange = vi.fn()
        render(<Harness onChange={onChange} />)
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.click(screen.getByText('Deutsch'))
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'de' }))
        settle()
        expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false')
    })
})

describe('LanguagePicker on a phone (sheet)', () => {
    beforeEach(() => { setMobile(true); vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('opens a sheet with focus on the chosen language', () => {
        render(<Harness />)
        const button = screen.getByRole('button', { name: /Traduzir para Português/ })
        fireEvent.click(button)
        expect(screen.getByRole('dialog', { name: 'Traduzir para' })).toBeInTheDocument()
        const chosen = screen.getByRole('option', { selected: true })
        expect(chosen).toHaveTextContent('Português')
        expect(chosen).toHaveFocus()
    })

    it('moves with the arrows, picks with Enter and gives focus back', () => {
        const onChange = vi.fn()
        render(<Harness onChange={onChange} />)
        const button = screen.getByRole('button', { name: /Traduzir para/ })
        fireEvent.click(button)
        const dialog = screen.getByRole('dialog')
        fireEvent.keyDown(dialog, { key: 'ArrowDown' })
        expect(screen.getByText('Español').closest('[role="option"]')).toHaveFocus()
        fireEvent.keyDown(dialog, { key: 'Enter' })
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'es' }))
        settle()
        expect(button).toHaveFocus()
    })

    it('closes with Escape without changing', () => {
        const onChange = vi.fn()
        render(<Harness onChange={onChange} />)
        fireEvent.click(screen.getByRole('button', { name: /Traduzir para/ }))
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
        expect(onChange).not.toHaveBeenCalled()
        expect(screen.getByRole('button', { name: /Traduzir para/ })).toHaveAttribute('aria-expanded', 'false')
    })
})
