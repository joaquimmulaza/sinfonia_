import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './d/[code].js'
import { encodeChallenge } from '../src/lib/challenge.js'
import { ogCopy } from '../src/lib/invite.js'

const INDEX = `<!doctype html>
<html lang="pt">
  <head>
    <meta charset="UTF-8" />
    <title>Sinfonia</title>
    <meta name="description" content="Letra, tradução e significado de qualquer música." />
  </head>
  <body><div id="root"></div></body>
</html>`

const titlesOf = (html) => [...html.matchAll(/<title>[\s\S]*?<\/title>/gi)].map((m) => m[0])

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('/d/[code] share HTML', () => {
    it('replaces the default title so the page has exactly one localized share title', async () => {
        const challenge = {
            trackId: '42', language: 'Portuguese', seed: 7, correct: 6, total: 8, onTime: 8,
            title: 'Hello', artist: 'Adele', shareLocale: 'pt',
        }
        const code = encodeChallenge(challenge)
        const copy = ogCopy(challenge)
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => INDEX }))

        const response = await handler(new Request(`https://sinfonia.test/api/d/${code}`))
        const html = await response.text()
        const titles = titlesOf(html)

        expect(titles).toHaveLength(1)
        expect(titles[0]).toBe(`<title>${copy.title}</title>`)
        expect(html).not.toContain('<title>Sinfonia</title>')
        expect(html).toContain(`property="og:title" content="${copy.title}"`)
    })

    it('still carries a single localized title when the SPA shell cannot be fetched', async () => {
        const challenge = {
            trackId: '42', language: 'English', seed: 3, correct: 7, total: 8, onTime: 8,
            title: 'Hello', artist: 'Adele', shareLocale: 'en',
        }
        const code = encodeChallenge(challenge)
        const copy = ogCopy(challenge)
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

        const response = await handler(new Request(`https://sinfonia.test/d/${code}`))
        const html = await response.text()
        const titles = titlesOf(html)

        expect(titles).toHaveLength(1)
        expect(titles[0]).toBe(`<title>${copy.title}</title>`)
    })
})
