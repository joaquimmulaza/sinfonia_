import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTitle, identify, matchCandidate, songUrl } from '../lib/track.js'

const ID = 'YQHsXMglC9A'
const youtube = (title, artist, extra = {}) => ({ site: 'youtube', title, artist, videoId: ID, duration: 240, state: 'playing', ...extra })
const named = (snapshot) => {
    const { track, skip } = identify(snapshot)
    return track ? [track.artist, track.title] : skip
}

test('YouTube titles become artist and song', () => {
    const cases = [
        ['Adele - Hello (Official Music Video)', 'Adele', 'Adele', 'Hello'],
        ['Queen – Bohemian Rhapsody (Official Video Remastered)', 'Queen Official', 'Queen', 'Bohemian Rhapsody'],
        ['Matias Damásio - Loucos (feat. Héber Marques) [Videoclipe Oficial]', 'MatiasDamasioVEVO', 'Matias Damásio', 'Loucos'],
        ['Drake ft. Rihanna - Too Good (Lyrics)', '7clouds', 'Drake', 'Too Good'],
        ['Hello - Adele (Lyrics)', 'Adele', 'Adele', 'Hello'],
        ['Hello', 'Adele - Topic', 'Adele', 'Hello'],
        ['Bohemian Rhapsody - Remastered 2011', 'Queen - Topic', 'Queen', 'Bohemian Rhapsody'],
        ["BTS (방탄소년단) 'Dynamite' Official MV", 'HYBE LABELS', 'BTS', 'Dynamite'],
        ['Billie Eilish - ocean eyes | A COLORS SHOW', 'COLORS', 'Billie Eilish', 'ocean eyes'],
        ['Anselmo Ralph - Não Me Toca (Letra)', 'Letras PT', 'Anselmo Ralph', 'Não Me Toca'],
        ['Jay-Z - 99 Problems', 'JAY-Z', 'Jay-Z', '99 Problems'],
        ['YOASOBI「アイドル」 Official Music Video', 'Ayase / YOASOBI', 'YOASOBI', 'アイドル'],
        ['Hello Official Music Video', 'AdeleVEVO', 'Adele', 'Hello'],
        ['Artist - Song (Extended Mix)', 'Label', 'Artist', 'Song (Extended Mix)'],
    ]
    for (const [title, channel, artist, song] of cases) assert.deepEqual(named(youtube(title, channel)), [artist, song], title)
})

test('an artist channel makes a plain title a song; a verified channel does not', () => {
    assert.deepEqual(named(youtube('Someone Like You', 'Adele', { official: true })), ['Adele', 'Someone Like You'])
    const apostrophes = "Don't Stop 'Til You Get Enough"
    assert.deepEqual(named(youtube(apostrophes, 'Michael Jackson', { official: true })), ['Michael Jackson', apostrophes])
    assert.equal(named(youtube('But what is a neural network? | Deep learning chapter 1', '3Blue1Brown')), 'not-music')
})

test('videos that are not a song stay quiet', () => {
    const cases = [
        ['My morning routine in Luanda', 'A vlogger'],
        ['Adele - Hello REACTION', 'Reactor'],
        ['Dune: Part Two - Official Trailer', 'Warner Bros.'],
        ['Adele - Interview with Oprah', 'CBS'],
        ['Como tocar Hello - Adele', 'Aulas de piano'],
        ['Queen - Greatest Hits (Full Album)', 'Fan'],
        ['Minecraft - Episode 12', 'Gamer'],
    ]
    for (const [title, channel] of cases) assert.equal(named(youtube(title, channel)), 'not-music', title)
})

