import React, { useEffect, useMemo, useState } from 'react'
import { buildReview, newSeedFor, notebookOf, reviewExpression, saveProgress } from '@/lib/progress'
import { languages } from '@/lib/songInput'
import { CaretDown } from '../icons'
import { track } from '@/lib/metrics'

const languageLabel = (name) => languages.find((l) => l.name === name)?.label || name

// The Caderno: the expressions understood in the challenges, with the line they came from.
// One quiet place on the start screen, closed until opened, so it never crowds the music.
export default function Notebook({ progress: initial, inline = false, startReview: autoReview = false }) {
    const [progress, setProgress] = useState(initial)
    const all = useMemo(() => notebookOf(progress), [progress])
    const [filter, setFilter] = useState('all')
    const [review, setReview] = useState(null) // { items, i, picked, right }
    const Wrap = inline ? 'div' : 'details'
    const soft = inline ? 'bg-card' : 'bg-background/60'
    useEffect(() => {
        if (autoReview && all.length >= 3) setReview({ items: buildReview(initial, { seed: newSeedFor() }), i: 0, picked: null, right: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    if (!all.length) return inline ? <p className="text-sm text-muted-foreground">As expressões entram ao fazer um desafio. Ficam aqui, com o verso de onde vieram.</p> : null
    const startReview = () => setReview({ items: buildReview(progress, { seed: newSeedFor() }), i: 0, picked: null, right: 0 })
    const answer = (option) => {
        if (!review || review.picked) return
        const item = review.items[review.i]
        const ok = option === item.answer
        const next = reviewExpression(progress, item.key, ok)
        track('expressao_revista', { certa: ok ? 'sim' : 'nao' })
        saveProgress(next)
        setProgress(next)
        setReview({ ...review, picked: option, right: review.right + (ok ? 1 : 0) })
    }
    const nextItem = () => setReview(review.i + 1 < review.items.length ? { ...review, i: review.i + 1, picked: null } : { ...review, done: true })
    const langs = [...new Set(all.map((e) => e.lang).filter(Boolean))]
    const toReview = all.filter((e) => e.toReview).length
    const shown = filter === 'review' ? all.filter((e) => e.toReview) : filter === 'all' ? all : all.filter((e) => e.lang === filter)
    const chips = [['all', 'Todas'], ...langs.map((l) => [l, languageLabel(l)]), ...(toReview ? [['review', 'A rever']] : [])]
    const langCount = langs.length
    return (
        <Wrap className={inline ? 'flex w-full flex-col' : 'group mx-auto w-full max-w-md rounded-voice bg-card'}>
            {!inline && <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                <span>
                    <span className="block font-semibold">O teu caderno</span>
                    <span className="block text-sm text-muted-foreground">
                        {all.length} {all.length === 1 ? 'expressão' : 'expressões'}{langCount > 1 ? ` · ${langCount} línguas` : ''}{toReview ? ` · ${toReview} a rever` : ''}
                    </span>
                </span>
                <CaretDown size={18} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
            </summary>}
            <div className={`flex flex-col gap-3 ${inline ? '' : 'px-4 pb-4'}`}>
                {all.length >= 3 && !review && (
                    <button type="button" onClick={startReview}
                        className="flex min-h-[48px] items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground pressable">
                        {toReview ? `Rever ${Math.min(3, all.length)}, as que falhaste primeiro` : `Rever ${Math.min(3, all.length)} expressões`}
                    </button>
                )}
                {review && !review.done && review.items[review.i] && (() => {
                    const item = review.items[review.i]
                    return (
                        <section aria-label="Revisão rápida" className={`flex flex-col gap-2 rounded-voice ${soft} p-3`}>
                            <p className="text-xs text-muted-foreground">{review.i + 1} de {review.items.length} · o que quer dizer?</p>
                            <p className="text-lg font-semibold underline decoration-under decoration-dotted decoration-2 underline-offset-4" dir="auto">{item.phrase}</p>
                            {item.line && <p className="text-sm text-muted-foreground" dir="auto">«{item.line}»</p>}
                            <div className="flex flex-col gap-1.5">
                                {item.options.map((o) => {
                                    const isAnswer = review.picked && o === item.answer
                                    const isWrong = review.picked === o && o !== item.answer
                                    return (
                                        <button key={o} type="button" onClick={() => answer(o)} disabled={Boolean(review.picked)}
                                            className={`min-h-[44px] rounded-voice px-3 py-2 text-left font-serif text-[17px] leading-snug ${isAnswer ? 'bg-under text-background' : isWrong ? 'text-muted-foreground line-through' : 'bg-card text-tongue'}`}>
                                            {o}
                                        </button>
                                    )
                                })}
                            </div>
                            <p role="status" aria-live="polite" className="min-h-[1.25rem] text-sm">
                                {review.picked ? (review.picked === item.answer ? 'Certa. Fica no caderno.' : 'Esta volta na próxima vez.') : ''}
                            </p>
                            {review.picked && (
                                <button type="button" onClick={nextItem} className="min-h-[44px] rounded-full font-semibold shadow-[inset_0_0_0_1.5px_hsl(var(--border))]">
                                    {review.i + 1 < review.items.length ? 'Seguinte' : 'Ver como correu'}
                                </button>
                            )}
                        </section>
                    )
                })()}
                {review?.done && (
                    <div className={`flex items-center justify-between gap-3 rounded-voice ${soft} p-3`}>
                        <p className="font-semibold">Percebeste {review.right} de {review.items.length}.</p>
                        <button type="button" onClick={() => setReview(null)} className="min-h-[44px] rounded-full px-3 text-sm text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--border))]">Fechar</button>
                    </div>
                )}
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar o caderno">
                    {chips.map(([id, label]) => (
                        <button key={id} type="button" onClick={() => setFilter(id)} aria-pressed={filter === id}
                            className={`min-h-[44px] rounded-full px-3 text-sm ${filter === id ? 'bg-foreground font-medium text-background' : `${soft} text-muted-foreground`}`}>
                            {label}
                        </button>
                    ))}
                </div>
                <ul className="flex flex-col gap-2">
                    {shown.map((e) => (
                        <li key={`${e.phrase}-${e.title}`} className={`flex flex-col gap-0.5 rounded-voice ${soft} px-3 py-2.5`}>
                            <span className="font-semibold underline decoration-under decoration-dotted decoration-2 underline-offset-4" dir="auto">{e.phrase}</span>
                            <span className="font-serif text-[17px] leading-snug text-tongue" dir="auto">{e.meaning}</span>
                            {e.line && <span className="text-sm leading-snug text-muted-foreground" dir="auto">«{e.line}»</span>}
                            <span className="text-xs text-muted-foreground">
                                {[e.title, e.artist].filter(Boolean).join(' · ')}
                                {e.toReview && <span className="text-under"> · volta na próxima vez</span>}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        </Wrap>
    )
}
