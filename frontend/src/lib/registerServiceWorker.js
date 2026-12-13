// Register the service worker in production builds only, so local development never serves stale files.
export function registerServiceWorker({ isProd = import.meta.env.PROD, nav = typeof navigator !== 'undefined' ? navigator : undefined } = {}) {
    if (!isProd || !nav || !('serviceWorker' in nav)) return false
    window.addEventListener('load', () => {
        nav.serviceWorker.register('/sw.js').catch((error) => console.warn('Service worker registration failed', error))
    })
    return true
}
