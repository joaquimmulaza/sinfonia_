import React, { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { CHALLENGE_PARAM, encodeChallenge, gridText, summarize, together, wordContext } from '@/lib/challenge'
import { BADGES, SONG_LEVELS, monthSummary, notebookOf, streakOf, yearSummary } from '@/lib/progress'
import LevelMark from './LevelMark'
import { GO_HOME_EVENT, clearReply, pendingReply, startReply } from '@/lib/encontroReply'
import { encontroCard, monthCard, renderResultCard, resultCard } from '@/lib/challengeCard'
import { cardFileName } from '@/lib/shareCard'
import { canOpenShareMenu, copyText } from '@/lib/shareText'
import { ShareIcon, LinkIcon, Restart, DownloadIcon } from '../icons'

const SHAPE = 'M110 360V210A100 100 0 0 1 210 110H226A100 100 0 0 1 326 210V260A100 100 0 0 1 226 360Z'
const EASE = [0.23, 1, 0.32, 1]

function Shape({ result, i, reduce }) {
    const look = result === 'second' ? { fill: '#29C5F6' } : result === 'missed' ? { fill: 'none', stroke: '#B8BEDD' } : { fill: '#FFE45C' }
    return (
        <motion.svg viewBox="100 100 236 270" className="h-7 w-7" aria-hidden="true"
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: i % 2 ? 10 : -10 }} animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4, delay: reduce ? 0 : 0.35 + i * 0.05, ease: EASE }}>
            <path d={SHAPE} fill={look.fill} stroke={look.stroke} strokeWidth={look.stroke ? 18 : 0} />
        </motion.svg>
    )
}

const canShareFiles = (file) => { try { return Boolean(file && navigator.canShare?.({ files: [file] })) } catch { return false } }

