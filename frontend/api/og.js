import { ImageResponse } from '@vercel/og'
import { decodeChallenge } from '../src/lib/challenge.js'
import { ogCardElement, OG_SIZE } from './ogCard.js'

export const config = { runtime: 'edge' }

export default function handler(request) {
    const url = new URL(request.url)
    const code = url.searchParams.get('d') || ''
    const challenge = decodeChallenge(code)
    return new ImageResponse(ogCardElement(challenge), {
        width: OG_SIZE.width,
        height: OG_SIZE.height,
    })
}
