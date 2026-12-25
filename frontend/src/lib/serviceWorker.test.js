import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const SOURCE = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8')

// The real sw.js, run with stand-ins for what the browser gives it.
function boot({ fetch = vi.fn(), existing = [] } = {}) {
    const stores = new Map(existing.map((name) => [name, new Map()]))
    const open = async (name) => {
        if (!stores.has(name)) stores.set(name, new Map())
        const store = stores.get(name)
        return { addAll: vi.fn(async (list) => list.forEach((r) => store.set(r.url, r))), put: async (key, value) => { store.set(key.url || key, value) } }
    }
    const caches = {
        open, keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name),
        match: async (key) => { for (const s of stores.values()) if (s.has(key.url || key)) return s.get(key.url || key); return undefined },
    }
    const handlers = {}
    const self = {
        location: { origin: 'https://app.test' }, skipWaiting: vi.fn(), clients: { claim: vi.fn() },
        addEventListener: (name, fn) => { handlers[name] = fn },
    }
    class Request { constructor(url, init) { this.url = url; Object.assign(this, init) } }
    new Function('self', 'caches', 'fetch', 'Request', SOURCE)(self, caches, fetch, Request)
    const fire = async (name, event = {}) => {
        const waits = []
        let answer
        handlers[name]({ ...event, waitUntil: (p) => waits.push(p), respondWith: (p) => { answer = p } })
        const result = await answer
        await Promise.all(waits)
        return result
    }
    return { self, stores, fire }
}
const html = (body, over = {}) => ({ ok: true, redirected: false, headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }), clone: () => body, body, ...over })
const visit = { request: { method: 'GET', mode: 'navigate', url: 'https://app.test/' } }

describe('sw.js', () => {
    it('is v9, takes over at once and drops the caches of older versions', async () => {
        expect(SOURCE).toMatch(/const VERSION = 'v9'/)
        const { self, stores, fire } = boot({ existing: ['sinfonia-shell-v8', 'sinfonia-assets-v8'] })
        await fire('install')
        expect(self.skipWaiting).toHaveBeenCalled()
        await fire('activate')
        expect(self.clients.claim).toHaveBeenCalled()
        expect([...stores.keys()]).toEqual(['sinfonia-shell-v9'])
    })

    it('does not store /d/ or /api/og as the home shell', async () => {
        const fetch = vi.fn().mockResolvedValue(html('challenge'))
        const { stores, fire } = boot({ fetch })
        await fire('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://app.test/d/abc' } })
        await fire('fetch', { request: { method: 'GET', url: 'https://app.test/api/og?d=abc' } })
        expect(stores.get('sinfonia-shell-v9')?.has('/') || false).toBe(false)
        expect(fetch).toHaveBeenCalled()
    })

    it('takes pages from the network, past the browser cache, and from the cached shell when offline', async () => {
        const fetch = vi.fn().mockResolvedValueOnce(html('new'))
        const { fire } = boot({ fetch })
        expect((await fire('fetch', visit)).body).toBe('new')
        expect(fetch).toHaveBeenCalledWith(visit.request, { cache: 'no-cache' })
        fetch.mockRejectedValueOnce(new Error('offline'))
        expect(await fire('fetch', visit)).toBe('new')
    })

    it('an error page never replaces the shell', async () => {
        const fetch = vi.fn().mockResolvedValueOnce(html('good')).mockResolvedValueOnce(html('broken', { ok: false }))
        const { fire } = boot({ fetch })
        await fire('fetch', visit)
        await fire('fetch', visit)
        fetch.mockRejectedValueOnce(new Error('offline'))
        expect(await fire('fetch', visit)).toBe('good')
    })
})
