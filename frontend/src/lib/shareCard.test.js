import { describe, it, expect } from 'vitest'
import { markRuns, wrap, cardFromSong, cardFileName, isRtl, FORMATS } from './shareCard'
import { shareText, markableWords, nextSelection } from '../components/song/ShareSheet'

// One unit per character keeps the wrapping easy to reason about.
const measure = (s) => s.length
const lineText = (line) => line.map((p, i) => (i && p.x > line[i - 1].x + line[i - 1].w ? ' ' : '') + p.text).join('')

describe('share card', () => {
    it('uses the sizes the networks ask for', () => {
        expect(FORMATS.story).toMatchObject({ width: 1080, height: 1920 })
        expect(FORMATS.feed).toMatchObject({ width: 1080, height: 1350 })
    })

    it('marks the explained phrase, once and ignoring case', () => {
        expect(markRuns('Dança comigo, Mwangolé, mwangolé', ['mwangolé'])).toEqual([
            { text: 'Dança comigo, ', marked: false },
            { text: 'Mwangolé', marked: true },
            { text: ', mwangolé', marked: false },
        ])
        expect(markRuns('No phrase here', [])).toEqual([{ text: 'No phrase here', marked: false }])
    })

    it('wraps by width and keeps punctuation with its word', () => {
        const lines = wrap(measure, markRuns('Dança comigo, mwangolé, que a noite', ['mwangolé']), 14)
        expect(lines.map(lineText)).toEqual(['Dança comigo,', 'mwangolé, que', 'a noite'])
        const word = lines[1].filter((p) => p.marked)
        expect(word.map((p) => p.text)).toEqual(['mwangolé'])
    })

    it('breaks a word longer than the line, and scripts without spaces between characters', () => {
        expect(wrap(measure, [{ text: 'abcdefghij', marked: false }], 4).map(lineText)).toEqual(['abcd', 'efgh', 'ij'])
        expect(wrap(measure, [{ text: '我爱你中国', marked: false }], 2).map(lineText)).toEqual(['我爱', '你中', '国'])
    })

    it('knows right-to-left scripts', () => {
        expect(isRtl('حبيبي')).toBe(true)
        expect(isRtl('habibi')).toBe(false)
    })

    it('builds the card from the song and the line', () => {
        const data = {
            title: 'Canção', artist: 'Artista',
            lyrics: [{ text: 'a' }, { text: 'Dança comigo, mwangolé' }],
            translation: [{ text: 'A' }, { text: 'Dance with me, my Angolan love' }],
        }
        expect(cardFromSong(data, [0, 1]).verse).toBe('a\nDança comigo, mwangolé')
        expect(cardFromSong(data, [0, 1]).translation).toBe('A\nDance with me, my Angolan love')
        const card = cardFromSong(data, 1, [{ phrase: 'mwangolé', explanation: 'Angolan, said with affection' }])
        expect(card).toEqual({
            verse: 'Dança comigo, mwangolé', translation: 'Dance with me, my Angolan love', marks: ['mwangolé'],
            note: { phrase: 'mwangolé', explanation: 'Angolan, said with affection' }, title: 'Canção', artist: 'Artista',
        })
        expect(cardFromSong({ lyrics: [{ text: 'x' }] }, 0).note).toBeNull()
    })

    it('names the file after the song', () => {
        expect(cardFileName({ title: 'Canção de Exemplo!' }, 'story')).toBe('sinfonia-cancao-de-exemplo-story.png')
        expect(cardFileName({ title: '' }, 'feed')).toBe('sinfonia-verso-feed.png')
    })

    it('keeps the chosen lines together', () => {
        expect(nextSelection([2], 3)).toEqual([2, 3])
        expect(nextSelection([2, 3], 1)).toEqual([1, 2, 3])
        expect(nextSelection([1, 2, 3], 3)).toEqual([1, 2])
        expect(nextSelection([1, 2, 3], 2)).toEqual([1, 2, 3])
        expect(nextSelection([2], 2)).toEqual([2])
        expect(nextSelection([1, 2], 5)).toEqual([5])
    })

    it('offers the explained phrase first, then the other words', () => {
        expect(markableWords(['Dança comigo, mwangolé, que a noite'], ['mwangolé'])).toEqual(['mwangolé', 'Dança', 'comigo', 'que', 'noite'])
    })

    it('breaks the card at each lyric line', () => {
        expect(wrap(measure, [{ text: 'one two\nthree', marked: false }], 40).map(lineText)).toEqual(['one two', 'three'])
    })

    it('writes the text that goes with the picture', () => {
        expect(shareText({ verse: 'Dança comigo\nAté o sol', title: 'Canção', artist: 'Artista' }))
            .toBe('«Dança comigo / Até o sol» (Canção · Artista). Percebe o que a música diz no Sinfonia:')
    })
})