function download(file) {
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// The end of a challenge: the result, what was learned, the progress, and the ways to share it.
// Sharing comes right here, at the high point; the friend link opens the same eight questions.
export default function ChallengeResult({ data, language, items, results, record, progress, seed, challenge, onStreakToggle, onAgain, onShowLyrics }) {
    const reduce = useReducedMotion()
    const summary = summarize(results)
    const [status, setStatus] = useState('')
    const [copied, setCopied] = useState('')
    const [format, setFormat] = useState('story')
    const [file, setFile] = useState(null)
    const [monthFile, setMonthFile] = useState(null)
    const month = useMemo(() => monthSummary(progress), [progress])
    // In December, the year in verses too.
    const year = useMemo(() => (month.month.endsWith('-12') ? yearSummary(progress) : null), [progress, month.month])
    const [yearFile, setYearFile] = useState(null)
    const streak = progress.streakOn !== false ? streakOf(progress.weeks) : null
    const { level } = record
    const songLevel = record.song?.after || null
    const songRose = Boolean(songLevel && record.song?.before !== songLevel && songLevel !== 'ouvi')
    const notebookCount = useMemo(() => notebookOf(progress).length, [progress])

    // Answering a friend's song with one of mine: the link says which song it answers.
    const reply = pendingReply()
    const replyingTo = challenge?.source !== 'friend' && reply && reply.title !== data?.title ? reply : null
    const link = data?.trackId
        ? `${window.location.origin}/?${CHALLENGE_PARAM}=${encodeChallenge({ trackId: data.trackId, language, seed, correct: summary.correct, total: summary.total, onTime: summary.onTime, title: data.title, artist: data.artist, results, replyTo: replyingTo })}`
        : null
    const song = [data?.title, data?.artist].filter(Boolean).join(' · ')
    const text = `${song} no Sinfonia: ${summary.correct}/${summary.total}${summary.onTime ? `, ${summary.onTime} na hora` : ''}\n${gridText(results)}${link ? '\nE tu, percebes esta?' : ''}`
    const toBeat = challenge?.source === 'friend' ? challenge.toBeat : null
    const encontro = toBeat?.results ? together(results, toBeat.results) : null

    // The pictures are made before the tap: phones open the share menu only straight after one.
    useEffect(() => {
        let cancelled = false
        setFile(null)
        const card = encontro ? encontroCard({ data, mine: results, theirs: toBeat.results, together: encontro }) : resultCard({ data, summary, results })
        renderResultCard(card, format)
            .then((b) => { if (!cancelled) setFile(new File([b], cardFileName({ title: data?.title }, `desafio-${format}`), { type: 'image/png' })) })
            .catch(() => {})
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [format])

    useEffect(() => {
        let cancelled = false
        renderResultCard(monthCard(month))
            .then((b) => { if (!cancelled) setMonthFile(new File([b], `sinfonia-${month.month}.png`, { type: 'image/png' })) })
            .catch(() => {})
        if (year?.plays) {
            renderResultCard(monthCard(year))
                .then((b) => { if (!cancelled) setYearFile(new File([b], `sinfonia-${year.year}.png`, { type: 'image/png' })) })
                .catch(() => {})
        }
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const markCopied = (which, message) => {
        setCopied(which)
        setStatus(message)
    }

    const share = async (raw, fallback) => {
        setStatus('')
        setCopied('')
        const payload = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v !== null))
        // On a phone the system menu is the share. On a computer that menu often rejects at once
        // with AbortError, and the old handler treated that as a cancel and showed nothing.
        if (canOpenShareMenu() && (!payload.files || canShareFiles(payload.files[0]))) {
            try {
                await navigator.share(payload)
                setStatus('Partilhado.')
                return
            } catch (error) {
                if (error?.name !== 'AbortError') setStatus('A partilha não abriu. O resultado foi copiado.')
            }
        }
        try {
            await fallback()
        } catch (error) {
            setCopied('')
            setStatus(error?.message || 'Não deu para copiar. Tenta outra vez.')
        }
    }

    const shareResult = () => share(
        { files: file ? [file] : undefined, text: link ? `${text}\n${link}` : text },
        async () => {
            if (file) download(file)
            await copyText(link ? `${text}\n${link}` : text)
            markCopied('result', 'Resultado copiado!')
        },
    )
    const downloadResult = () => {
        if (!file) return
        download(file)
        setCopied('')
        setStatus('Imagem guardada.')
    }
    const challengeFriend = () => share(
        { text: replyingTo ? `Respondo ao teu desafio de «${replyingTo.title}» com uma música na minha língua: ${song}. Percebi ${summary.correct} de ${summary.total}. E tu?` : `Desafio-te: ${song}. Percebi ${summary.correct} de ${summary.total}. E tu?`, url: link },
        async () => {
            await copyText(link || text)
            markCopied('link', 'Link copiado!')
        },
    ).then(() => { if (replyingTo) clearReply() })
    const answerWithMySong = () => {
        startReply({ title: data?.title, artist: data?.artist })
        window.dispatchEvent(new Event(GO_HOME_EVENT))
    }
    const shareMonth = () => share(
        { files: monthFile ? [monthFile] : undefined, text: month.expressions ? `Este mês percebi ${month.expressions} expressões em ${month.songs} músicas no Sinfonia.` : `O meu mês no Sinfonia: ${month.mastered} palavras dominadas em ${month.songs} músicas.` },
        async () => {
            if (!monthFile) throw new Error('A imagem do mês ainda não está pronta.')
            download(monthFile)
            setStatus('Imagem guardada.')
        },
    )

    const shareYear = () => share(
        { files: yearFile ? [yearFile] : undefined, text: `O meu ${year?.year} em versos no Sinfonia: ${year?.expressions || year?.mastered} ${year?.expressions ? 'expressões percebidas' : 'palavras dominadas'} em ${year?.songs} músicas.` },
        async () => {
            if (!yearFile) throw new Error('A imagem do ano ainda não está pronta.')
            download(yearFile)
            setStatus('Imagem guardada.')
        },
    )

    const listenItems = items.map((it, i) => ({ it, r: results[i] })).filter(({ it }) => it.type === 'listen')
    const meaningItems = items.map((it, i) => ({ it, r: results[i] })).filter(({ it }) => it.type === 'meaning')
    const missed = listenItems.filter(({ r }) => r === 'missed').length

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 pt-1 pb-4">
            <section aria-label="Resultado" className="flex flex-col items-center gap-2 text-center">
                <motion.p initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: EASE }}
                    className="text-6xl font-semibold tabular-nums leading-none">
                    {summary.correct} <span className="text-3xl text-muted-foreground">de {summary.total}</span>
                </motion.p>
                <p className="text-muted-foreground">
                    {summary.onTime ? `${summary.onTime} na hora` : 'Nenhuma na hora'}
                    {record.isBest ? (record.prevBest ? ' · o teu melhor nesta música' : '') : ` · o teu melhor é ${record.prevBest.correct} de ${record.prevBest.total}`}
                </p>
                {encontro ? (
                    <div className="flex flex-col items-center gap-1.5">
                        <p className="font-semibold text-under">Perceberam juntos {encontro.count} de {encontro.total}.</p>
                        <div className="flex flex-wrap justify-center gap-1.5" role="img" aria-label={`Perceberam juntos ${encontro.count} de ${encontro.total} perguntas`}>
                            {encontro.both.map((b, i) => <Shape key={i} result={b ? 'first' : 'missed'} i={i} reduce={reduce} />)}
                        </div>
                        <p className="text-xs text-muted-foreground">Amarelo: os dois perceberam. O teu amigo percebeu {toBeat.correct} de {toBeat.total}.</p>
                    </div>
                ) : toBeat?.correct != null && (
                    <p className="font-semibold text-under">
                        {`O teu amigo percebeu ${toBeat.correct} de ${toBeat.total}.`}
                    </p>
                )}
                <div className="mt-1 flex flex-wrap justify-center gap-1.5" role="img" aria-label={`Resultado por pergunta: ${summary.correct} certas de ${summary.total}`}>
                    {results.map((r, i) => <Shape key={i} result={r} i={i} reduce={reduce} />)}
                </div>
                <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                    Amarelo: certa à primeira. Azul: certa à segunda. Contorno: falhada.
                    {' '}Na hora: certa à primeira, antes da palavra ser cantada.
                </p>
            </section>

            <div className="flex flex-col gap-2">
                <div role="group" aria-label="Formato da imagem" className="grid grid-cols-2 rounded-full bg-card p-1">
                    {[['story', 'Story 9:16'], ['feed', 'Feed 4:5']].map(([id, label]) => (
                        <button key={id} type="button" aria-pressed={format === id} onClick={() => setFormat(id)}
                            className={`min-h-[44px] rounded-full text-sm font-medium transition-colors duration-200 ${format === id ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                            {label}
                        </button>
                    ))}
                </div>
                <button type="button" onClick={shareResult}
                    className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground pressable">
                    <ShareIcon size={20} /> {copied === 'result' ? 'Resultado copiado!' : 'Partilhar resultado'}
                </button>
                <button type="button" onClick={downloadResult} disabled={!file}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-full font-semibold shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable disabled:opacity-50">
                    <DownloadIcon size={20} /> Descarregar imagem
                </button>
                <button type="button" onClick={challengeFriend}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-full font-semibold shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable">
                    <LinkIcon size={20} /> {copied === 'link' ? 'Link copiado!' : toBeat ? 'Responder com o teu resultado' : 'Desafiar um amigo'}
                </button>
                {toBeat && (
                    <button type="button" onClick={answerWithMySong}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-full font-semibold text-tongue shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable">
                        Responder com uma música na tua língua
                    </button>
                )}
                <p role="status" className="min-h-[1.25rem] text-center text-sm text-muted-foreground">{status}</p>
                <button type="button" onClick={onAgain}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-card font-semibold hover:bg-accent">
                    <Restart size={18} /> Jogar de novo
                </button>
            </div>

            {(record.earned.length > 0 || songRose || record.newlyMastered.length > 0) && (
                <section aria-label="Novidades" className="flex flex-col gap-2 rounded-voice bg-under p-4 text-background">
                    {songRose && <p className="font-semibold">{songLevel === 'domino' ? 'Dominas esta música.' : 'Percebeste esta música.'}</p>}
                    {record.newlyMastered.length > 0 && <p>Dominaste: <span className="font-semibold">{record.newlyMastered.join(', ')}</span>. Acertaste em dois dias diferentes, por isso fica.</p>}
                    {record.earned.map((b) => <p key={b} className="font-semibold">Conquista: {BADGES[b]}</p>)}
                </section>
            )}

            <section aria-label="Palavras deste desafio" className="flex flex-col gap-1.5">
                <h3 className="text-sm text-muted-foreground">Palavras deste desafio</h3>
                {listenItems.map(({ it, r }) => {
                    const context = wordContext(data, it)
                    return (
                        <div key={`${it.lineIndex}-${it.wordIndex}`} className="flex flex-col gap-0.5 rounded-voice bg-card px-4 py-2.5">
                            <div className="flex items-baseline justify-between gap-3">
                                <span className="font-semibold" dir="auto">{it.answer}</span>
                                <span className={`shrink-0 text-sm ${r === 'missed' ? 'text-muted-foreground' : 'text-under'}`}>{r === 'missed' ? 'volta no próximo' : r === 'now' ? 'na hora' : 'certa'}</span>
                            </div>
                            {context.gloss && <span className="font-serif text-[15px] leading-snug text-tongue" dir="auto">{context.gloss}</span>}
                            {!context.gloss && context.translation && <span className="font-serif text-[15px] italic leading-snug text-tongue" dir="auto">{context.translation}</span>}
                            {context.verse && <span className="text-sm leading-snug text-muted-foreground" dir="auto">{context.verse}</span>}
                        </div>
                    )
                })}
                {meaningItems.map(({ it, r }) => (
                    <div key={it.phrase} className="flex flex-col gap-0.5 rounded-voice bg-card px-4 py-2.5">
                        <span className="font-semibold text-under" dir="auto">{it.phrase}</span>
                        <span className="font-serif text-[17px] leading-snug text-tongue" dir="auto">{it.answer}</span>
                        {r === 'missed' && <span className="text-sm text-muted-foreground">Falhada desta vez</span>}
                    </div>
                ))}
            </section>

            <section aria-label="O teu progresso" className="flex flex-col gap-3 rounded-voice bg-card p-4">
                <div className="flex items-center gap-3">
                    <LevelMark level={songLevel} size={36} />
                    <div className="min-w-0">
                        <h3 className="font-semibold">Nível desta música: {SONG_LEVELS[songLevel] || SONG_LEVELS.ouvi}</h3>
                        <p className="text-sm text-muted-foreground">
                            {songLevel === 'domino' ? 'Tudo certo, outra vez, noutro dia.' : songLevel === 'percebi' ? 'Para Domino: tudo certo outra vez, noutro dia.' : 'Para Percebi: 6 de 8 ou mais.'}
                        </p>
                    </div>
                </div>
                <p className="text-sm tabular-nums">
                    {level.mastered} {level.mastered === 1 ? 'palavra dominada' : 'palavras dominadas'} · {level.onTheWay} a caminho · {notebookCount} {notebookCount === 1 ? 'expressão' : 'expressões'} no caderno
                </p>
                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                    <p className="text-sm">
                        {streak ? (
                            <>{streak.weeks} {streak.weeks === 1 ? 'semana seguida' : 'semanas seguidas'}<span className="text-muted-foreground"> · uma semana sem jogar não a apaga</span></>
                        ) : <span className="text-muted-foreground">Sequência de semanas desligada</span>}
                    </p>
                    <button type="button" onClick={() => onStreakToggle(!streak)} aria-pressed={Boolean(streak)}
                        className="min-h-[44px] shrink-0 rounded-full px-3 text-sm text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--border))] hover:text-foreground">
                        {streak ? 'Desligar' : 'Ligar'}
                    </button>
                </div>
            </section>

            <section aria-label="A seguir" className="flex flex-col gap-2">
                <h3 className="text-sm text-muted-foreground">A seguir</h3>
                <button type="button" onClick={onAgain}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-card font-semibold hover:bg-accent">
                    <Restart size={18} /> {missed ? `Jogar outra vez, com as ${missed} falhadas primeiro` : 'Jogar outra vez, com outras palavras'}
                </button>
                <button type="button" onClick={onShowLyrics}
                    className="min-h-[48px] rounded-full font-medium text-muted-foreground hover:text-foreground">
                    Voltar à letra
                </button>
                {month.plays > 0 && (
                    <button type="button" onClick={shareMonth}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-full text-sm font-medium text-tongue">
                        <DownloadIcon size={18} /> Partilhar o resumo do mês ({month.expressions ? `${month.expressions} expressões` : `${month.mastered} dominadas`} em {month.songs} {month.songs === 1 ? 'música' : 'músicas'})
                    </button>
                )}
                {year?.plays > 0 && (
                    <button type="button" onClick={shareYear}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-full text-sm font-medium text-tongue">
                        <DownloadIcon size={18} /> Partilhar o meu {year.year} em versos
                    </button>
                )}
            </section>
        </div>
    )
}