test('ads, shorts, live streams, podcasts and odd lengths stay quiet', () => {
    const song = ['Adele - Hello', 'Adele']
    assert.equal(named(youtube(...song, { ad: true })), 'ad')
    assert.equal(named(youtube(...song, { short: true })), 'short')
    assert.equal(named(youtube(...song, { live: true })), 'live')
    assert.equal(named(youtube(...song, { duration: 20 })), 'length')
    assert.equal(named(youtube(...song, { duration: 3600 })), 'length')
    assert.equal(named({ site: 'spotify', title: 'Advertisement', artist: 'Spotify' }), 'ad')
    assert.equal(named({ site: 'spotify', title: 'Episode 3', artist: 'A show', podcast: true }), 'podcast')
    assert.equal(named({ site: 'spotify', title: '' }), 'empty')
    assert.equal(named({ site: 'spotify', title: 'Hello', artist: '' }), 'no-artist')
})

test('music services keep their own artist and title', () => {
    assert.deepEqual(named({ site: 'spotify', title: 'Bohemian Rhapsody - Remastered 2011', artist: 'Queen' }), ['Queen', 'Bohemian Rhapsody'])
    assert.deepEqual(named({ site: 'apple', title: 'Loucos (feat. Héber Marques)', artist: 'Matias Damásio' }), ['Matias Damásio', 'Loucos'])
    assert.deepEqual(named({ site: 'apple', title: 'Intro - Dawn', artist: 'Someone' }), ['Someone', 'Intro - Dawn'])
    assert.deepEqual(named({ site: 'ytmusic', title: 'Adele - Hello (Official Music Video)', artist: 'Adele' }), ['Adele', 'Hello'])
    assert.deepEqual(named({ site: 'soundcloud', title: 'Drake - Back To Back', artist: 'octobersveryown' }), ['Drake', 'Back To Back'])
    assert.deepEqual(named({ site: 'soundcloud', title: 'Back To Back', artist: 'Drake' }), ['Drake', 'Back To Back'])
})

test('a name made only of noise words is kept', () => {
    assert.equal(cleanTitle('(Official Video)'), '(Official Video)')
    assert.equal(cleanTitle('Lyrics'), 'Lyrics')
})

test('the same song on two sites has one key', () => {
    const key = (snapshot) => identify(snapshot).track.key
    assert.equal(
        key(youtube('Matias Damasio - Loucos ft. Héber Marques (Official Video)', 'x')),
        key({ site: 'spotify', title: 'Loucos', artist: 'Matias Damásio, Héber Marques' }),
    )
})

test('a search result counts only when artist and title agree', () => {
    const track = { artist: 'Adele', title: 'Hello' }
    const yes = [
        { title: 'Hello', artist: 'Adele' },
        { title: 'Adele - Hello (Official Music Video)', artist: 'Adele' },
        { title: 'hello   adele', artist: 'adele' },
        { title: 'Adele - Hello', artist: 'Some uploader' },
    ]
    const no = [
        { title: 'Hello', artist: 'Lionel Richie' },
        { title: 'Someone Like You', artist: 'Adele' },
        { title: 'Hello Goodbye My Old Friend', artist: 'Adele' },
    ]
    for (const c of yes) assert.equal(matchCandidate(track, [c]), c, JSON.stringify(c))
    for (const c of no) assert.equal(matchCandidate(track, [c]), null, JSON.stringify(c))
    assert.equal(matchCandidate(track, []), null)
    assert.ok(matchCandidate({ artist: 'Matias Damasio', title: 'Loucos' }, [{ title: 'Loucos (com Héber Marques)', artist: 'Matias Damásio' }]))
    assert.equal(matchCandidate({ artist: 'U2', title: 'One' }, [{ title: 'One', artist: 'U2B' }]), null)
})

test('YouTube opens the same video; other sites open a search', () => {
    assert.equal(songUrl({ artist: 'Adele', title: 'Hello', videoId: ID }), `https://sinfonia-six.vercel.app/?song=${ID}`)
    assert.equal(songUrl({ artist: 'Simon & Garfunkel', title: '100% Love' }), 'https://sinfonia-six.vercel.app/?q=Simon%20%26%20Garfunkel%20100%25%20Love')
    assert.equal(identify(youtube('Adele - Hello', 'Adele', { videoId: '../../evil' })).track.videoId, null)
})
