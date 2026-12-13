import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { splitByExpressions, groupByLine } from './expressions';
import { useSyncClock } from './useSyncClock';

describe('splitByExpressions', () => {
    it('marks each expression once, case-insensitively, keeping the original text', () => {
        const parts = splitByExpressions('Easy come, easy go, little high, little low', [
            { phrase: 'easy come, easy go', explanation: 'a' },
            { phrase: 'Little low', explanation: 'b' },
        ]);
        expect(parts.map((p) => [p.text, !!p.expression])).toEqual([
            ['Easy come, easy go', true],
            [', little high, ', false],
            ['little low', true],
        ]);
    });

    it('skips overlaps and missing phrases', () => {
        const parts = splitByExpressions('spill the beans', [
            { phrase: 'spill the beans' }, { phrase: 'the beans' }, { phrase: 'nope' }, { phrase: '' },
        ]);
        expect(parts).toHaveLength(1);
        expect(parts[0].expression.phrase).toBe('spill the beans');
    });

    it('returns the plain line when there are no expressions', () => {
        expect(splitByExpressions('hello', [])).toEqual([{ text: 'hello' }]);
    });
});

describe('groupByLine', () => {
    it('groups by line index', () => {
        const map = groupByLine([{ line_index: 2, phrase: 'a' }, { line_index: 2, phrase: 'b' }, { line_index: 0, phrase: 'c' }]);
        expect(map.get(2).map((e) => e.phrase)).toEqual(['a', 'b']);
        expect(map.get(1)).toBeUndefined();
    });
});

describe('useSyncClock', () => {
    it('plays, pauses, nudges and resets', () => {
        vi.useFakeTimers();
        let now = 0;
        const { result } = renderHook(() => useSyncClock({ tickMs: 100, now: () => now }));

        act(() => result.current.play());
        now = 2000;
        act(() => vi.advanceTimersByTime(100));
        expect(result.current.time).toBeCloseTo(2);

        act(() => result.current.nudge(0.5));
        expect(result.current.time).toBeCloseTo(2.5);
        now = 3000;
        act(() => vi.advanceTimersByTime(100));
        expect(result.current.time).toBeCloseTo(3.5);

        act(() => result.current.pause());
        now = 9000;
        act(() => vi.advanceTimersByTime(500));
        expect(result.current.time).toBeCloseTo(3.5);

        act(() => result.current.nudge(-10));
        expect(result.current.time).toBe(0);

        act(() => result.current.reset());
        expect(result.current.playing).toBe(false);
        vi.useRealTimers();
    });
});

describe('isIos', async () => {
    const { isIos } = await import('./useInstallPrompt');
    it('detects iPhone and not Android', () => {
        expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(true);
        expect(isIos('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe(false);
    });
});
