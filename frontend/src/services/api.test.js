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
