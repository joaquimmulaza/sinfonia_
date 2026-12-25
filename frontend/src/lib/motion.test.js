import { describe, it, expect } from 'vitest'
import { DURATION, EASE_OUT, enter } from './motion'

describe('motion tokens', () => {
    it('keeps everything a person does often under 300 ms', () => {
        for (const k of ['press', 'exit', 'enter', 'level']) expect(DURATION[k]).toBeLessThan(0.3)
        expect(DURATION.exit).toBeLessThan(DURATION.enter)
    })
    it('enters with a fade only when motion is reduced', () => {
        expect(enter(true).initial).toEqual({ opacity: 0 })
        expect(enter(false).initial).toEqual({ opacity: 0, y: 8 })
        expect(enter(false).animate.transition.ease).toBe(EASE_OUT)
    })
})
