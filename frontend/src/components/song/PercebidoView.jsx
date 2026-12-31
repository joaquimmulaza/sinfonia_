import React, { useMemo, useState } from 'react'
import { loadProgress, notebookOf, songKey, songLevelOf, SONG_LEVELS } from '@/lib/progress'
import LevelMark from './LevelMark'
import ChallengeHistory from '../home/ChallengeHistory'
import { Question } from '../icons'

// What you understood in this song (proposal B): the «Percebido» tab takes the place of «Desafio».
// The level, this song's expressions and its challenges with their images, and the challenge as the
// one action in the page flow, after the explanation and before the levels. The names of the levels
// come with what they mean, because «Ouvi» or «Domino» alone don't say it (ChatGPT's review).
export const DOMINO_RULE = 'voltaste pelo menos 24 horas depois de uma tentativa com 75% ou mais e acertaste em todas'

const LEVEL_TEXT = {
    none: ['Sem nível', 'Ainda não fizeste um desafio nesta música.'],
    ouvi: [SONG_LEVELS.ouvi, 'Fizeste o desafio. Para Percebi: 6 de 8 ou mais.'],
    percebi: [SONG_LEVELS.percebi, `Domino: ${DOMINO_RULE}.`],
    domino: [SONG_LEVELS.domino, 'Acertaste em todas depois de 24 horas. Esta música é tua.'],
}

const LEVEL_ROWS = [
    ['ouvi', 'Ouvi · já fizeste um desafio nesta música, abaixo de 75%.'],
    ['percebi', 'Percebi · acertaste em pelo menos 75% das perguntas.'],
    ['domino', `Domino · ${DOMINO_RULE}.`],
]

const CHALLENGE_LINE = 'São 8 perguntas sobre esta letra: palavras que ouves e o sentido de 3 expressões. Tens duas tentativas por pergunta, e depois vês a resposta certa.'

function StartChallenge({ onStart }) {
    return (
        <button type="button" onClick={onStart}
            className="min-h-[52px] w-full rounded-full bg-primary text-[16px] font-semibold text-primary-foreground pressable">
            Fazer o desafio · 8 perguntas
        </button>
    )
}

function LevelRow({ level, children }) {
    return (
        <p className="flex items-start gap-2.5 text-[15px] leading-snug">
            <LevelMark level={level} size={28} className="mt-0.5 shrink-0" />
            <span className="min-w-0 flex-1">{children}</span>
        </p>
    )
}

export function LevelHelp({ open, onToggle }) {
    return (
        <>
            <button type="button" onClick={onToggle} aria-expanded={open} aria-label="O que querem dizer os níveis"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-tongue pressable hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Question size={22} />
            </button>
            {open && (
                <section className="flex flex-col gap-2 rounded-voice bg-card p-3" aria-label="Os níveis desta música">
                    {LEVEL_ROWS.map(([id, text]) => <LevelRow key={id} level={id}>{text}</LevelRow>)}
                </section>
            )}
        </>
    )
}

export default function PercebidoView({ data, onStart }) {
    const progress = useMemo(() => loadProgress(), [])
    const key = songKey(data)
    const level = songLevelOf(progress.plays, key) || 'none'
    const expressions = notebookOf(progress).filter((e) => songKey(e) === key)
    const [title, sub] = LEVEL_TEXT[level]
    const [help, setHelp] = useState(false)
    return (
        <div className="mx-auto flex max-w-2xl flex-col gap-5 pb-8 pt-2">
            <div className="flex items-center gap-3.5">
                <LevelMark level={level} size={56} className="shrink-0" />
                <div className="min-w-0 flex-1">
                    <p className="text-[22px] font-semibold leading-tight">{title}</p>
                    <p className="text-sm text-muted-foreground">{sub}</p>
                </div>
                <LevelHelp open={help} onToggle={() => setHelp((v) => !v)} />
            </div>
            {level === 'none' ? (
                <>
                    <p className="text-[15px] leading-relaxed">{CHALLENGE_LINE}</p>
                    <StartChallenge onStart={onStart} />
                    {expressions.length > 0 && (
                        <section className="flex flex-col gap-2" aria-labelledby="song-explored">
                            <h3 id="song-explored" className="text-sm text-muted-foreground">Expressões que já exploraste</h3>
                            {expressions.map((e) => (
                                <div key={e.phrase} className="rounded-[18px_18px_18px_6px] bg-card px-3.5 py-3">
                                    <p className="font-semibold underline decoration-under decoration-dotted decoration-2 underline-offset-4" dir="auto">{e.phrase}</p>
                                    <p className="font-serif text-[19px] leading-snug text-tongue" dir="auto">{e.meaning}</p>
                                </div>
                            ))}
                        </section>
                    )}
                </>
            ) : (
                <>
                    <StartChallenge onStart={onStart} />
                    {expressions.length > 0 && (
                        <section className="flex flex-col gap-2" aria-labelledby="song-expressions">
                            <h3 id="song-expressions" className="text-sm text-muted-foreground">Expressões desta música</h3>
                            {expressions.map((e) => (
                                <div key={e.phrase} className="rounded-[18px_18px_18px_6px] bg-card px-3.5 py-3">
                                    <p className="font-semibold underline decoration-under decoration-dotted decoration-2 underline-offset-4" dir="auto">{e.phrase}</p>
                                    <p className="font-serif text-[19px] leading-snug text-tongue" dir="auto">{e.meaning}</p>
                                    {e.toReview && <p className="text-sm text-under">A rever: volta no próximo desafio</p>}
                                </div>
                            ))}
                        </section>
                    )}
                    <section className="flex flex-col gap-2" aria-labelledby="song-challenges">
                        <h3 id="song-challenges" className="text-sm text-muted-foreground">Os teus desafios nesta música</h3>
                        <ChallengeHistory progress={progress} inline song={key} />
                    </section>
                </>
            )}
        </div>
    )
}
