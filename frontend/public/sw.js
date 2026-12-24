// Sinfonia service worker: keeps the app shell available offline.
// API calls go to another origin and are never cached here.
// The build adds its own hash to this (see vite.config.js), so every deploy is a new service worker and
// an open app hears about it (src/lib/registerServiceWorker.js).
const VERSION = 'v9'
const SHELL_CACHE = `sinfonia-shell-${VERSION}`
const ASSET_CACHE = `sinfonia-assets-${VERSION}`
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png']

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => ![SHELL_CACHE, ASSET_CACHE].includes(k)).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    )
})

self.addEventListener('push', (event) => {
    let data
    try {
        data = event.data ? event.data.json() : {}
    } catch {
        data = {}
    }
    const title = data.title || 'Sinfonia'
    const options = {
        body: data.body || '',
        icon: data.icon || '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: data.tag || 'sinfonia-now-playing',
        data: { url: data.url || '/' },
    }
    event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const target = event.notification.data?.url || '/'
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if ('focus' in client) {
                    client.focus()
                    if ('navigate' in client) {
                        return client.navigate(target)
                    }
                    return client
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(target)
            }
            return undefined
        })
    )
})

self.addEventListener('fetch', (event) => {
    const { request } = event
    if (request.method !== 'GET') return
    const url = new URL(request.url)
    if (url.origin !== self.location.origin) return
    // Challenge links and OG images are their own documents: never store them as the home shell.
    if (url.pathname.startsWith('/d/') || url.pathname.startsWith('/api/')) {
        event.respondWith(fetch(request).catch(() => caches.match('/')))
        return
    }

    // Pages: network first and never from the browser's own cache, so a new deploy shows up; the cached
    // shell when offline. Only a good page replaces the shell.
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request, { cache: 'no-cache' })
                .then((response) => {
                    if (url.pathname === '/' && response.ok && !response.redirected && (response.headers.get('content-type') || '').includes('text/html')) {
                        const copy = response.clone()
                        event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy)))
                    }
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