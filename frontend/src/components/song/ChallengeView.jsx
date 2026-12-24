import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { MAX_TRIES, buildChallenge, isRight, lineWords, newSeed, resultFor } from '@/lib/challenge'
import { loadProgress, saveProgress, missedWords, recordPlay, songKey, streakOf, levelOf } from '@/lib/progress'
import ChallengeResult from './ChallengeResult'
import { Restart } from '../icons'

const EASE = [0.23, 1, 0.32, 1]
const MODE_KEY = 'sinfonia:desafio-modo'
const readMode = () => { try { return localStorage.getItem(MODE_KEY) === 'type' ? 'type' : 'choose' } catch { return 'choose' } }
export const REPLAY_LEAD = 1 // seconds before the line, so the ear catches the rhythm
export const SLOW_RATE = 0.75
const vibrate = (ms) => { try { navigator.vibrate?.(ms) } catch { /* not supported */ } }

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

// The tab "Desafio": eight questions about the song, then the result to share.
// Listening questions follow the song: the line with a gap comes up as it is sung, and if the line
// ends before an answer the song waits. Without sound or line times they are read instead.
export default function ChallengeView({ data, language, timed, clock, playing, controls, challenge, onShowLyrics }) {
    const reduce = useReducedMotion()
    const [mode, setModeState] = useState(readMode)
    const [stage, setStage] = useState('intro') // intro, play, result
    const [seed, setSeed] = useState(() => challenge?.seed || newSeed())
    const [items, setItems] = useState([])
    const [index, setIndex] = useState(0)
    const [tries, setTries] = useState(0)
    const [wrong, setWrong] = useState([])
    const [typed, setTyped] = useState('')
    const [feedback, setFeedback] = useState(null) // { kind, text }
    const [results, setResults] = useState([])
    const [waiting, setWaiting] = useState(false)
    const [replay, setReplay] = useState(null) // { until, slow } while the line plays again
    const [heardAgain, setHeardAgain] = useState(false) // "na hora" counts only on the first hearing
    const [record, setRecord] = useState(null)
    const [progress, setProgress] = useState(loadProgress)
    const nextTimer = useRef(0)
    const landed = useRef(false) // whether the jump back of a replay has happened

    const setMode = (m) => { setModeState(m); try { localStorage.setItem(MODE_KEY, m) } catch { /* ignore */ } }
    const preview = useMemo(() => buildChallenge(data, { seed, missed: missedWords(progress), timed }), [data, seed, progress, timed])
    const meaningReady = !data?.pending?.meaning
    const best = progress.best?.[songKey(data)]
    const streak = progress.streakOn !== false ? streakOf(progress.weeks) : null
    const level = levelOf(progress.words)

    const item = items[index]
    const done = feedback?.kind === 'right' || feedback?.kind === 'reveal'

    useEffect(() => () => clearTimeout(nextTimer.current), [])

    const start = (withSeed = seed) => {
        const list = buildChallenge(data, { seed: withSeed, missed: missedWords(progress), timed })
        setItems(list)
        setIndex(0)
        setResults([])
        setTries(0)
        setWrong([])
        setTyped('')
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

    // A listening question's moment: bring the song to it, and wait if the line ends unanswered.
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

    // "Ouvir outra vez": back to just before the line, play it (slower if asked) and stop at its end.
    // The line was just heard, so it is loaded and the jump lands where it should.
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
        // Only stop once the jump back has landed: the player's clock can lag a moment behind the seek.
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
        // The daily streak (PR #45) is gone: only the weekly one, with a week of grace, stays.
        try { globalThis.localStorage?.removeItem('sinfonia:desafio:diario') } catch { /* blocked */ }
        setProgress(out.progress)
        setRecord(out)
        setStage('result')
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
            setTyped('')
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
            setTyped('')
        }
    }

    // Number keys 1 to 4 pick an option.
    useEffect(() => {
        if (stage !== 'play' || !item) return undefined
        const onKey = (e) => {
            if (e.metaKey || e.ctrlKey || e.altKey || e.target?.tagName === 'INPUT') return
            if (e.key === 'r' || e.key === 'R') { replayLine(false); return }
            if (e.key === 'l' || e.key === 'L') { replayLine(true); return }
            const n = Number(e.key)
            if (n >= 1 && n <= item.options.length && !(mode === 'type' && item.type === 'listen')) answer(item.options[n - 1])
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    })

    if (stage === 'result' && record) {
        return (
            <ChallengeResult data={data} language={language} items={items} results={results} record={record}
                progress={progress} seed={seed} challenge={challenge}
                onStreakToggle={(on) => { const p = { ...progress, streakOn: on }; saveProgress(p); setProgress(p) }}
                onAgain={() => { const s = newSeed(); setSeed(s); start(s) }}
                onShowLyrics={onShowLyrics} />
        )
    }

    if (stage === 'intro') {
        const listen = preview.filter((q) => q.type === 'listen').length
        const meaning = preview.length - listen
        const toBeat = challenge?.toBeat
        return (
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 pt-1">
                {challenge?.replyTo?.title && (
                    <p className="rounded-voice bg-card px-4 py-3 font-semibold">
                        O teu amigo respondeu ao teu desafio de «{challenge.replyTo.title}» com esta música, na língua dele.
                    </p>
                )}
                {challenge?.source === 'friend' && toBeat?.correct != null && (
                    <p className="rounded-voice bg-under px-4 py-3 font-semibold text-background">
                        Um amigo desafiou-te: fez {toBeat.correct} de {toBeat.total}{toBeat.onTime ? `, ${toBeat.onTime} na hora` : ''}. Vamos ver o que percebem os dois.
                    </p>
                )}
                {challenge?.source === 'weekly' && (
                    <p className="rounded-voice bg-under px-4 py-3 font-semibold text-background">Desafio da semana: as mesmas perguntas para toda a gente.</p>
                )}
                <h2 className="text-2xl font-semibold leading-tight">Percebeste esta música?</h2>
                {preview.length ? (
                    <p className="text-muted-foreground">
                        {listen} {listen === 1 ? 'palavra' : 'palavras'} para {timed ? 'ouvir' : 'ler'}
                        {meaning ? ` e ${meaning} expressões para perceber` : ''}. {timed ? 'A música vai até cada verso e espera por ti.' : 'Sem som, a tradução serve de pista.'}
                    </p>
                ) : (
                    <p className="text-muted-foreground">Esta letra é curta demais para um desafio.</p>
                )}
                {!meaningReady && <p className="text-sm text-muted-foreground">O sentido ainda está a chegar: por agora as perguntas são todas de ouvir.</p>}
                <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-voice bg-card p-3">
                        <p className="text-xl font-semibold tabular-nums">{best ? `${best.correct}/${best.total}` : '—'}</p>
                        <p className="text-xs text-muted-foreground">Melhor nesta música</p>
                    </div>
                    <div className="rounded-voice bg-card p-3">
                        <p className="text-xl font-semibold tabular-nums">{level.level}</p>
                        <p className="text-xs text-muted-foreground">Nível · {level.mastered} dominadas</p>
                    </div>
                    <div className="rounded-voice bg-card p-3">
                        <p className="text-xl font-semibold tabular-nums">{streak ? streak.weeks : '—'}</p>
                        <p className="text-xs text-muted-foreground">{streak ? (streak.weeks === 1 ? 'semana seguida' : 'semanas seguidas') : 'Sequência desligada'}</p>
                    </div>
                </div>
                <div role="group" aria-label="Como responder" className="grid grid-cols-2 rounded-full bg-card p-1">
                    {[['choose', 'Escolher'], ['type', 'Escrever']].map(([id, label]) => (
                        <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}
                            className={`min-h-[44px] rounded-full text-sm font-medium transition-colors duration-200 ${mode === id ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                            {label}
                        </button>
                    ))}
                </div>
                <button type="button" disabled={!preview.length} onClick={() => start()}
                    className="min-h-[52px] rounded-full bg-primary text-lg font-semibold text-primary-foreground pressable disabled:opacity-50">
                    Começar o desafio
                </button>
            </div>
        )
    }

    if (!item) return null
    const line = data.lyrics[item.lineIndex]?.text || ''
    const translation = data.translation?.[item.lineIndex]?.text
    const kindLabel = item.type === 'listen' ? (timed ? 'Ouvir' : 'Ler') : 'Perceber'
    const showTranslation = item.type === 'listen' && (!timed || done || feedback?.kind === 'again')
    const canReplay = timed && item.type === 'listen' && item.start !== null && !done

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 pt-1">
            <div className="flex gap-1.5" aria-hidden="true">
                {items.map((_, i) => {
                    const r = results[i]
                    const cls = r === 'now' || r === 'first' ? 'bg-under' : r === 'second' ? 'bg-tongue' : r === 'missed' ? 'bg-border shadow-[inset_0_0_0_1.5px_hsl(var(--muted-foreground))]' : i === index ? 'bg-foreground' : 'bg-border'
                    return <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-200 ${cls}`} />
                })}
            </div>
            <p className="flex justify-between text-sm text-muted-foreground">
                <span>{kindLabel} · {index + 1} de {items.length}</span>
                {replay ? <span className="font-medium text-tongue">{replay.slow ? 'A repetir devagar' : 'A repetir o verso'}</span>
                    : waiting && <span className="font-medium text-under">À tua espera</span>}
            </p>

            <AnimatePresence mode="wait">
                <motion.div key={index} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0.15 } }} transition={{ duration: 0.25, ease: EASE }} className="flex flex-col gap-3">
                    {item.type === 'listen' ? (
                        <>
                            <p className="text-[1.375rem] font-semibold leading-snug" dir="auto">
                                {lineWords(line).map((w, i) => (
                                    <React.Fragment key={i}>
                                        {i > 0 && ' '}
                                        {i === item.wordIndex ? (
                                            <span>{w.before}{canReplay ? (
                                                <button type="button" onClick={() => replayLine(false)} aria-label="Palavra em falta: ouvir o verso outra vez"
                                                    className="inline-flex min-h-[44px] min-w-[3.5em] items-center justify-center gap-1 border-b-[3px] border-under px-1 align-baseline text-under pressable">
                                                    <span aria-hidden="true" className="text-sm">▶</span><span aria-hidden="true" className="text-transparent">____</span>
                                                </button>
                                            ) : (
                                                <span className={`inline-block min-w-[3.5em] border-b-[3px] border-under text-center ${done ? 'text-under' : 'text-transparent'}`}
                                                    aria-label={done ? item.answer : 'palavra em falta'}>{done ? w.word : '____'}</span>
                                            )}{w.after}</span>
                                        ) : w.raw}
                                    </React.Fragment>
                                ))}
                            </p>
                            {showTranslation && translation && <p className="font-serif text-lg italic leading-snug text-tongue" dir="auto">{translation}</p>}
                            {canReplay && (
                                <div className="grid grid-cols-2 gap-2">
                                    <button type="button" onClick={() => replayLine(false)} aria-keyshortcuts="R"
                                        className="flex min-h-[44px] items-center justify-center gap-2 rounded-full text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable hover:bg-card">
                                        <Restart size={16} /> Ouvir outra vez
                                    </button>
                                    <button type="button" onClick={() => replayLine(true)} aria-keyshortcuts="L"
                                        className="flex min-h-[44px] items-center justify-center gap-2 rounded-full text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable hover:bg-card">
                                        Mais devagar
                                    </button>
                                </div>
                            )}
                        </>
                    ) : (
                        <>
                            <p className="text-muted-foreground">Neste verso, o que quer dizer <span className="font-semibold text-under" dir="auto">{item.phrase}</span>?</p>
                            <p className="text-xl font-semibold leading-snug" dir="auto">{line}</p>
                        </>
                    )}
                </motion.div>
            </AnimatePresence>

            <p role="status" aria-live="polite" className="min-h-[1.5rem] text-[15px] text-muted-foreground">
                {feedback?.kind === 'right' && (feedback.result === 'now'
                    ? <><span className="mr-2 rounded-full bg-under px-2.5 py-0.5 text-sm font-semibold text-background">Na hora</span>Certo antes de ser cantada.</>
                    : feedback.result === 'second' ? 'Certo à segunda.' : 'Certo.')}
                {feedback?.kind === 'again' && (item.type === 'listen' ? 'Ainda não. Ouve outra vez e tenta de novo.' : 'Ainda não. Lê o verso outra vez.')}
                {feedback?.kind === 'reveal' && (item.type === 'listen'
                    ? <>Era <span className="font-semibold text-under">{item.answer}</span>. Volta no próximo desafio.</>
                    : <>A certa está marcada. Isto custou, por isso fica.</>)}
            </p>

            {item.type === 'meaning' && done && (
                <p className="rounded-voice bg-card p-3 font-serif text-lg leading-snug" dir="auto">{item.full}</p>
            )}

            {item.type === 'listen' && mode === 'type' ? (
                <form onSubmit={(e) => { e.preventDefault(); answer(typed) }} className="flex gap-2">
                    <label htmlFor="challenge-typed" className="sr-only">Escreve a palavra em falta</label>
                    <input id="challenge-typed" value={typed} onChange={(e) => setTyped(e.target.value)} disabled={done} autoComplete="off" autoCapitalize="off" spellCheck={false}
                        placeholder="Escreve a palavra" dir="auto"
                        className="min-h-[52px] min-w-0 flex-1 rounded-voice bg-card px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    <button type="submit" disabled={done || !typed.trim()}
                        className="min-h-[52px] rounded-full bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">Confirmar</button>
                </form>
            ) : (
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
                                    state === 'right' ? (feedback.result === 'second' ? 'bg-tongue text-background' : 'bg-under text-background')
                                        : state === 'shown' ? 'bg-card shadow-[inset_0_0_0_2px_hsl(var(--under))]'
                                            : state === 'wrong' ? 'bg-card line-through opacity-40' : 'bg-card hover:bg-accent'}`}>
                                {state === 'right' && <span aria-hidden="true">✓</span>}
                                <span dir="auto">{opt}</span>
                            </button>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
