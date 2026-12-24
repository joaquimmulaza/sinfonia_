import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALERT_AGAIN_MS, MAX_RETRIES, createDetector } from '../lib/detector.js'

const song = (title, artist = 'Adele', site = 'spotify') => ({ site, title, artist, state: 'playing' })
const TAB = { tabId: 1 }

function setup({ settings, search } = {}) {
    const store = (data) => ({ data, get: async (k) => data[k], set: async (k, v) => { data[k] = v } })
    const env = { local: store({ settings }), session: store({}), notes: [], badge: false, searches: [], retries: 0, time: 1_000_000_000 }
    env.detector = createDetector({
        local: env.local,
        session: env.session,
        search: async (q) => {
            env.searches.push(q)
            if (search) return search(q)
            return [{ artist: 'Adele', title: 'Hello' }, { artist: 'Adele', title: 'Skyfall' }]
        },
        notify: async (note) => { env.notes.push(note) },
        badge: async (on) => { env.badge = on },
        retryLater: async () => { env.retries += 1 },
        now: () => env.time,
    })
    return env
}

test('notifies once per song, also after a pause, on another site and in another tab', async () => {
    const env = setup()
    assert.equal(await env.detector.playing(song('Hello'), TAB), 'notified')
    assert.equal(await env.detector.playing(song('Hello'), TAB), 'repeated')
    await env.detector.stop(1)
    assert.equal(await env.detector.playing(song('Hello'), TAB), 'repeated')
    assert.equal(await env.detector.playing({ ...song('Adele - Hello (Official Video)', 'AdeleVEVO', 'youtube') }, { tabId: 2 }), 'repeated')
    assert.equal(env.notes.length, 1)
    assert.equal(env.searches.length, 1)
    assert.equal(env.notes[0].url, 'https://sinfonia-six.vercel.app/?q=Adele%20Hello')
})

test('A, B, A does not announce A again, until hours later', async () => {
    const env = setup()
    await env.detector.playing(song('Hello'), TAB)
    assert.equal(await env.detector.playing(song('Skyfall'), TAB), 'notified')
    assert.equal(await env.detector.playing(song('Hello'), TAB), 'repeated')
    env.time += ALERT_AGAIN_MS + 1
    assert.equal(await env.detector.playing(song('Hello'), TAB), 'notified')
})

test('two tabs starting the same song at once give one notification', async () => {
    const env = setup()
    const answers = await Promise.all([env.detector.playing(song('Hello'), TAB), env.detector.playing(song('Hello'), { tabId: 2 })])
    assert.deepEqual(answers.sort(), ['busy', 'notified'])
    assert.equal(env.notes.length, 1)
})

test('songs without lyrics are not announced', async () => {
    const env = setup({ search: () => [{ artist: 'Lionel Richie', title: 'Hello' }] })
    assert.equal(await env.detector.playing(song('Hello'), TAB), 'missing')
    assert.equal(env.notes.length, 0)
    assert.equal(env.badge, false)
})

test('off, site off and quiet mode', async () => {
    const off = setup({ settings: { enabled: false } })
    assert.equal(await off.detector.playing(song('Hello'), TAB), 'off')
    const site = setup({ settings: { sites: { spotify: false } } })
    assert.equal(await site.detector.playing(song('Hello'), TAB), 'off')
    assert.equal(await site.detector.playing(song('Hello', 'Adele', 'apple'), TAB), 'notified')
    assert.equal(off.searches.length, 0)
    const quiet = setup({ settings: { quiet: true } })
    assert.equal(await quiet.detector.playing(song('Hello'), TAB), 'quiet')
    assert.equal(quiet.notes.length, 0)
    assert.equal(quiet.badge, true)
})

test('turning a site off clears what it was playing', async () => {
    const env = setup()
    await env.detector.playing(song('Hello'), TAB)
    env.local.data.settings = { sites: { spotify: false } }
    await env.detector.settingsChanged()
    assert.equal(env.session.data.nowPlaying, null)
    assert.equal(env.badge, false)
})

test('a player that does not say its state counts only when the tab has sound', async () => {
    const env = setup()
    const apple = { ...song('Hello', 'Adele', 'apple'), state: 'unknown' }
    assert.equal(await env.detector.playing(apple, { tabId: 1, audible: false }), 'silent')
    assert.equal(await env.detector.playing(apple, { tabId: 1, audible: true }), 'notified')
})

test('skipping to another song during the lookup announces only the new one', async () => {
    let release
    const env = setup({
        search: (q) => (q.includes('Hello') ? new Promise((r) => { release = () => r([{ artist: 'Adele', title: 'Hello' }]) }) : [{ artist: 'Adele', title: 'Skyfall' }]),
    })
    const first = env.detector.playing(song('Hello'), TAB)
    while (!release) await new Promise((r) => setTimeout(r))
    assert.equal(await env.detector.playing(song('Skyfall'), TAB), 'notified')
    release()
    assert.equal(await first, 'moved-on')
    assert.deepEqual(env.notes.map((n) => n.track.title), ['Skyfall'])
})

test('a failed lookup is tried again, a few times', async () => {
    let up = false
    const env = setup({ search: () => { if (!up) throw new Error('down'); return [{ artist: 'Adele', title: 'Hello' }] } })
    assert.equal(await env.detector.playing(song('Hello'), TAB), 'error')
    assert.equal(await env.detector.retry(), 'error')
    up = true
    assert.equal(await env.detector.retry(), 'notified')
    assert.equal(await env.detector.retry(), null)

    const down = setup({ search: () => { throw new Error('down') } })
    await down.detector.playing(song('Hello'), TAB)
    for (let i = 0; i < 6; i++) await down.detector.retry()
    assert.equal(down.retries, MAX_RETRIES)
})

test('closing another tab does not clear the song', async () => {
    const env = setup()
    await env.detector.playing(song('Hello'), TAB)
    await env.detector.stop(2)
    assert.equal(env.session.data.nowPlaying.track.title, 'Hello')
})
