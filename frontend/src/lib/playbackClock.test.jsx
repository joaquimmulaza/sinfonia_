import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { MAX_NUDGE, STALL_MS, createPlaybackClock, createPollReader, shiftClock, useClockValue } from './playbackClock'

let ms
let clock
const pass = (seconds) => { ms += seconds * 1000 }
beforeEach(() => { ms = 0; clock = createPlaybackClock({ now: () => ms }) })

describe('playback clock', () => {
    it('moves between the reports of the player, and stands still when paused', () => {
        clock.sample(10, true)
        expect(clock.isRunning()).toBe(true)
        expect(clock.getRate()).toBe(1)
        pass(0.1)
        expect(clock.get()).toBeCloseTo(10.1)
        clock.sample(10.1, false)
        expect(clock.isRunning()).toBe(false)
        pass(5)
        expect(clock.get()).toBeCloseTo(10.1)
        const shifted = shiftClock(clock, 2)
        expect(shifted.isRunning()).toBe(false)
        expect(shifted.getRate()).toBe(1)
    })

    it('ignores a report within the tolerance', () => {
        clock.sample(10, true)
        pass(0.2)
        clock.sample(10.17, true)
        pass(1)
        expect(clock.get()).toBeCloseTo(11.2)
    })

    // A player that is `drift` seconds away from the clock, read five times a second like YouTube.
    const follow = (drift, seconds) => {
        clock.sample(10, true)
        pass(1)
        let real = 11 + drift
        let before = clock.get()
        const frames = Math.round(seconds * 60)
        for (let i = 0; i < frames; i++) {
            if (i % 12 === 0) clock.sample(real, true)
            pass(1 / 60)
            real += 1 / 60
            const step = clock.get() - before
            expect(step).toBeGreaterThan(0)
            expect(step).toBeLessThanOrEqual((1 + MAX_NUDGE) / 60 + 1e-9)
            before = clock.get()
        }
        return real - clock.get()
    }
    it.each([[0.3, 3], [-0.3, 4], [0.7, 5], [-0.7, 5], [1.4, 6], [-1.4, 7]])('meets a player %s s away with a change of speed, never a jump or a step back', (drift, seconds) => {
        expect(Math.abs(follow(drift, seconds))).toBeLessThan(0.08)
    })

    it('keeps a steady pace when the readings are late by a different amount each time', () => {
        const late = [0, 0.25, 0.1, 0.3, 0.05, 0.2, 0.35]
        clock.sample(10, true)
        let before = 10
        for (let i = 1; i <= 300; i++) {
            pass(1 / 60)
            if (i % 12 === 0) clock.sample(10 + i / 60 - late[(i / 12) % late.length], true)
            expect((clock.get() - before) * 60).toBeCloseTo(1, 1)
            before = clock.get()
        }
        expect(clock.get()).toBeCloseTo(15, 1)
    })

    it('stays where it is on a pause and on the way back, without overshooting', () => {
        clock.sample(10, true)
        pass(0.4)
        clock.sample(10.2, false) // the player stopped a little before
        expect(clock.get()).toBeCloseTo(10.4)
        pass(3)
        clock.sample(10.2, false)
        expect(clock.get()).toBeCloseTo(10.4)
        clock.sample(10.2, true)
        expect(clock.get()).toBeCloseTo(10.4)
        for (let i = 1; i <= 20; i++) { pass(0.2); clock.sample(10.2 + i * 0.2, true) }
        expect(Math.abs(clock.get() - 14.2)).toBeLessThan(0.05)
    })

    it('a paused player moved somewhere else is followed at once', () => {
        clock.sample(10, false)
        clock.sample(11, false)
        expect(clock.get()).toBe(11)
    })

    it('a short jump holds its new place while the player still reports the old one', () => {
        clock.sample(10, true)
        clock.set(11, { settle: true })
        pass(0.2)
        clock.sample(10.2, true)
        clock.sample(10.2, false) // buffering
        expect(clock.get()).toBe(11)
        clock.sample(11.05, true)
        pass(0.1)
        expect(clock.get()).toBeCloseTo(11.15)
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

describe('reading the player by polling', () => {
    it('skips a repeated number, and starts only once the song moves', () => {
        const read = createPollReader({ now: () => ms })
        expect(read(0, false)).toEqual({ time: 0, running: false })
        expect(read(0, true)).toEqual({ time: 0, running: false }) // "playing", but no sound yet
        pass(0.2)
        expect(read(0.1, true)).toEqual({ time: 0.1, running: true })
        pass(0.2)
        expect(read(0.1, true)).toBeNull()
        pass(0.2)
        expect(read(0.5, true)).toEqual({ time: 0.5, running: true })
    })

    it('a song that stands still while "playing" is stalled', () => {
        const read = createPollReader({ now: () => ms })
        read(1, true); pass(0.2); read(1.2, true)
        ms += STALL_MS
        expect(read(1.2, true)).toEqual({ time: 1.2, running: false })
        expect(read(1.2, false).running).toBe(false)
        expect(read(1.2, true).running).toBe(false)
        expect(read(1.3, true).running).toBe(true)
    })
})

describe('frames', () => {
    let frames
    beforeEach(() => {
        frames = []
        vi.stubGlobal('setTimeout', (fn) => { frames.push(fn); return frames.length })
        vi.stubGlobal('clearTimeout', () => { frames = [] })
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
        const Reader = () => { renders(useClockValue(clock, (time) => Math.floor(time * 5))); return null }
        render(<Reader />)
        act(() => clock.sample(0, true))
        renders.mockClear()
        for (let i = 0; i < 60; i++) act(tick)
        expect(renders.mock.calls.length).toBeGreaterThanOrEqual(4)
        expect(renders.mock.calls.length).toBeLessThanOrEqual(5)
    })
})
