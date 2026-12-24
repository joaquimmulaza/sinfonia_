// An installed app on an iPhone is woken up far more often than it is opened, so it can run an old
// version for days. Each time it comes back it asks for a new one; when that takes over, the page
// reloads, but only while `canReload` says nothing would be lost (no song open, nothing typed).
let canReload = () => false
let updated = false
let reload = () => window.location.reload()

export function reloadIfUpdated() {
    if (!updated || !canReload()) return false
    updated = false
    reload()
    return true
}

export function setReloadGuard(guard) {
    canReload = guard
    reloadIfUpdated()
}

// Register the service worker in production builds only, so local development never serves stale files.
export function registerServiceWorker({ isProd = import.meta.env.PROD, nav = typeof navigator !== 'undefined' ? navigator : undefined, onReload } = {}) {
    if (!isProd || !nav || !('serviceWorker' in nav)) return false
    if (onReload) reload = onReload
    const workers = nav.serviceWorker
    // The first worker of all also "takes over", but the page it finds is already the newest.
    let known = Boolean(workers.controller)
    workers.addEventListener?.('controllerchange', () => {
        if (!known) { known = true; return }
        updated = true
        reloadIfUpdated()
    })
    window.addEventListener('load', () => {
        workers.register('/sw.js', { updateViaCache: 'none' })
            .then((registration) => {
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState !== 'visible' || reloadIfUpdated()) return
                    registration?.update?.()?.catch?.(() => { /* offline: next time */ })
                })
            })
            .catch((error) => console.warn('Service worker registration failed', error))
    })
    return true
}
