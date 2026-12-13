import { describe, it, expect, vi, afterEach } from 'vitest';
import { analyzeMusic } from './api';

const okResponse = () => ({ ok: true, json: async () => ({ lyrics: [] }) });

describe('analyzeMusic', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it('uses VITE_API_URL as the API base when set', async () => {
        vi.stubEnv('VITE_API_URL', 'https://api.sinfonia.test');
        const fetchMock = vi.fn().mockResolvedValue(okResponse());
        vi.stubGlobal('fetch', fetchMock);

        await analyzeMusic({ file: new Blob(['x']), language: 'Portuguese' });

        expect(fetchMock.mock.calls[0][0]).toBe('https://api.sinfonia.test/api/analyze');
    });

    it('ignores a trailing slash in VITE_API_URL', async () => {
        vi.stubEnv('VITE_API_URL', 'https://api.sinfonia.test/');
        const fetchMock = vi.fn().mockResolvedValue(okResponse());
        vi.stubGlobal('fetch', fetchMock);

        await analyzeMusic({ file: new Blob(['x']), language: 'Portuguese' });

        expect(fetchMock.mock.calls[0][0]).toBe('https://api.sinfonia.test/api/analyze');
    });

    it('falls back to the local backend when VITE_API_URL is not set', async () => {
        vi.stubEnv('VITE_API_URL', '');
        const fetchMock = vi.fn().mockResolvedValue(okResponse());
        vi.stubGlobal('fetch', fetchMock);

        await analyzeMusic({ file: new Blob(['x']), language: 'Portuguese' });

        expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/analyze');
    });
});

describe('new endpoints', () => {
    const okJson = (body) => ({ ok: true, json: async () => body });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it('searchSongs encodes the query', async () => {
        vi.stubEnv('VITE_API_URL', 'https://api.test');
        const fetchMock = vi.fn().mockResolvedValue(okJson({ candidates: [] }));
        vi.stubGlobal('fetch', fetchMock);
        const { searchSongs } = await import('./api');

        await searchSongs(' queen & bowie ');

        expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/api/search?q=queen%20%26%20bowie');
    });

    it('resolveLink and analyzeLyrics post JSON', async () => {
        vi.stubEnv('VITE_API_URL', 'https://api.test');
        const fetchMock = vi.fn().mockResolvedValue(okJson({}));
        vi.stubGlobal('fetch', fetchMock);
        const { resolveLink, analyzeLyrics } = await import('./api');

        await resolveLink(' https://youtu.be/x ');
        await analyzeLyrics({ trackId: 42, language: { id: 'pt', name: 'Portuguese' } });

        expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/api/resolve-link');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ url: 'https://youtu.be/x' });
        expect(fetchMock.mock.calls[1][0]).toBe('https://api.test/api/lyrics/analyze');
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ track_id: 42, target_language: 'Portuguese' });
    });

    it('identifySong sends the clip as a file', async () => {
        const fetchMock = vi.fn().mockResolvedValue(okJson({}));
        vi.stubGlobal('fetch', fetchMock);
        const { identifySong } = await import('./api');

        await identifySong(new Blob(['wav'], { type: 'audio/wav' }));

        const body = fetchMock.mock.calls[0][1].body;
        expect(body.get('file').name).toBe('clip.wav');
    });

    it('surfaces the server detail on errors', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 422, statusText: 'Unprocessable', json: async () => ({ detail: 'Unsupported language.' }) }));
        const { searchSongs } = await import('./api');
        await expect(searchSongs('x y')).rejects.toThrow('Unsupported language.');
    });

    it('gives a readable message when the server cannot be reached', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
        const { searchSongs } = await import('./api');
        await expect(searchSongs('x y')).rejects.toThrow(/servidor|offline/);
    });
});
