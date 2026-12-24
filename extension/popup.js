import { APP_URL, SITES, withDefaults } from './lib/config.js'

const $ = (id) => document.getElementById(id)
let settings = withDefaults()

const LABELS = {
    checking: (site) => `A tocar no ${site}. A procurar a letra…`,
    ready: (site) => `A tocar no ${site}`,
    missing: (site) => `A tocar no ${site}. Ainda não temos a letra desta.`,
    error: (site) => `A tocar no ${site}. O Sinfonia não respondeu, vamos tentar outra vez.`,
}

function showPlaying(playing) {
    const on = settings.enabled && playing
    $('now').classList.toggle('ready', Boolean(on && playing.status === 'ready'))
    $('now-label').textContent = !settings.enabled
        ? 'A deteção está desligada.'
        : playing ? LABELS[playing.status](SITES[playing.track.site]) : 'Põe uma música a tocar num dos sites abaixo.'
    $('now-title').textContent = on ? playing.track.title : ''
    $('now-artist').textContent = on ? playing.track.artist : ''
    $('now-open').hidden = !(on && playing.status === 'ready')
    if (on) $('now-open').href = playing.url
}

function showSettings() {
    $('enabled').checked = settings.enabled
    $('quiet').checked = settings.quiet
    $('options').disabled = !settings.enabled
    for (const id of Object.keys(SITES)) $(`site-${id}`).checked = settings.sites[id]
}

const save = (change) => {
    settings = withDefaults({ ...settings, ...change })
    showSettings()
    refresh()
    return chrome.storage.local.set({ settings })
}

async function refresh() {
    showPlaying((await chrome.storage.session.get('nowPlaying')).nowPlaying)
}

for (const [id, name] of Object.entries(SITES)) {
    const row = document.createElement('label')
    row.className = 'row switch'
    const label = document.createElement('span')
    label.textContent = name
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', id: `site-${id}` })
    input.setAttribute('role', 'switch')
    input.addEventListener('change', () => save({ sites: { ...settings.sites, [id]: input.checked } }))
    row.append(label, input, document.createElement('i'))
    $('sites').append(row)
}

$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }))
$('quiet').addEventListener('change', (e) => save({ quiet: e.target.checked }))
$('app').href = APP_URL
$('test').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'test-notification' })
    $('test-note').textContent = 'Não apareceu? Ativa as notificações do browser nas definições do computador.'
})
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'session' && changes.nowPlaying) refresh() })

settings = withDefaults((await chrome.storage.local.get('settings')).settings)
showSettings()
refresh()
