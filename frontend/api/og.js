import { ImageResponse } from '@vercel/og'
import { decodeChallenge } from '../src/lib/challenge.js'
import { ogCardElement, OG_SIZE } from './_ogCard.js'

// Node.js runtime, not Edge: @vercel/og with its WASM renderer came to 1.26 MB, over the 1 MB Edge
// limit of the Hobby plan, and the preview builds failed. A Node.js function may be up to 250 MB,
// and @vercel/og supports both runtimes (vercel.com/docs/og-image-generation), so the share card
// stays as approved and the project stays on the free plan.
export const config = { runtime: 'nodejs' }

export default {
    fetch(request) {
        const url = new URL(request.url)
        const code = url.searchParams.get('d') || ''
        const challenge = decodeChallenge(code)
        return new ImageResponse(ogCardElement(challenge), {
            width: OG_SIZE.width,
            height: OG_SIZE.height,
            headers: { 'cache-control': 'public, immutable, s-maxage=31536000, max-age=31536000' },
        })
    },
}
