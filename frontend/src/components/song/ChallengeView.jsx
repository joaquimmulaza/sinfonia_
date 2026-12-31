import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { MAX_TRIES, buildChallenge, isRight, lineWords, newSeed, resultFor } from '@/lib/challenge'
import { loadProgress, saveProgress, missedWords, recordPlay } from '@/lib/progress'
import { noteChallengeDone } from '@/lib/layers'
import { track, trackUnderstood } from '@/lib/metrics'
import { DURATION, EASE_OUT } from '@/lib/motion'
import ChallengeResult from './ChallengeResult'
import { Restart } from '../icons'
export const REPLAY_LEAD = 1 // seconds before the line, so the ear catches the rhythm
export const SLOW_RATE = 0.75
const vibrate = (ms) => { try { navigator.vibrate?.(ms) } catch { /* not supported */ } }

const stamp = (seconds) => {
    if (seconds == null || !Number.isFinite(seconds)) return ''
    const total = Math.max(0, Math.floor(seconds))
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

// Watches the song without rendering with it: calls `check` with the position until it says it is done.
function whenClock(clock, check) {
    let stop = null
    let over = false
    const look = () => {
        if (over || !check(clock.peek())) return
        over = true
        stop?.()
    }
    stop = clock.subscribe(look)
    look()
    return () => { over = true; stop() }
}

// Percebido already explained the challenge. Mounting this starts the eight questions.
export default function ChallengeView({ data, language, timed, clock, playing, controls, challenge, onShowLyrics, onStage, onExcerpt }) {
    const reduce = useReducedMotion()
    const rootRef = useRef(null)
    const [stage, setStage] = useState(challenge ? 'intro' : 'intro')
    const [seed, setSeed] = useState(() => challenge?.seed || newSeed())
    const [items, setItems] = useState([])
    const [index, setIndex] = useState(0)
    const [tries, setTries] = useState(0)
    const [wrong, setWrong] = useState([])
    const [feedback, setFeedback] = useState(null)
    const [results, setResults] = useState([])
    const [waiting, setWaiting] = useState(false)
    const [replay, setReplay] = useState(null)
    const [heardAgain, setHeardAgain] = useState(false)
    const [record, setRecord] = useState(null)
    const [progress, setProgress] = useState(loadProgress)
    const nextTimer = useRef(0)
    const landed = useRef(false)

    const preview = useMemo(() => buildChallenge(data, { seed, missed: missedWords(progress), timed }), [data, seed, progress, timed])
    const booted = useRef(false)

    const item = items[index]
    const done = feedback?.kind === 'right' || feedback?.kind === 'reveal'

    useEffect(() => { onStage?.(stage) }, [stage, onStage])
    useEffect(() => { onExcerpt?.(stage === 'play' ? item?.start ?? null : null) }, [stage, item, onExcerpt])
    useEffect(() => () => clearTimeout(nextTimer.current), [])
    useEffect(() => { if (stage === 'play') rootRef.current?.focus() }, [stage, index])

    const start = (withSeed = seed) => {
        const list = buildChallenge(data, { seed: withSeed, missed: missedWords(progress), timed })
        setItems(list)
        setIndex(0)
        setResults([])
        setTries(0)
        setWrong([])
        setFeedback(null)
        setWaiting(false)
        setReplay(null)
        setHeardAgain(false)
        setRecord(null)
        setStage('play')
        const first = list[0]
        if (timed && first?.type === 'listen' && first.start !== null) {
            controls.seekTo(Math.max(0, first.start - 4))
            controls.play()
        }
    }

    useEffect(() => {
        if (booted.current) return
        booted.current = true
        if (!preview.length) { setStage('empty'); return }
        start()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
        if (stage !== 'play' || !timed || item?.type !== 'listen' || item.start === null || done) return
        const t = clock.get()
        if (t > item.end + 1 || t < item.start - 12) {
            controls.seekTo(Math.max(0, item.start - 3))
            controls.play()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stage, index])

    useEffect(() => {
        if (stage !== 'play' || !timed || item?.type !== 'listen' || done || waiting || replay) return undefined
        if (!playing) return undefined
        return whenClock(clock, (time) => {
            if (time < item.end) return false
            controls.pause()
            setWaiting(true)
            return true
        })
    }, [stage, timed, item, done, waiting, replay, playing, clock, controls])

    const replayLine = (slow = false) => {
        if (!timed || item?.type !== 'listen' || item.start === null || done) return
        controls.setRate?.(slow ? SLOW_RATE : 1)
        controls.seekTo(Math.max(0, item.start - REPLAY_LEAD))
        controls.play()
        setWaiting(false)
        setHeardAgain(true)
        landed.current = false
        setReplay({ until: item.end, slow })
    }

    useEffect(() => {
        if (!replay) return undefined
        return whenClock(clock, (time) => {
            if (time < replay.until) { landed.current = true; return false }
            if (!landed.current) return false
            controls.pause()
            controls.setRate?.(1)
            setReplay(null)
            setWaiting(true)
            return true
        })
    }, [replay, clock, controls])

    const finish = (allResults) => {
        const out = recordPlay(progress, { data, items, results: allResults, language, source: challenge?.source || null, theirs: challenge?.source === 'friend' ? challenge?.toBeat?.results : null })
        saveProgress(out.progress)
        noteChallengeDone({ friend: challenge?.source === 'friend' })
        try { globalThis.localStorage?.removeItem('sinfonia:desafio:diario') } catch { /* blocked */ }
        setProgress(out.progress)
        setRecord(out)
        setStage('result')
        const source = challenge?.source
        track('desafio_feito', { nivel: out.song?.after || 'ouvi', origem: source === 'friend' ? 'convite' : source === 'weekly' ? 'semana' : 'musica' })
        trackUnderstood('desafio')
        if (source === 'friend') track('convite_feito', { tipo: challenge?.replyTo ? 'encontro' : 'desafio' })
    }

    const goNext = (allResults) => {
        clearTimeout(nextTimer.current)
        nextTimer.current = setTimeout(() => {
            if (index + 1 >= items.length) { finish(allResults); return }
            setIndex(index + 1)
            setReplay(null)
            setHeardAgain(false)
            setTries(0)
            setWrong([])
            setFeedback(null)
        }, reduce ? 600 : 1100)
    }

    const answer = (value) => {
        if (!item || done || !value?.trim()) return
        const attempt = tries + 1
        setTries(attempt)
        if (isRight(item, value)) {
            vibrate(10)
            const r = resultFor({ right: true, tries: attempt, answeredAt: timed && !heardAgain ? clock.get() : null, item })
            const all = [...results, r]
            setResults(all)
            setFeedback({ kind: 'right', result: r })
            if (replay) { setReplay(null); controls.setRate?.(1) }
            if (waiting) { setWaiting(false); controls.play() }
            goNext(all)
            return
        }
        setWrong((w) => [...w, value])
        if (attempt >= MAX_TRIES) {
            const all = [...results, 'missed']
            setResults(all)
            setFeedback({ kind: 'reveal' })
            if (replay) { setReplay(null); controls.setRate?.(1) }
            if (waiting) { setWaiting(false); controls.play() }
            goNext(all)
        } else {
            setFeedback({ kind: 'again' })
        }
    }

    const onKeyDown = (e) => {
        if (stage !== 'play' || !item) return
        if (e.metaKey || e.ctrlKey || e.altKey) return
        const tag = e.target?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return
        if (!rootRef.current?.contains(e.target) && e.target !== rootRef.current) return
        if (e.key === 'r' || e.key === 'R') { e.preventDefault(); replayLine(false); return }
        if (e.key === 'l' || e.key === 'L') { e.preventDefault(); replayLine(true); return }
        const n = Number(e.key)
        if (n >= 1 && n <= item.options.length) answer(item.options[n - 1])
    }

    if (stage === 'result' && record) {
        return (
            <ChallengeResult data={data} language={language} items={items} results={results} record={record}
                progress={progress} seed={seed} challenge={challenge}
                onAgain={() => { const s = newSeed(); setSeed(s); start(s) }}
                onShowLyrics={onShowLyrics} />
        )
    }

    const toBeat = challenge?.toBeat
    const banners = (
        <>
            {challenge?.replyTo?.title && (
                <p className="rounded-voice bg-card px-4 py-3 font-semibold">
                    O teu amigo respondeu ao teu desafio de «{challenge.replyTo.title}» com esta música, na língua dele.
                </p>
            )}
            {challenge?.source === 'friend' && toBeat?.correct != null && (
                <p className="rounded-voice bg-card px-4 py-3 font-semibold text-under">
                    Um amigo desafiou-te: fez {toBeat.correct} de {toBeat.total}{toBeat.onTime ? `, ${toBeat.onTime} na hora` : ''}. Vamos ver o que percebem os dois.
                </p>
            )}
            {challenge?.source === 'weekly' && (
                <p className="rounded-voice bg-card px-4 py-3 font-semibold text-under">Desafio da semana: as mesmas perguntas para toda a gente.</p>
            )}
        </>
    )

    if (stage === 'empty' || (!item && stage !== 'play')) {
        return (
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 pt-1">
                {banners}
                {stage === 'empty' && <p className="text-muted-foreground">Esta letra é curta demais para um desafio.</p>}
            </div>
        )
    }

    if (!item) return null
    const line = data.lyrics[item.lineIndex]?.text || ''
    const translation = data.translation?.[item.lineIndex]?.text
    const kindLabel = item.type === 'listen' ? (timed ? 'Ouvir' : 'Ler') : 'Perceber'
    const showTranslation = item.type === 'listen' && (!timed || done || feedback?.kind === 'again')
    const canReplay = timed && item.type === 'listen' && item.start !== null && !done
    const excerpt = stamp(item.start)

    return (
        <div ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown}
            className="mx-auto flex h-full min-h-0 w-full max-w-2xl flex-1 flex-col outline-none">
            {banners}
            <div className="flex gap-1.5 pt-1" aria-hidden="true">
                {items.map((_, i) => {
                    const r = results[i]
                    const cls = r === 'now' || r === 'first' ? 'bg-under' : r === 'second' ? 'bg-tongue' : r === 'missed' ? 'bg-border shadow-[inset_0_0_0_1.5px_hsl(var(--muted-foreground))]' : i === index ? 'bg-foreground' : 'bg-border'
                    return <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-150 ${cls}`} />
                })}
            </div>
            <p className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                <span>{kindLabel} · {index + 1} de {items.length}</span>
                <span className="flex items-center gap-2">
                    {excerpt ? <span className="rounded-full bg-card px-2 py-0.5 text-xs tabular-nums">{excerpt}</span> : null}
                    {replay ? <span className="font-medium text-tongue">{replay.slow ? 'A repetir devagar' : 'A repetir o verso'}</span>
                        : waiting && <span className="font-medium text-under">À tua espera</span>}
                </span>
            </p>

            <div className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto py-3">
            <AnimatePresence mode="wait">
                <motion.div key={index} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, transition: { duration: DURATION.exit, ease: EASE_OUT } }} transition={{ duration: DURATION.enter, ease: EASE_OUT }} className="flex flex-col gap-3">
                    {item.type === 'listen' ? (
                        <>
                            <p className="text-[1.375rem] font-semibold leading-snug" dir="auto">
                                {lineWords(line).map((w, i) => (
                                    <React.Fragment key={i}>
                                        {i > 0 && ' '}
                                        {i === item.wordIndex ? (
                                            <span>{w.before}
                                                <span className={`inline-block min-w-[3.5em] border-b-[3px] border-under text-center ${done ? 'text-under' : 'text-transparent'}`}
                                                    aria-label={done ? item.answer : 'palavra em falta'}>{done ? w.word : '____'}</span>
                                                {w.after}</span>
                                        ) : w.raw}
                                    </React.Fragment>
                                ))}
                            </p>
                            {showTranslation && translation && <p className="font-serif text-lg italic leading-snug text-tongue" dir="auto">{translation}</p>}
                        </>
                    ) : (
                        <>
                            <p className="text-muted-foreground">Neste verso, o que quer dizer <span className="font-semibold text-under" dir="auto">{item.phrase}</span>?</p>
                            <p className="text-xl font-semibold leading-snug" dir="auto">{line}</p>
                        </>
                    )}
                </motion.div>
            </AnimatePresence>
            </div>

            <div className="flex shrink-0 flex-col gap-2">
            {canReplay && (
                <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => replayLine(false)} aria-keyshortcuts="R"
                        className="flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable hover:bg-card">
                        <Restart size={16} /> Ouvir outra vez
                    </button>
                    <button type="button" onClick={() => replayLine(true)} aria-keyshortcuts="L"
                        className="flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full px-2 text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable hover:bg-card">
                        Mais devagar
                    </button>
                </div>
            )}

            <p role="status" aria-live="polite" className="min-h-[1.25rem] text-[15px] text-muted-foreground">
                {feedback?.kind === 'right' && (feedback.result === 'now'
                    ? <><span className="mr-2 rounded-full bg-under px-2.5 py-0.5 text-sm font-semibold text-background">Na hora</span>Certo antes de ser cantada.</>
                    : feedback.result === 'second' ? 'Certo à segunda.' : 'Certo.')}
                {feedback?.kind === 'again' && (item.type === 'listen' ? 'Ainda não. Ouve outra vez e tenta de novo.' : 'Ainda não. Lê o verso outra vez.')}
                {feedback?.kind === 'reveal' && (item.type === 'listen'
                    ? <>Era <span className="font-semibold text-under">{item.answer}</span>. Volta no próximo desafio.</>
                    : <>A certa está marcada. Volta no próximo desafio.</>)}
            </p>

            {item.type === 'meaning' && done && (
                <p className="rounded-voice bg-card p-3 font-serif text-lg leading-snug" dir="auto">{item.full}</p>
            )}

            <div className={`grid gap-2 ${item.type === 'listen' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {item.options.map((opt, i) => {
                    const isAnswer = isRight(item, opt)
                    const picked = wrong.includes(opt)
                    const state = done && isAnswer ? (feedback.kind === 'reveal' ? 'shown' : 'right') : picked ? 'wrong' : 'idle'
                    return (
                        <button key={opt} type="button" disabled={done || picked} onClick={() => answer(opt)}
                            aria-keyshortcuts={String(i + 1)}
                            className={`flex min-h-[52px] items-center gap-2 rounded-voice px-4 py-3 text-left pressable ${
                                item.type === 'listen' ? 'justify-center text-center text-lg font-semibold' : 'text-[15px] leading-snug'} ${
                                state === 'right' ? (feedback.result === 'second' ? 'bg-card text-tongue shadow-[inset_0_0_0_2px_hsl(var(--tongue))]' : 'bg-card text-under shadow-[inset_0_0_0_2px_hsl(var(--under))]')
                                    : state === 'shown' ? 'bg-card shadow-[inset_0_0_0_2px_hsl(var(--under))]'
                                        : state === 'wrong' ? 'bg-card text-[#B8BEDD] line-through' : 'bg-card hover:bg-accent'}`}>
                            {state === 'right' && <span aria-hidden="true">✓</span>}
                            <span dir="auto">{opt}</span>
                        </button>
                    )
                })}
            </div>
            </div>
        </div>
    )
}
