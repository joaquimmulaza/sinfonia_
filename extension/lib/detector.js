// Decides when to notify. The browser is passed in (storage, search, notify, badge, retryLater),
// so the tests run this file without Chrome.
import { identify, matchCandidate, searchText, songUrl } from './track.js'
import { withDefaults } from './config.js'

export const ALERT_AGAIN_MS = 6 * 60 * 60 * 1000
export const LOOKUP_KEEP_MS = 6 * 60 * 60 * 1000
export const MAX_RETRIES = 3

const fresh = (entries, now, keep) =>
    Object.fromEntries(Object.entries(entries || {}).filter(([, entry]) => now - (entry.at ?? entry) < keep))

export function createDetector({ local, session, search, notify, badge, retryLater, now = Date.now }) {
    // Songs being looked up right now: two tabs with the same song ask once.
    const busy = new Set()

    const settings = async () => withDefaults(await local.get('settings'))
    const isOn = (config, site) => config.enabled && config.sites[site] !== false

    async function show(playing) {
        await session.set('nowPlaying', playing)
        await badge(playing?.status === 'ready')
    }

    async function stop(tabId) {
        const playing = await session.get('nowPlaying')
        if (playing && (tabId === undefined || playing.tabId === tabId)) await show(null)
    }

    async function hasLyrics(track) {
        const lookups = fresh(await session.get('lookups'), now(), LOOKUP_KEEP_MS)
        if (lookups[track.key]) return lookups[track.key].found
        const found = Boolean(matchCandidate(track, await search(searchText(track))))
        // Read again: another song may have been saved while this one was being looked up.
        await session.set('lookups', { ...fresh(await session.get('lookups'), now(), LOOKUP_KEEP_MS), [track.key]: { found, at: now() } })
        return found
    }

    async function playing(snapshot, { tabId, audible = false } = {}, tries = 0) {
        const { track, skip } = identify(snapshot)
        if (!track) {
            await stop(tabId)
            return skip
        }
        if (busy.has(track.key)) return 'busy'
        busy.add(track.key)
        try {
            if (!isOn(await settings(), track.site)) {
                await stop(tabId)
                return 'off'
            }
            // Some players don't say whether they are playing; the tab's sound does.
            if (snapshot.state !== 'playing' && !audible) {
                await stop(tabId)
                return 'silent'
            }
            const entry = { tabId, snapshot, track, url: songUrl(track), at: now() }
            const before = await session.get('nowPlaying')
            const known = before?.track?.key === track.key && ['ready', 'missing'].includes(before.status)
            await show({ ...entry, status: known ? before.status : 'checking' })

            let status
            try {
                status = (await hasLyrics(track)) ? 'ready' : 'missing'
            } catch {
                status = 'error'
            }
            const current = await session.get('nowPlaying')
            if (current?.track?.key !== track.key) return 'moved-on'
            await show({ ...entry, status, tries })
            if (status === 'error') {
                if (tries < MAX_RETRIES) await retryLater()
                return status
            }
            if (status === 'missing') return status

            // Settings may have changed during the lookup.
            const config = await settings()
            if (!isOn(config, track.site)) {
                await stop(tabId)
                return 'off'
            }
            if (config.quiet) return 'quiet'
            const alerts = fresh(await local.get('alerts'), now(), ALERT_AGAIN_MS)
            if (alerts[track.key]) return 'repeated'
            await local.set('alerts', { ...alerts, [track.key]: now() })
            await notify({ track, url: entry.url })
            return 'notified'
        } finally {
            busy.delete(track.key)
        }
    }

    async function retry() {
        const current = await session.get('nowPlaying')
        if (current?.status !== 'error') return null
        // It was playing when it failed, and it is still the current song.
        return playing({ ...current.snapshot, state: 'playing' }, { tabId: current.tabId }, (current.tries || 0) + 1)
    }

    async function settingsChanged() {
        const current = await session.get('nowPlaying')
        if (current && !isOn(await settings(), current.track.site)) await stop()
    }

    return { playing, stop, retry, settingsChanged }
}
