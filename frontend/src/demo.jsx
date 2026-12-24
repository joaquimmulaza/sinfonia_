// Demonstration of the gamification screens with example data, only on the claude/gamificacao-demo
// branch (never merged). Opens with ?demo=inicio | resultado | encontro | cartoes, without the API.
import React, { useEffect, useState } from 'react'
import { buildChallenge } from '@/lib/challenge'
import { emptyProgress, recordPlay, PROGRESS_KEY, monthSummary, yearSummary } from '@/lib/progress'
import { encontroCard, monthCard, renderResultCard, resultCard } from '@/lib/challengeCard'
import { together } from '@/lib/challenge'
import ChallengeResult from '@/components/song/ChallengeResult'

const song = (title, artist, lang, lines, expressions) => ({
    trackId: title.length * 101,
    title, artist, language: lang,
    lyrics: lines.map((text, i) => ({ time: `0:${String(12 + i * 5).padStart(2, '0')}`, text })),
    translation: lines.map((text) => ({ text })),
    expressions,
})

const CITY = song('City Lights', 'Artista de exemplo', 'English', [
    'We were running through the city lights',
    'Every corner had a different song',
    'You said spill the tea and stay the night',
    'Keep it real, we knew we would belong',
    'Break a leg tonight on every stage',
    'Hold the door for those who come along',
    'Morning comes and turns another page',
    'Dancing slowly where the streets are long',
], [
    { phrase: 'spill the tea', line_index: 2, explanation: 'Contar as novidades ou um segredo. Gíria informal.' },
    { phrase: 'keep it real', line_index: 3, explanation: 'Ser autêntico, sem fingir.' },
    { phrase: 'break a leg', line_index: 4, explanation: 'Boa sorte, dito a artistas antes de atuar.' },
])
const MAR = song('Mar de Luanda', 'Artista de exemplo', 'Portuguese', [
    'O mar de Luanda chama outra vez',
    'Mwangolé dança na marginal',
    'Bué de saudade em cada vez',
    'O kota canta o seu jornal',
    'A noite cai devagar na baía',
    'E o semba volta a começar',
    'Quem chega fica até ao dia',
    'Porque esta terra sabe amar',
], [
    { phrase: 'mwangolé', line_index: 1, explanation: 'Forma carinhosa de dizer angolano.' },
    { phrase: 'bué', line_index: 2, explanation: 'Muito, em calão de Angola e Portugal.' },
    { phrase: 'kota', line_index: 3, explanation: 'Pessoa mais velha, dito com respeito.' },
])
const CORA = song('Corazón de Barrio', 'Artista de exemplo', 'Spanish', [
    'Mi barrio canta cuando sale el sol',
    'Echar una mano nunca fue un error',
    'Estar en las nubes pensando en ti',
    'Ponerse las pilas y seguir así',
    'La plaza llena de conversación',
    'Cada ventana guarda una canción',
    'Volvemos juntos por la misma calle',
    'Y nadie quiere que la música falle',
], [
    { phrase: 'echar una mano', line_index: 1, explanation: 'Ajudar alguém.' },
    { phrase: 'estar en las nubes', line_index: 2, explanation: 'Andar distraído, a sonhar acordado.' },
    { phrase: 'ponerse las pilas', line_index: 3, explanation: 'Ganhar energia e empenhar-se.' },
])

const day = (d) => new Date(`2026-12-${d}T12:00:00Z`).getTime()
const R = (s) => [...s].map((c) => ({ n: 'now', f: 'first', s: 'second', m: 'missed' })[c])

function play(p, data, results, d, theirs = null) {
    const items = buildChallenge(data, { seed: d, missed: [], timed: false })
    return recordPlay(p, { data, items, results: R(results).slice(0, items.length), language: 'Portuguese', theirs: theirs ? R(theirs) : null, now: day(d) })
}

export function demoProgress() {
    let p = emptyProgress()
    p = play(p, MAR, 'nffffsfm', '05').progress
    p = play(p, MAR, 'nnffffff', '09').progress
    p = play(p, CITY, 'ffmfsmff', '12').progress
    p = play(p, CORA, 'nfmmfsmf', '15').progress
    p = play(p, CITY, 'nffffmfm', '18', 'fmffsfmf').progress
    p = play(p, MAR, 'ffffffmf', '21').progress
    return p
}

export function seedHome() {
    try {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(demoProgress()))
        const saved = [MAR, CITY, CORA].map((s, i) => ({ id: `demo${i}`, title: s.title, artist: s.artist, language: 'Portuguese', savedAt: new Date(day('21')).toISOString(), data: s }))
        localStorage.setItem('sinfonia:history:v1', JSON.stringify(saved))
    } catch { /* blocked */ }
}

function Result({ friend }) {
    const items = buildChallenge(CITY, { seed: 18, missed: [], timed: false })
    const mine = R('nffffmfm').slice(0, items.length)
    const progressBefore = (() => { let p = emptyProgress(); p = play(p, CITY, 'ffmfsmff', '12').progress; return p })()
    const out = recordPlay(progressBefore, { data: CITY, items, results: mine, language: 'Portuguese', theirs: friend ? R('fmffsfmf') : null, now: day('18') })
    const challenge = friend ? { source: 'friend', toBeat: { correct: 6, total: 8, onTime: 0, results: R('fmffsfmf') } } : null
    return (
        <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-6">
            <ChallengeResult data={CITY} language="Portuguese" items={items} results={mine} record={out} progress={out.progress}
                seed={18} challenge={challenge} onStreakToggle={() => {}} onAgain={() => {}} onShowLyrics={() => {}} />
        </main>
    )
}

function Cards() {
    const [imgs, setImgs] = useState([])
    useEffect(() => {
        const p = demoProgress()
        const r = R('nffffmfm')
        const list = [
            ['Resultado · Story 9:16', resultCard({ data: CITY, summary: { correct: 6, total: 8, onTime: 1 }, results: r }), 'story'],
            ['Resultado · Feed 4:5', resultCard({ data: CITY, summary: { correct: 6, total: 8, onTime: 1 }, results: r }), 'feed'],
            ['Encontro · Story 9:16', encontroCard({ data: CITY, mine: r, theirs: R('fmffsfmf'), together: together(r, R('fmffsfmf')) }), 'story'],
            ['Encontro · Feed 4:5', encontroCard({ data: CITY, mine: r, theirs: R('fmffsfmf'), together: together(r, R('fmffsfmf')) }), 'feed'],
            ['Resumo do mês', monthCard(monthSummary(p, day('22'))), 'story'],
            ['O meu ano em versos', monthCard(yearSummary(p, day('22'))), 'story'],
        ]
        Promise.all(list.map(([label, card, f]) => renderResultCard(card, f).then((b) => [label, URL.createObjectURL(b)]))).then(setImgs)
    }, [])
    return (
        <main className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-6 px-4 py-6 md:grid-cols-3">
            {imgs.map(([label, src]) => (
                <figure key={label} className="flex flex-col gap-2">
                    <img src={src} alt={label} className="w-full rounded-voice" />
                    <figcaption className="text-sm text-muted-foreground">{label}</figcaption>
                </figure>
            ))}
        </main>
    )
}

export function demoView() {
    const v = new URLSearchParams(window.location.search).get('demo')
    if (v === 'resultado') return <Result />
    if (v === 'encontro') return <Result friend />
    if (v === 'cartoes') return <Cards />
    return null
}
