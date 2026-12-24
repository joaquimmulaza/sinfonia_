import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { createPlaybackClock, inSteps, shiftClock, useClockValue } from './playbackClock'

let ms
let clock
const pass = (seconds) => { ms += seconds * 1000 }
beforeEach(() => { ms = 0; clock = createPlaybackClock({ now: () => ms }) })

describe('playback clock', () => {
    it('moves between the reports of the player, and stands still when paused', () => {
        clock.sample(10, true)
        pass(0.1)
        expect(clock.get()).toBeCloseTo(10.1)
        clock.sample(10.1, false)
        pass(5)
        expect(clock.get()).toBeCloseTo(10.1)
    })

    it('ignores a report within the tolerance', () => {
        clock.sample(10, true)
        pass(0.2)
        clock.sample(10.15, true)
        pass(1)
        expect(clock.get()).toBeCloseTo(11.2)
    })

    it.each([[0.3], [-0.3]])('absorbs a drift of %s s without a jump or a step back', (drift) => {
        clock.sample(10, true)
        pass(1)
        clock.sample(11 + drift, true)
        expect(clock.get()).toBeCloseTo(11)
        let before = clock.get()
        for (let i = 0; i < 60; i++) {
            pass(1 / 60)
            expect(clock.get()).toBeGreaterThan(before)
            expect(clock.get() - before).toBeLessThan(0.05)
            before = clock.get()
        }
        expect(clock.get()).toBeCloseTo(12 + drift)
    })

    it('goes straight to a position far away', () => {
        clock.sample(10, true)
        clock.sample(60, true)
        expect(clock.get()).toBe(60)
    })

    it('holds a seek until the player gets there, but not for ever', () => {
        clock.sample(10, true)
        clock.set(60, { settle: true })
        pass(0.2)
        clock.sample(10.2, true) // still the old position
        expect(clock.get()).toBe(60)
        clock.sample(60.1, true)
        pass(0.5)
        expect(clock.get()).toBeCloseTo(60.6)

        clock.set(200, { settle: true })
        pass(1.5)
        clock.sample(62, true)
        expect(clock.get()).toBe(62)
    })

    it('follows the speed of the song', () => {
        clock.sample(10, true)
        clock.setRate(0.75)
        pass(2)
        expect(clock.get()).toBeCloseTo(11.5)
    })

    it('a shifted clock goes below zero when the video starts late into the song', () => {
        clock.sample(2, false)
        expect(shiftClock(clock, 12).get()).toBe(-10)
        expect(shiftClock(clock, -3).get()).toBe(5)
    })
})

describe('frames', () => {
    let frames
    beforeEach(() => {
        frames = []
        vi.stubGlobal('requestAnimationFrame', (fn) => frames.push(fn))
        vi.stubGlobal('cancelAnimationFrame', () => { frames = [] })
    })
    afterEach(() => vi.unstubAllGlobals())
    const tick = () => { pass(1 / 60); frames.splice(0).forEach((fn) => fn()) }

    it('asks for frames only while the song plays and someone is watching', () => {
        const seen = vi.fn()
        const stop = clock.subscribe(seen)
        expect(frames).toHaveLength(0)
        clock.sample(1, true)
        expect(frames).toHaveLength(1)
        seen.mockClear()
        tick(); tick(); tick()
        expect(seen).toHaveBeenCalledTimes(3)
        stop()
        expect(frames).toHaveLength(0)
    })

    it('a component renders when its own value changes, not on every frame', () => {
        const renders = vi.fn()
        const step = inSteps(0.2)
        const Reader = () => { renders(useClockValue(clock, step)); return null }
        render(<Reader />)
        act(() => clock.sample(0, true))
        renders.mockClear()
        for (let i = 0; i < 60; i++) act(tick)
        expect(renders.mock.calls.length).toBeGreaterThanOrEqual(4)
        expect(renders.mock.calls.length).toBeLessThanOrEqual(5)
    })
})
