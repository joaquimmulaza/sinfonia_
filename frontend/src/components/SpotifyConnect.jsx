import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
    disconnectSpotify,
    getSpotifyAuthUrl,
    getSpotifyConfig,
    getSpotifyNowPlaying,
    subscribePush,
    unsubscribePush,
} from '@/services/api'
import { languages } from '@/lib/songInput'

const STORAGE_KEY = 'sinfonia:spotify:v1'
const POLL_MS = 15_000

function loadStored() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (parsed?.connectionId) return parsed
    } catch { /* ignore */ }
    return null
}

function saveStored(connectionId, language) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ connectionId, language }))
}

function clearStored() {
    localStorage.removeItem(STORAGE_KEY)
}

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    const raw = atob(base64)
    const arr = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i)
    return arr
}

// On the home screen (onlyConnected) it shows the song playing on Spotify; the detection sheet offers the connection.
export default function SpotifyConnect({ language, onOpenTrack, onStatusMessage, onDisconnected, onlyConnected = false, unavailable = null }) {
    const [configured, setConfigured] = useState(null) // null while asking the server
    const [pushReady, setPushReady] = useState(false)
    const [vapidKey, setVapidKey] = useState(null)
    const [connectionId, setConnectionId] = useState(() => loadStored()?.connectionId || null)
    const [nowPlaying, setNowPlaying] = useState(null)
    const [pushEnabled, setPushEnabled] = useState(false)
    const [busy, setBusy] = useState(false)
    const pollRef = useRef(null)

    const langName = language?.name || language || loadStored()?.language || 'Portuguese'

    useEffect(() => {
        getSpotifyConfig()
            .then((cfg) => {
                setConfigured(!!cfg.spotify_configured)
                setPushReady(!!cfg.push_configured)
                setVapidKey(cfg.vapid_public_key || null)
            })
            .catch(() => setConfigured(false))
    }, [])

    const refreshNowPlaying = useCallback(async () => {
        if (!connectionId || document.visibilityState !== 'visible') return
        try {
            const data = await getSpotifyNowPlaying(connectionId)
            setNowPlaying(data.playing ? data : null)
        } catch {
            setNowPlaying(null)
        }
    }, [connectionId])

    useEffect(() => {
        if (!connectionId) return undefined
        refreshNowPlaying()
        pollRef.current = setInterval(refreshNowPlaying, POLL_MS)
        const onVis = () => {
            if (document.visibilityState === 'visible') refreshNowPlaying()
        }
        document.addEventListener('visibilitychange', onVis)
        return () => {
            clearInterval(pollRef.current)
            document.removeEventListener('visibilitychange', onVis)
        }
    }, [connectionId, refreshNowPlaying])

    const connect = async () => {
        setBusy(true)
        try {
            const { url } = await getSpotifyAuthUrl(langName)
            window.location.href = url
        } catch {
            onStatusMessage?.('Não foi possível abrir o Spotify agora. Tenta outra vez.')
        } finally {
            setBusy(false)
        }
    }

    const disconnect = async () => {
        setBusy(true)
        try {
            if (connectionId) await disconnectSpotify(connectionId)
        } catch { /* ignore */ }
        clearStored()
        setConnectionId(null)
        setNowPlaying(null)
        setPushEnabled(false)
        setBusy(false)
        onStatusMessage?.('Spotify desligado.')
        onDisconnected?.()
    }

    const enablePush = async () => {
        if (!connectionId || !pushReady || !vapidKey) return
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            onStatusMessage?.('Este browser não suporta notificações push.')
            return
        }
        const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent)
        const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone
        if (isIos && !standalone) {
            onStatusMessage?.('No iPhone, instala o Sinfonia no ecrã inicial para receberes notificações.')
            return
        }
        setBusy(true)
        try {
            const reg = await navigator.serviceWorker.ready
            let sub = await reg.pushManager.getSubscription()
            if (!sub) {
                sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(vapidKey),
                })
            }
            const json = sub.toJSON()
            await subscribePush({
                connectionId,
                endpoint: json.endpoint,
                keys: json.keys,
                language: langName,
            })
            setPushEnabled(true)
            onStatusMessage?.('Notificações ativas — avisamos quando mudares de música.')
        } catch (err) {
            console.warn(err)
            onStatusMessage?.('Não foi possível ativar notificações. Verifica as permissões do browser.')
        } finally {
            setBusy(false)
        }
    }

    const disablePush = async () => {
        if (!connectionId) return
        setBusy(true)
        try {
            const reg = await navigator.serviceWorker.ready
            const sub = await reg.pushManager.getSubscription()
            await unsubscribePush({ connectionId, endpoint: sub?.endpoint })
            if (sub) await sub.unsubscribe()
            setPushEnabled(false)
        } catch { /* ignore */ }
        setBusy(false)
    }

    const openLyrics = () => {
        if (!nowPlaying) return
        if (nowPlaying.lrclib_id && onOpenTrack) {
            onOpenTrack({
                id: nowPlaying.lrclib_id,
                title: nowPlaying.title,
                artist: nowPlaying.artist,
                duration: nowPlaying.duration_ms ? nowPlaying.duration_ms / 1000 : undefined,
            })
            return
        }
        const q = `${nowPlaying.artist || ''} ${nowPlaying.title || ''}`.trim()
        if (q && onOpenTrack) {
            onOpenTrack({ searchQuery: q })
        }
    }

    if (configured === false) return unavailable
    if (!configured || (onlyConnected && !connectionId)) return null

    if (!connectionId) {
        return (
            <div className="mx-auto mt-3 flex w-full max-w-md flex-col gap-2 rounded-voice bg-card px-4 py-3">
                <p className="text-sm text-muted-foreground">Detetar o que ouves no Spotify</p>
                <button type="button" disabled={busy} onClick={connect}
                    className="pressable min-h-[44px] rounded-full bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">
                    Ligar Spotify
                </button>
            </div>
        )
    }

    return (
        <div className="mx-auto mt-3 flex w-full max-w-md flex-col gap-2 rounded-voice bg-card p-4">
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-tongue">A tocar agora no Spotify</p>
                <button type="button" disabled={busy} onClick={disconnect}
                    className="text-xs text-muted-foreground underline-offset-2 hover:underline">
                    Desligar
                </button>
            </div>
            {nowPlaying ? (
                <div className="flex items-center gap-3">
                    {nowPlaying.album_art ? (
                        <img src={nowPlaying.album_art} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover" />
                    ) : (
                        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-md bg-background text-muted-foreground text-xs">♪</span>
                    )}
                    <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{nowPlaying.title}</p>
                        <p className="truncate text-sm text-muted-foreground">{nowPlaying.artist}</p>
                    </div>
                    <button type="button" onClick={openLyrics}
                        className="pressable min-h-[44px] shrink-0 rounded-full bg-under px-3 py-2 text-xs font-semibold text-background">
                        Abrir letra + significado
                    </button>
                </div>
            ) : (
                <p className="text-sm text-muted-foreground">Nada a tocar no Spotify neste momento.</p>
            )}
            {pushReady && (
                <div className="pt-1">
                    {pushEnabled ? (
                        <button type="button" disabled={busy} onClick={disablePush}
                            className="text-xs text-muted-foreground underline-offset-2 hover:underline">
                            Desativar notificações
                        </button>
                    ) : (
                        <button type="button" disabled={busy} onClick={enablePush}
                            className="pressable min-h-[44px] w-full rounded-full border border-border text-sm font-medium">
                            Ativar notificações
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}

export function persistSpotifyConnection(connectionId, language) {
    saveStored(connectionId, language?.name || language || languages[1].name)
    return loadStored()
}

export function readSpotifyConnectionId() {
    return loadStored()?.connectionId || null
}