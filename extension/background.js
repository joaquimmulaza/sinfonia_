import { API_URL, APP_URL, SITES } from './lib/config.js'
import { createDetector } from './lib/detector.js'

const RETRY_ALARM = 'retry-lookup'
const LOOKUP_TIMEOUT_MS = 15_000
const SITE_PATTERNS = chrome.runtime.getManifest().content_scripts[0].matches

const area = (storage) => ({
    get: async (key) => (await storage.get(key))[key],
    set: (key, value) => storage.set({ [key]: value }),
})
const session = area(chrome.storage.session)

async function search(query) {
    const response = await fetch(`${API_URL}/api/search?q=${encodeURIComponent(query)}`, {
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
        credentials: 'omit',
    })
    if (!response.ok) throw new Error(`search ${response.status}`)
    return (await response.json()).candidates || []
}

async function notify({ track, url }) {
    const previous = await session.get('notification')
    if (previous) chrome.notifications.clear(previous.id)
    const id = `sinfonia-${Date.now()}`
    await session.set('notification', { id, url })
    await chrome.notifications.create(id, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
        title: 'Letra + significado no Sinfonia',
        message: `${track.artist} - ${track.title}`,
        contextMessage: `A tocar no ${SITES[track.site]}`,
        buttons: [{ title: 'Ver letra + significado' }],
    })
}

async function badge(ready) {
    await chrome.action.setBadgeBackgroundColor({ color: '#FFE45C' })
    await chrome.action.setBadgeTextColor({ color: '#101233' })
    await chrome.action.setBadgeText({ text: ready ? '♪' : '' })
}

const detector = createDetector({
    local: area(chrome.storage.local),
    session,
    search,
    notify,
    badge,
    retryLater: () => chrome.alarms.create(RETRY_ALARM, { delayInMinutes: 1 }),
})

const askTab = (tabId) => chrome.tabs.sendMessage(tabId, { type: 'report' }).catch(() => { /* no player in this tab */ })

async function askAllTabs() {
    for (const tab of await chrome.tabs.query({ url: SITE_PATTERNS })) askTab(tab.id)
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return undefined
    if (message?.type === 'playing' && sender.tab) {
        chrome.tabs.get(sender.tab.id)
            .then((tab) => detector.playing(message.snapshot, { tabId: tab.id, audible: tab.audible }))
            .then((status) => reply({ status }), (error) => {
                console.warn('Sinfonia:', error)
                reply({ status: 'failed' })
            })
        return true
    }
    if (message?.type === 'stopped' && sender.tab) detector.stop(sender.tab.id)
    if (message?.type === 'test-notification') {
        notify({ track: { site: 'youtube', artist: 'Adele', title: 'Hello' }, url: `${APP_URL}/?q=Adele%20Hello` })
    }
    return undefined
})

chrome.tabs.onRemoved.addListener((tabId) => { detector.stop(tabId) })

// Apple Music plays without telling the page its state, so the tab's sound says when it starts and stops.
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
    if (change.audible === true) askTab(tabId)
    if (change.audible === false) {
        const current = await session.get('nowPlaying')
        if (current?.tabId === tabId && current.snapshot.state === 'unknown') detector.stop(tabId)
    }
})

chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === RETRY_ALARM) detector.retry() })

chrome.storage.onChanged.addListener(async (changes, areaName) => {
    if (areaName !== 'local' || !changes.settings) return
    await detector.settingsChanged()
    askAllTabs()
})

async function openFrom(id) {
    const last = await session.get('notification')
    chrome.notifications.clear(id)
    await chrome.tabs.create({ url: last?.id === id ? last.url : APP_URL })
}
chrome.notifications.onClicked.addListener(openFrom)
chrome.notifications.onButtonClicked.addListener(openFrom)

// Tabs that were already open when the extension is installed or updated don't get the content script by themselves.
chrome.runtime.onInstalled.addListener(async () => {
    for (const tab of await chrome.tabs.query({ url: SITE_PATTERNS })) {
        chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => { /* discarded tab */ })
    }
})
