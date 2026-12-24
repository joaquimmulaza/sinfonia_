import { describe, expect, it } from 'vitest'
import { songFromText, songParam } from './sharedSong'
import manifest from '../../public/manifest.webmanifest?raw'

describe('songFromText', () => {
    it('finds the link wherever the sharing app put it', () => {
        const url = 'https://youtu.be/YQHsXMglC9A?si=abc'
        expect(songFromText(null, url, null, 'Adele - Hello')).toEqual({ mode: 'link', url })
        expect(songFromText(null, null, `Adele - Hello ${url}`)).toEqual({ mode: 'link', url })
        expect(songFromText(`Ouve isto: ${url}.`)).toEqual({ mode: 'link', url })
        expect(songFromText('https://music.apple.com/pt/album/hello/1?i=2').mode).toBe('link')
    })

    it('reads the sentences Shazam and SoundCloud share', () => {
        expect(songFromText(null, null, 'I used Shazam to discover Hello by Adele. https://www.shazam.com/track/1')).toEqual({ mode: 'search', query: 'Adele Hello' })
        expect(songFromText('Usei o Shazam para descobrir Loucos de Matias Damásio.')).toEqual({ mode: 'search', query: 'Matias Damásio Loucos' })
        expect(songFromText('Listen to Back To Back by Drake on #SoundCloud https://on.soundcloud.com/x')).toEqual({ mode: 'search', query: 'Drake Back To Back' })
    })

    it('searches plain names, and falls back to the title when the link is of no use', () => {
        expect(songFromText('Adele Hello')).toEqual({ mode: 'search', query: 'Adele Hello' })
        expect(songFromText(null, 'https://example.com/x', null, 'Adele Hello')).toEqual({ mode: 'search', query: 'Adele Hello' })
        expect(songFromText('https://example.com/x')).toBeNull()
        expect(songFromText(null, undefined, ' ')).toBeNull()
    })
})

it('tells a LRCLIB number from a YouTube video that starts with a digit', () => {
    expect(songParam('42')).toEqual({ trackId: 42 })
    expect(songParam('9bZkp7q19f0')).toEqual({ videoUrl: 'https://www.youtube.com/watch?v=9bZkp7q19f0' })
    for (const bad of [null, '', '0', '-1', '12abc', '../etc']) expect(songParam(bad)).toBeNull()
})

it('the installed app is in the share menu', () => {
    expect(JSON.parse(manifest).share_target).toMatchObject({ action: '/', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } })
})
