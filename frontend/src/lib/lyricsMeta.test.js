import { describe, it, expect } from 'vitest'
import {
    hasSyncedTimestamps,
    sourceBadgeLabel,
    sourceAttributionLine,
    isDatabaseLyricsSource,
    songDataFromLyricsResponse,
} from './lyricsMeta'

describe('hasSyncedTimestamps', () => {
    it('prefers has_timestamps over synced', () => {
        expect(hasSyncedTimestamps({ has_timestamps: false, synced: true })).toBe(false)
        expect(hasSyncedTimestamps({ has_timestamps: true, synced: false })).toBe(true)
    })

    it('falls back to synced when has_timestamps is missing', () => {
        expect(hasSyncedTimestamps({ synced: true })).toBe(true)
        expect(hasSyncedTimestamps({ synced: false })).toBe(false)
        expect(hasSyncedTimestamps({})).toBe(true)
    })
})

describe('sourceBadgeLabel', () => {
    it('maps known providers', () => {
        expect(sourceBadgeLabel('lrclib')).toBe('LRCLIB')
        expect(sourceBadgeLabel('lyrica')).toBe('Lyrica')
        expect(sourceBadgeLabel('syncedlyrics')).toBe('Outras fontes')
        expect(sourceBadgeLabel('musixmatch')).toBe('Musixmatch')
        expect(sourceBadgeLabel('ytmusic')).toBe('YouTube Music')
        expect(sourceBadgeLabel('netease')).toBe('NetEase')
        expect(sourceBadgeLabel('megalobiz')).toBe('Megalobiz')
        expect(sourceBadgeLabel('lrcmux')).toBe('Lrcmux')
        expect(sourceBadgeLabel('genius')).toBe('Genius')
        expect(sourceBadgeLabel('gemini_video')).toBe('IA')
    })

    it('returns null for missing or unknown sources', () => {
        expect(sourceBadgeLabel(null)).toBeNull()
        expect(sourceBadgeLabel('')).toBeNull()
        expect(sourceBadgeLabel('mystery_provider')).toBeNull()
    })
})

describe('sourceAttributionLine', () => {
    it('includes translation attribution when languages differ', () => {
        expect(sourceAttributionLine('lyrica', false)).toMatch(/lyrica/i)
        expect(sourceAttributionLine('syncedlyrics', false)).toMatch(/outras fontes/i)
        expect(sourceAttributionLine('musixmatch', false)).toMatch(/musixmatch/i)
    })

    it('shortens when the song is already in the target language', () => {
        expect(sourceAttributionLine('lrclib', true)).not.toMatch(/tradução/i)
    })
})

describe('isDatabaseLyricsSource', () => {
    it('recognises resolver sources', () => {
        expect(isDatabaseLyricsSource('lyrica')).toBe(true)
        expect(isDatabaseLyricsSource('musixmatch')).toBe(true)
        expect(isDatabaseLyricsSource('ytmusic')).toBe(true)
        expect(isDatabaseLyricsSource('lrcmux')).toBe(true)
        expect(isDatabaseLyricsSource('genius')).toBe(true)
        expect(isDatabaseLyricsSource('gemini_audio')).toBe(false)
    })
})

describe('songDataFromLyricsResponse', () => {
    it('normalises API lyrics payload', () => {
        expect(songDataFromLyricsResponse({
            synced: true,
            has_timestamps: false,
            source: 'syncedlyrics',
        })).toEqual({
            synced: false,
            has_timestamps: false,
            source: 'syncedlyrics',
        })
    })
})