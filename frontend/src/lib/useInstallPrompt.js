import { useCallback, useEffect, useState } from 'react'

const isStandalone = () =>
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)')?.matches) ||
    (typeof navigator !== 'undefined' && navigator.standalone === true)

export const isIos = (ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') =>
    /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)

// Android and desktop Chrome/Edge fire beforeinstallprompt; iPhone needs Share > Add to Home Screen.
export function useInstallPrompt() {
    const [deferred, setDeferred] = useState(null)
    const [installed, setInstalled] = useState(isStandalone)

    useEffect(() => {
        const onPrompt = (e) => {
            e.preventDefault()
            setDeferred(e)
        }
        const onInstalled = () => {
            setInstalled(true)
            setDeferred(null)
        }
        window.addEventListener('beforeinstallprompt', onPrompt)
        window.addEventListener('appinstalled', onInstalled)
        return () => {
            window.removeEventListener('beforeinstallprompt', onPrompt)
            window.removeEventListener('appinstalled', onInstalled)
        }
    }, [])

    const install = useCallback(async () => {
        if (!deferred) return false
        deferred.prompt()
        const choice = await deferred.userChoice.catch(() => null)
        setDeferred(null)
        return choice?.outcome === 'accepted'
    }, [deferred])

    return {
        canInstall: !installed && Boolean(deferred),
        showIosHint: !installed && !deferred && isIos(),
        install,
    }
}
