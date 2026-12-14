import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import ChallengeView, { REPLAY_LEAD, SLOW_RATE } from './ChallengeView'

const LINES = [
    'Intro sounds here tonight', 'I want all of the beef, I am not vegan', 'Call me Baby Hov, I control the rock',
    "I'ma shoot by myself, like a technical foul", 'Started from the bottom with nothing', 'Money coming quickly through the door',
    'Never ever sleeping when the city calls', 'Diamonds dancing brightly on my wrist', 'Everybody watching while the engine roars',
    'Remember every promise that we made',
]
const DATA = {
    title: 'Song', artist: 'Artist',
    lyrics: LINES.map((text, i) => ({ time: `0:${String(10 + i * 4).padStart(2, '0')}.00`, text })),
    translation: LINES.map((_, i) => ({ text: `tradução ${i}` })),
    expressions: [],
}

beforeEach(() => localStorage.clear())

function setup() {
    const controls = { seekTo: vi.fn(), play: vi.fn(), pause: vi.fn(), setRate: vi.fn() }
    const props = { data: DATA, language: 'Portuguese', timed: true, playing: true, controls, challenge: { seed: 4, source: null }, onShowLyrics: vi.fn() }
    const view = render(<ChallengeView {...props} currentTime={0} />)
    return { controls, props, view }
}

describe('Replaying the verse of a question', () => {
    it('goes back to just before the line, plays it and stops at its end, as often as needed', async () => {
        const user = userEvent.setup()
        const { controls, props, view } = setup()
        await user.click(screen.getByRole('button', { name: /começar o desafio/i }))
        controls.seekTo.mockClear()

        // The first question's line: find its start from the seek the challenge made to reach it.
        await user.click(screen.getByRole('button', { name: /ouvir outra vez/i }))
        const [[to]] = controls.seekTo.mock.calls
        const start = to + REPLAY_LEAD
        expect(controls.setRate).toHaveBeenLastCalledWith(1)
        expect(controls.play).toHaveBeenCalled()
        expect(screen.getByText('A repetir o verso')).toBeInTheDocument()
        view.rerender(<ChallengeView {...props} currentTime={to} />) // the player has jumped back

        // At the end of the line (the next one starts 4 s later) it stops and waits.
        view.rerender(<ChallengeView {...props} currentTime={start + 4.1} />)
        expect(controls.pause).toHaveBeenCalled()
        expect(screen.getByText('À tua espera')).toBeInTheDocument()

        // Slower, from the blank itself or with the keyboard.
        await user.click(screen.getByRole('button', { name: /mais devagar/i }))
        expect(controls.setRate).toHaveBeenLastCalledWith(SLOW_RATE)
        expect(screen.getByText('A repetir devagar')).toBeInTheDocument()
        expect(controls.pause).toHaveBeenCalledTimes(1) // not stopped before the jump back lands
        view.rerender(<ChallengeView {...props} currentTime={to} />)
        view.rerender(<ChallengeView {...props} currentTime={start + 4.1} />)
        expect(controls.setRate).toHaveBeenLastCalledWith(1)

        controls.seekTo.mockClear()
        await user.click(screen.getByRole('button', { name: /palavra em falta: ouvir o verso outra vez/i }))
        expect(controls.seekTo).toHaveBeenCalledWith(to)
        controls.seekTo.mockClear()
        await act(async () => { await user.keyboard('r') })
        expect(controls.seekTo).toHaveBeenCalledWith(to)
    })

    it('gives no "na hora" after hearing the line again', async () => {
        const user = userEvent.setup()
        const { controls, props, view } = setup()
        await user.click(screen.getByRole('button', { name: /começar o desafio/i }))
        await user.click(screen.getByRole('button', { name: /ouvir outra vez/i }))
        const [[to]] = controls.seekTo.mock.calls.slice(-1)
        view.rerender(<ChallengeView {...props} currentTime={to + 0.2} />)
        // Try every option until the right one: it is "certo", never "na hora".
        for (const b of screen.getAllByRole('button').filter((x) => x.hasAttribute('aria-keyshortcuts') && /^\d$/.test(x.getAttribute('aria-keyshortcuts')))) {
            if (screen.queryByText(/Certo|Era/)) break
            if (!b.disabled) await user.click(b)
        }
        expect(screen.queryByText('Na hora')).toBeNull()
    })
})
