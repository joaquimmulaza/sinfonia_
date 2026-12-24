import { describe, it, expect, beforeEach, vi } from 'vitest';
import { parseTime, activeIndexAt } from './time';
import { encodeWav, pickClipWindow, CLIP_SECONDS } from './audioClip';
import { saveAnalysis, listAnalyses, getAnalysis, removeAnalysis, MAX_ENTRIES } from './history';
import { registerServiceWorker } from './registerServiceWorker';

describe('parseTime', () => {
    it.each([
        ['0:45', 45], ['1:23.45', 83.45], ['1:02:03', 3723], ['12', 12],
    ])('%s -> %s', (input, expected) => {
        expect(parseTime(input)).toBeCloseTo(expected);
    });

    it.each(['', '  ', null, undefined, 'abc', '1:xx'])('invalid %s -> null', (input) => {
        expect(parseTime(input)).toBeNull();
    });
});

describe('activeIndexAt', () => {
    it('finds the last line that has started', () => {
        expect(activeIndexAt([0, 5, 10], 7)).toBe(1);
        expect(activeIndexAt([2, 5], 1)).toBe(-1);
        expect(activeIndexAt([null, null], 30)).toBe(-1);
    });
});

describe('pickClipWindow', () => {
    it('uses the whole song when it is short', () => {
        expect(pickClipWindow(20)).toEqual({ start: 0, length: 20 });
    });
    it('skips the intro of a long song', () => {
        const { start, length } = pickClipWindow(240);
        expect(start).toBe(45);
        expect(length).toBe(CLIP_SECONDS);
    });
    it('starts at 0 for a medium song', () => {
        expect(pickClipWindow(60)).toEqual({ start: 0, length: CLIP_SECONDS });
    });
    it('handles bad durations', () => {
        expect(pickClipWindow(NaN)).toEqual({ start: 0, length: 0 });
    });
});

describe('encodeWav', () => {
    it('writes a valid 16-bit mono header and clamps samples', async () => {
        const blob = encodeWav(new Float32Array([0, 1, -1, 2]), 16000);
        expect(blob.type).toBe('audio/wav');
        expect(blob.size).toBe(44 + 8);
        const view = new DataView(await blob.arrayBuffer());
        const text = (o, n) => String.fromCharCode(...Array.from({ length: n }, (_, i) => view.getUint8(o + i)));
        expect(text(0, 4)).toBe('RIFF');
        expect(text(8, 4)).toBe('WAVE');
        expect(view.getUint16(22, true)).toBe(1);
        expect(view.getUint32(24, true)).toBe(16000);
        expect(view.getInt16(46, true)).toBe(32767);
        expect(view.getInt16(48, true)).toBe(-32768);
        expect(view.getInt16(50, true)).toBe(32767);
    });

    it('keeps a 30 s clip well under the 4 MB upload limit', () => {
        expect(44 + 30 * 16000 * 2).toBeLessThan(4 * 1024 * 1024);
    });
});

describe('history', () => {
    beforeEach(() => localStorage.clear());

    it('saves, lists without data, reopens and removes', () => {
        const saved = saveAnalysis({ title: 'Song', artist: 'Artist', language: 'Portuguese', data: { lyrics: [1] } });
        expect(listAnalyses()).toEqual([{ id: saved.id, title: 'Song', artist: 'Artist', language: 'Portuguese', savedAt: saved.savedAt }]);
        expect(getAnalysis(saved.id).data).toEqual({ lyrics: [1] });
        removeAnalysis(saved.id);
        expect(listAnalyses()).toEqual([]);
    });

    it('replaces the same song and language instead of duplicating it', () => {
        saveAnalysis({ title: 'Song', artist: 'A', language: 'English', data: { v: 1 } });
        saveAnalysis({ title: 'song', artist: 'a', language: 'English', data: { v: 2 } });
        expect(listAnalyses()).toHaveLength(1);
    });

    it(`keeps at most ${MAX_ENTRIES} entries`, () => {
        for (let i = 0; i < MAX_ENTRIES + 5; i++) saveAnalysis({ title: `S${i}`, artist: '', language: 'English', data: {} });
        expect(listAnalyses()).toHaveLength(MAX_ENTRIES);
        expect(listAnalyses()[0].title).toBe(`S${MAX_ENTRIES + 4}`);
    });

    it('survives corrupted storage', () => {
        localStorage.setItem('sinfonia:history:v1', '{not json');
        expect(listAnalyses()).toEqual([]);
    });
});

describe('registerServiceWorker', () => {
    it('does nothing outside production', () => {
        expect(registerServiceWorker({ isProd: false, nav: { serviceWorker: {} } })).toBe(false);
    });
    it('does nothing when the browser has no service workers', () => {
        expect(registerServiceWorker({ isProd: true, nav: {} })).toBe(false);
    });
    it('registers /sw.js on load in production', () => {
        const register = vi.fn().mockResolvedValue({});
        expect(registerServiceWorker({ isProd: true, nav: { serviceWorker: { register } } })).toBe(true);
        window.dispatchEvent(new Event('load'));
        expect(register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });
    });

    // A page with a service worker in charge, and what happens around it.
    async function page({ controller = {} } = {}) {
        vi.resetModules();
        const lib = await import('./registerServiceWorker');
        const workers = Object.assign(new EventTarget(), { controller });
        const update = vi.fn().mockResolvedValue();
        workers.register = vi.fn().mockResolvedValue({ update });
        const reload = vi.fn();
        lib.registerServiceWorker({ isProd: true, nav: { serviceWorker: workers }, onReload: reload });
        window.dispatchEvent(new Event('load'));
        await Promise.resolve();
        return { ...lib, update, reload, takeOver: () => workers.dispatchEvent(new Event('controllerchange')) };
    }

    it('asks for a new version each time the app comes back', async () => {
        const { update } = await page();
        document.dispatchEvent(new Event('visibilitychange'));
        expect(update).toHaveBeenCalledTimes(1);
    });
    it('reloads for a new version only when nothing would be lost', async () => {
        const { reload, takeOver, setReloadGuard } = await page();
        let free = false;
        setReloadGuard(() => free);
        takeOver();
        expect(reload).not.toHaveBeenCalled();
        free = true;
        document.dispatchEvent(new Event('visibilitychange'));
        expect(reload).toHaveBeenCalledTimes(1);
    });
    it('does not reload on the first visit', async () => {
        const { reload, takeOver, setReloadGuard } = await page({ controller: null });
        setReloadGuard(() => true);
        takeOver();
        expect(reload).not.toHaveBeenCalled();
        takeOver();
        expect(reload).toHaveBeenCalledTimes(1);
    });
});
