import fs from 'node:fs'
import { Profiler } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlaybackClock } from '@/lib/playbackClock'
import { buildChallenge } from '@/lib/challenge'
import KaraokeView from './KaraokeView'
import LyricsList from './LyricsList'
import ChallengeResult from './ChallengeResult'
import { SeekBar } from './Player'

const reduced = vi.hoisted(() => ({ on: false }))
vi.mock('framer-motion', async (original) => ({ ...(await original()), useReducedMotion: () => reduced.on }))

let clock
beforeEach(() => { reduced.on = false; clock = createPlaybackClock() })
const at = (time) => act(() => clock.set(time))

// How much of each word is yellow, read from its two transforms, which must cancel each other out.
const shiftOf = (el) => Number(el.style.transform.match(/translate3d\((-?[\d.]+)%/)[1])
const fills = (root = document) => [...root.querySelectorAll('.karaoke-sweep')].map((w) => {
    expect(shiftOf(w) + shiftOf(w.firstElementChild)).toBeCloseTo(0)
    return 1 - Math.abs(shiftOf(w)) / 100
})

const LYRICS = [{ time: '0:00.00', text: 'mona muene' }, { time: '0:10.00', text: 'outra linha' }, { time: '0:20.00', text: 'terceira' }, { time: '0:30.00', text: 'quarta' }]
const DATA = { lyrics: LYRICS, translation: LYRICS.map((_, i) => ({ text: `t${i}` })) }
const karaoke = (index) => (
    <KaraokeView data={DATA} activeLineIndex={index} clock={clock} lineTimings={[0, 10, 20, 30]} expressionsByLine={new Map()} playing hasSound />
)

describe('karaoke fill', () => {
    it('moves two opposite transforms, and renders nothing while the line is sung', () => {
        const commits = vi.fn()
        render(<Profiler id="k" onRender={commits}>{karaoke(0)}</Profiler>)
        commits.mockClear()
        expect(fills()).toEqual([0, 0])
        at(1) // nine letters in 6 s
        expect(fills()[0]).toBeCloseTo(9 / 6 / 4)
        at(4.5)
        expect(fills()[0]).toBe(1)
        expect(fills()[1]).toBeGreaterThan(0.4)
        expect(commits).not.toHaveBeenCalled()
        at(7)
        expect(fills()).toEqual([1, 1])
        expect(document.querySelector('.karaoke-word').parentElement).toHaveTextContent(/^mona muene$/)
    })

    it('with reduced motion each word lights up whole', () => {
        reduced.on = true
        render(karaoke(0))
        at(0.5)
        expect(fills()).toEqual([1, 0])
    })

    it('a new verse takes its place with CSS alone; a jump only fades', () => {
        const { rerender } = render(karaoke(0))
        expect(document.querySelector('[class*="verse-"]')).toBeNull()
        const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
        rerender(karaoke(1))
        expect(document.querySelector('.verse-now')).toHaveTextContent('outra linha')
        expect(document.querySelector('.verse-sung')).toHaveTextContent('mona muene')
        rerender(karaoke(2))
        expect(document.querySelector('.verse-gone')).toHaveTextContent('mona muene')
        rerender(karaoke(0))
        expect(document.querySelector('.verse-now')).toBeNull()
        expect(document.querySelector('.verse-jump')).not.toBeNull()
        expect(measure).not.toHaveBeenCalled()
        measure.mockRestore()
    })

    it('the stylesheet no longer paints text through a background', () => {
        expect(fs.readFileSync('src/index.css', 'utf8')).not.toMatch(/background-clip/)
    })

    it('schedules each word once for the line, instead of starting and pausing every word', () => {
        const source = fs.readFileSync('src/components/song/Sweep.jsx', 'utf8')
        expect(source).toMatch(/setTimeout/)
        expect(source).not.toMatch(/delay/)
        expect(source).not.toMatch(/getComputedStyle/)
        expect(source).not.toMatch(/mode: 'wait'/)
    })
})

describe('Letra with word times', () => {
    it('fills the line being sung word by word, and leaves the rest of it white', () => {
        const line = { time: '0:01.00', text: 'ab cd', words: [{ word: 'ab', start_time: '0:01.0', end_time: '0:02.0' }, { word: 'cd', start_time: '0:03.0', end_time: '0:04.0' }] }
        const data = { lyrics: [line, { ...line, time: '0:09.00' }], translation: [] }
        render(<LyricsList data={data} layout="stacked" activeLineIndex={0} clock={clock} expressionsByLine={new Map()} lineRefs={{ current: [] }} />)
        expect(document.querySelectorAll('.karaoke-word')).toHaveLength(2)
        at(1.5)
        expect(fills()).toEqual([0.5, 0])
        at(3.5)
        expect(fills()).toEqual([1, 0.5])
        expect(document.querySelector('[aria-current] p').className).not.toContain('text-under')
        expect(document.querySelector('.lyric-line[aria-current="true"] .lyric-line-bg')).not.toBeNull()
        expect(document.querySelector('.lyric-tr')?.className || '').not.toContain('transition-opacity')
        expect(document.querySelector('.lyric-tr')?.className || '').not.toContain('is-active')
    })

    it('keeps an expression tappable on a line that has word times', () => {
        const line = { time: '0:01.00', text: 'Spill the beans', words: [{ word: 'Spill', start_time: '0:01.0', end_time: '0:01.4' }, { word: 'the', start_time: '0:01.4', end_time: '0:01.7' }, { word: 'beans', start_time: '0:01.7', end_time: '0:02.2' }] }
        const data = { lyrics: [line], translation: [] }
        const expressionsByLine = new Map([[0, [{ phrase: 'Spill the beans', explanation: 'revelar um segredo' }]]])
        const open = vi.fn()
        render(<LyricsList data={data} layout="side" activeLineIndex={0} clock={clock} expressionsByLine={expressionsByLine}
            onOpenExpression={open} lineRefs={{ current: [] }} />)
        screen.getByRole('button', { name: 'Spill the beans' }).click()
        expect(open).toHaveBeenCalled()
        expect(document.querySelectorAll('.karaoke-word')).toHaveLength(3)
    })
})

describe('SeekBar', () => {
    it('follows the song without rendering', () => {
        const commits = vi.fn()
        render(<Profiler id="s" onRender={commits}><SeekBar clock={clock} duration={200} onSeek={() => {}} /></Profiler>)
        commits.mockClear()
        at(50)
        expect(screen.getByTestId('seek-fill').style.transform).toBe('scaleX(0.25)')
        expect(screen.getByTestId('seek-thumb').style.transform).toBe('translate3d(25%, 0, 0)')
        const slider = screen.getByRole('slider')
        expect(slider).toHaveValue('50')
        expect(slider).toHaveAttribute('aria-valuetext', '0:50 de 3:20')
        expect(screen.getByText('0:50')).toBeInTheDocument()
        expect(commits).not.toHaveBeenCalled()
        expect(screen.getByTestId('seek-fill').className).toContain('seek-fill')
        expect(screen.getByTestId('seek-thumb').className).toContain('seek-thumb')
    })
})

describe('ChallengeResult', () => {
    it('the level bar grows by scale, never by width', async () => {
        const lines = ['Intro sounds here tonight', 'Call me when the city sleeps', 'Started from the bottom with nothing', 'Money coming quickly through the door', 'Never ever sleeping when the city calls', 'Diamonds dancing brightly on my wrist', 'Everybody watching while engines roar', 'Remember every promise that we made']
        const data = { title: 'S', artist: 'A', lyrics: lines.map((text, i) => ({ time: `0:${10 + i * 4}`, text })), translation: lines.map((t) => ({ text: `x ${t}` })) }
        const items = buildChallenge(data, { seed: 1, missed: [], timed: false })
        render(<ChallengeResult data={data} language="Portuguese" items={items} results={items.map(() => 'first')} seed={1}
            record={{ level: { level: 1, share: 0.5, mastered: 1, onTheWay: 1, toGo: 2 }, isBest: true, earned: [], newlyMastered: [] }}
            progress={{ plays: [], words: {}, weeks: [] }} onStreakToggle={() => {}} onAgain={() => {}} onShowLyrics={() => {}} />)
        const bar = screen.getByTestId('level-fill')
        expect(bar.style.width).toBe('')
        expect(bar.className).toContain('origin-left')
        await waitFor(() => expect(bar.style.transform).toBe('scaleX(0.5)'), { timeout: 2000 })
        expect(bar.style.width).toBe('')
    })
})
