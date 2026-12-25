import React, { useMemo } from 'react'
import { loadProgress, notebookOf, songKey, songLevelOf, SONG_LEVELS } from '@/lib/progress'
import LevelMark from './LevelMark'
import ChallengeHistory from '../home/ChallengeHistory'

// What you understood in this song (proposal B): the «Percebido» tab takes the place of «Desafio».
// The level, this song's expressions and its challenges with their images, and the challenge as the
// one action in the page flow, after the explanation and before the levels. The names of the levels
// come with what they mean, because «Ouvi» or «Domino» alone don't say it (ChatGPT's review).
const LEVEL_TEXT = {
    none: ['Sem nível', 'Ainda não fizeste um desafio nesta música.'],
    ouvi: [SONG_LEVELS.ouvi, 'Fizeste o desafio. Para Percebi: 6 de 8 ou mais.'],
    percebi: [SONG_LEVELS.percebi, 'Faz 8 de 8 depois de 24 horas e dominas: volta para confirmar que ficou na memória.'],
    domino: [SONG_LEVELS.domino, 'Acertaste em todas depois de 24 horas. Esta música é tua.'],
}

const LEVEL_ROWS = [
    ['ouvi', 'Ouvi: fizeste o desafio'],
    ['percebi', 'Percebi: 6 de 8 ou mais'],
    ['domino', 'Domino: 8 de 8 depois de 24 horas, já com Percebi'],
]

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

export default function PercebidoView({ data, onStart }) {
    const progress = useMemo(() => loadProgress(), [])
    const key = songKey(data)
    const level = songLevelOf(progress.plays, key) || 'none'
    const expressions = notebookOf(progress).filter((e) => songKey(e) === key)
    const [title, sub] = LEVEL_TEXT[level]
    return (
        <div className="mx-auto flex max-w-2xl flex-col gap-5 pb-8 pt-2">
            <div className="flex items-center gap-3.5">
                <LevelMark level={level} size={56} className="shrink-0" />
                <div className="min-w-0">
                    <p className="text-[22px] font-semibold leading-tight">{title}</p>
                    <p className="text-sm text-muted-foreground">{sub}</p>
                </div>
            </div>
            {level === 'none' ? (
                <>
                    <section className="flex flex-col gap-2 rounded-[20px_20px_20px_6px] bg-card p-4">
                        <h3 className="font-semibold">Como é o desafio</h3>
                        <p className="text-[15px] leading-relaxed">5 palavras que faltam na letra, enquanto a música toca.<br />3 expressões: escolhes o que querem dizer.<br />Sem tempo a contar.</p>
                    </section>
                    <StartChallenge onStart={onStart} />
                    <section className="flex flex-col gap-2" aria-label="Os níveis desta música">
                        <h3 className="text-sm text-muted-foreground">Os níveis desta música</h3>
                        {LEVEL_ROWS.map(([id, text]) => <LevelRow key={id} level={id}>{text}</LevelRow>)}
                    </section>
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
