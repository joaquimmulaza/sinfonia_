// Reads what the page is playing and tells the background, which decides everything else.
(() => {
    // Updating the extension injects this file again next to the old copy.
    globalThis.__sinfoniaStop?.()

    const POLL_MS = 2000
    // A song must stay on this long before it is reported, so skipping through a playlist is silent.
    const SETTLE_MS = 6000

    const SITE = {
        'www.youtube.com': 'youtube',
        'music.youtube.com': 'ytmusic',
        'open.spotify.com': 'spotify',
        'music.apple.com': 'apple',
        'soundcloud.com': 'soundcloud',
    }[location.hostname]
    if (!SITE) return

    const $ = (selector) => document.querySelector(selector)
    const text = (selector) => $(selector)?.textContent?.replace(/\s+/g, ' ').trim() || ''

    function session() {
        const { metadata, playbackState } = navigator.mediaSession || {}
        return {
            title: metadata?.title || '',
            artist: metadata?.artist || '',
            album: metadata?.album || '',
            state: { playing: 'playing', paused: 'paused' }[playbackState] || 'unknown',
        }
    }

    // YouTube reports "playing" before the video starts, so the video element decides.
    const videoState = (video) => (video && !video.paused && !video.ended && video.readyState > 2 ? 'playing' : 'paused')

    function videoId() {
        const fromPage = location.pathname === '/watch' && new URLSearchParams(location.search).get('v')
        if (fromPage) return fromPage
        // The mini player keeps playing while the page shows something else.
        try { return new URL($('#movie_player a.ytp-title-link')?.href).searchParams.get('v') } catch { return null }
    }

    const readers = {
        youtube() {
            const video = $('#movie_player video')
            const media = session()
            const onPage = location.pathname === '/watch'
            const pageTitle = onPage ? text('ytd-watch-metadata h1') : ''
            const badge = [...document.querySelectorAll('ytd-watch-metadata ytd-channel-name [aria-label]')]
                .map((el) => el.getAttribute('aria-label')).join(' ')
            return {
                title: media.title || pageTitle,
                pageTitle,
                artist: media.artist || (onPage ? text('ytd-watch-metadata ytd-channel-name a') : ''),
                album: media.album,
                videoId: videoId(),
                duration: video?.duration,
                live: video?.duration === Infinity,
                short: location.pathname.startsWith('/shorts'),
                ad: Boolean($('#movie_player.ad-showing, #movie_player.ad-interrupting')),
                // "Official Artist Channel" in the page's language; ordinary verified channels say "Verified".
                official: onPage && /artist|künstler|artiest|исполнител|アーティスト|아티스트|艺人|藝人/i.test(badge),
                state: videoState(video),
            }
        },
        ytmusic() {
            const video = $('#movie_player video, ytmusic-player video')
            const media = session()
            const [artist = '', album = ''] = text('ytmusic-player-bar .byline').split('•').map((part) => part.trim())
            return {
                title: media.title || text('ytmusic-player-bar .title'),
                artist: media.artist || artist,
                album: media.album || album,
                videoId: videoId(),
                duration: video?.duration,
                live: video?.duration === Infinity,
                ad: Boolean($('#movie_player.ad-showing, #movie_player.ad-interrupting, .ytmusic-player-bar.advertisement:not([hidden])')),
                state: videoState(video),
            }
        },
        spotify() {
            const media = session()
            const link = $('[data-testid="now-playing-widget"] [data-testid="context-item-link"]')?.getAttribute('href') || ''
            const artists = [...document.querySelectorAll('[data-testid="now-playing-widget"] [data-testid="context-item-info-artist"]')]
            return {
                title: media.title || text('[data-testid="context-item-info-title"]'),
                artist: media.artist || artists.map((el) => el.textContent.trim()).join(', '),
                podcast: /\/(episode|show|chapter|audiobook)\//.test(link),
                ad: /\/ad\/|spotify:ad:/.test(link) || Boolean($('[data-testid="context-item-info-ad-subtitle"]')),
                state: media.state,
            }
        },
        apple() {
            const media = session()
            return {
                title: media.title || text('.lcd-meta__primary-container'),
                artist: media.artist || text('.lcd-meta__secondary').split(/\s+—\s+/)[0],
                podcast: false,
                state: media.state,
            }
        },
        soundcloud() {
            const media = session()
            const title = $('.playbackSoundBadge__titleLink')
            const button = $('.playControls__play')
            const length = text('.playbackTimeline__duration [aria-hidden="true"]').match(/^(?:(\d+):)?(\d+):(\d+)$/)
            return {
                title: media.title || title?.getAttribute('title') || '',
                artist: media.artist || $('.playbackSoundBadge__lightLink')?.getAttribute('title') || '',
                duration: length ? Number(length[1] || 0) * 3600 + Number(length[2]) * 60 + Number(length[3]) : undefined,
                ad: /^\/ads?\//.test(title?.getAttribute('href') || ''),
                state: button?.classList.contains('playing') ? 'playing' : media.state === 'playing' ? 'playing' : 'paused',
            }
        },
    }

    let seen = ''
    let seenAt = 0
    let sent = ''

    const alive = () => Boolean(chrome.runtime?.id)
    const send = (message) => {
        try { return chrome.runtime.sendMessage(message).catch(() => undefined) } catch { return Promise.resolve(undefined) }
    }

    function stopReporting() {
        if (sent) send({ type: 'stopped' })
        sent = ''
        seen = ''
    }

    async function check() {
        if (!alive()) return stop()
        const snapshot = { site: SITE, ...readers[SITE]() }
        if (!snapshot.title || snapshot.state === 'paused') return stopReporting()
        const { title, artist, videoId: id, ad, official, short, podcast } = snapshot
        const key = JSON.stringify([title, artist, id, ad, official, short, podcast])
        if (key !== seen) {
            seen = key
            seenAt = Date.now()
            return undefined
        }
        if (key === sent || Date.now() - seenAt < SETTLE_MS) return undefined
        sent = key
        const answer = await send({ type: 'playing', snapshot })
        if (answer?.status === 'busy' && sent === key) {
            sent = ''
            seenAt = Date.now()
        }
        return undefined
    }

    const onMessage = (message) => {
        if (message?.type === 'report') sent = ''
    }
    const timer = setInterval(check, POLL_MS)
    chrome.runtime.onMessage.addListener(onMessage)
    window.addEventListener('pagehide', stopReporting)

    function stop() {
        clearInterval(timer)
        window.removeEventListener('pagehide', stopReporting)
        try { chrome.runtime.onMessage.removeListener(onMessage) } catch { /* the extension is gone */ }
    }
    globalThis.__sinfoniaStop = stop
})()
