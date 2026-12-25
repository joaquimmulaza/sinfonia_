import { decodeChallenge } from '../../src/lib/challenge.js'
import { ogCopy } from '../../src/lib/invite.js'

export const config = { runtime: 'edge' }

const escapeHtml = (value = '') => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

function metaTags({ title, description, alt, image, page, lang }) {
    return [
        `<title>${escapeHtml(title)}</title>`,
        `<meta name="description" content="${escapeHtml(description)}" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:title" content="${escapeHtml(title)}" />`,
        `<meta property="og:description" content="${escapeHtml(description)}" />`,
        `<meta property="og:image" content="${escapeHtml(image)}" />`,
        `<meta property="og:image:width" content="1200" />`,
        `<meta property="og:image:height" content="630" />`,
        `<meta property="og:image:alt" content="${escapeHtml(alt)}" />`,
        `<meta property="og:url" content="${escapeHtml(page)}" />`,
        `<meta property="og:locale" content="${escapeHtml(lang)}" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
        `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
        `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
        `<meta name="twitter:image:alt" content="${escapeHtml(alt)}" />`,
    ].join('\n    ')
}

function fallbackHtml(tags) {
    return `<!doctype html><html lang="${escapeHtml(tags.lang || 'pt')}"><head><meta charset="utf-8" />${tags.html}</head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>`
}

function withShareTags(html, tags, title) {
    const titleTag = `<title>${escapeHtml(title)}</title>`
    const titled = /<title>[\s\S]*?<\/title>/i.test(html)
        ? html.replace(/<title>[\s\S]*?<\/title>/i, titleTag)
        : html
    const extra = /<title>[\s\S]*?<\/title>/i.test(html)
        ? tags.replace(/<title>[\s\S]*?<\/title>\n?/, '')
        : tags
    if (titled.includes('</head>')) return titled.replace('</head>', `    ${extra}\n  </head>`)
    return `${extra}${titled}`
}

export default async function handler(request) {
    const url = new URL(request.url)
    const parts = url.pathname.split('/').filter(Boolean)
    const code = decodeURIComponent(parts[parts.length - 1] || url.searchParams.get('code') || '')
    const challenge = decodeChallenge(code)
    const copy = ogCopy(challenge)
    const origin = url.origin
    const image = `${origin}/api/og?d=${encodeURIComponent(code)}`
    const page = `${origin}/d/${encodeURIComponent(code)}`
    const tags = metaTags({ ...copy, image, page })

    let html = ''
    try {
        const spa = await fetch(new URL('/index.html', origin), { headers: { accept: 'text/html' } })
        if (spa.ok) html = await spa.text()
    } catch { /* local or cold start: the fallback still carries the tags and boots the SPA */ }

    if (!html) html = fallbackHtml({ html: tags, lang: copy.lang })
    else html = withShareTags(html, tags, copy.title)

    return new Response(html, {
        headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'public, max-age=60',
        },
    })
}
