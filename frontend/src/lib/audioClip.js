// Make a short mono WAV clip from an audio file in the browser, small enough to send
// for identification (Vercel functions accept about 4.5 MB per request by default).

export const CLIP_SECONDS = 30
export const CLIP_SAMPLE_RATE = 16000

// Pick where the clip starts: skip a long intro when the song is long enough.
export function pickClipWindow(duration, clipSeconds = CLIP_SECONDS) {
    if (!Number.isFinite(duration) || duration <= 0) return { start: 0, length: 0 }
    if (duration <= clipSeconds) return { start: 0, length: duration }
    const start = duration >= clipSeconds * 3 ? Math.min(45, duration / 3) : 0
    return { start, length: Math.min(clipSeconds, duration - start) }
}

// Encode mono float samples (-1..1) as a 16-bit PCM WAV Blob.
export function encodeWav(samples, sampleRate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2)
    const view = new DataView(buffer)
    const writeString = (offset, text) => {
        for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
    }
    writeString(0, 'RIFF')
    view.setUint32(4, 36 + samples.length * 2, true)
    writeString(8, 'WAVE')
    writeString(12, 'fmt ')
    view.setUint32(16, 16, true) // fmt chunk size
    view.setUint16(20, 1, true) // PCM
    view.setUint16(22, 1, true) // mono
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true) // byte rate
    view.setUint16(32, 2, true) // block align
    view.setUint16(34, 16, true) // bits per sample
    writeString(36, 'data')
    view.setUint32(40, samples.length * 2, true)
    for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]))
        view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    }
    return new Blob([buffer], { type: 'audio/wav' })
}

// Decode the file, take a window, downmix to mono and resample. About 1 MB for 30 s.
export async function makeClip(file, clipSeconds = CLIP_SECONDS) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx || !window.OfflineAudioContext) throw new Error('This browser cannot read audio files.')

    const context = new AudioCtx()
    let decoded
    try {
        decoded = await context.decodeAudioData(await file.arrayBuffer())
    } finally {
        context.close?.()
    }

    const { start, length } = pickClipWindow(decoded.duration, clipSeconds)
    const frames = Math.max(1, Math.round(length * CLIP_SAMPLE_RATE))
    const offline = new OfflineAudioContext(1, frames, CLIP_SAMPLE_RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start(0, start, length)
    const rendered = await offline.startRendering()
    return encodeWav(rendered.getChannelData(0), CLIP_SAMPLE_RATE)
}
