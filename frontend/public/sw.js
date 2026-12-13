// Sinfonia service worker: keeps the app shell available offline.
// API calls go to another origin and are never cached here.
const VERSION = 'v1'
const SHELL_CACHE = `sinfonia-shell-${VERSION}`
const ASSET_CACHE = `sinfonia-assets-${VERSION}`
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png']

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => ![SHELL_CACHE, ASSET_CACHE].includes(k)).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    )
})

self.addEventListener('fetch', (event) => {
    const { request } = event
    if (request.method !== 'GET') return
    const url = new URL(request.url)
    if (url.origin !== self.location.origin) return

    // Pages: network first, so a new deploy shows up; the cached shell when offline.
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    const copy = response.clone()
                    caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy))
                    return response
                })
                .catch(() => caches.match('/'))
        )
        return
    }

    // Built assets have a content hash in their name, so cache first is safe.
    if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
        event.respondWith(
            caches.match(request).then((cached) => cached || fetch(request).then((response) => {
                if (response.ok) {
                    const copy = response.clone()
                    caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy))
                }
                return response
            }))
        )
    }
})
