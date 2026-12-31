import React, { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { challengeUrl, encodeChallenge, summarize, together, wordContext } from '@/lib/challenge'
import { inviteMessage } from '@/lib/invite'
import { BADGES } from '@/lib/progress'
import { GO_HOME_EVENT, clearReply, pendingReply, startReply } from '@/lib/encontroReply'
import { encontroCard, renderResultCard, resultCard } from '@/lib/challengeCard'
import { track } from '@/lib/metrics'
import { cardFileName } from '@/lib/shareCard'
import { canOpenShareMenu, copyText } from '@/lib/shareText'
import { ShareIcon, LinkIcon, Restart, DownloadIcon } from '../icons'
import { DURATION, EASE_OUT } from '@/lib/motion'
import { dismissNote, loadLayers, noteDismissed, NOTES } from '@/lib/layers'
import { DOMINO_RULE, LevelHelp } from './PercebidoView'
import LevelMark from './LevelMark'
import OnceNote from '../home/OnceNote'

const SHAPE = 'M110 360V210A100 100 0 0 1 210 110H226A100 100 0 0 1 326 210V260A100 100 0 0 1 226 360Z'

function Shape({ result, i, reduce }) {
    const look = result === 'second' ? { fill: '#29C5F6' } : result === 'missed' ? { fill: 'none', stroke: '#B8BEDD' } : { fill: '#FFE45C' }
    return (
        <motion.svg viewBox="100 100 236 270" className="h-7 w-7" aria-hidden="true"
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: i % 2 ? 10 : -10 }} animate={{ opacity: 1, x: 0 }}
            transition={{ duration: DURATION.reveal, delay: reduce ? 0 : 0.35 + i * 0.05, ease: EASE_OUT }}>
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

function replayLabel(missed) {
    if (missed === 1) return 'Jogar outra vez, com a falhada primeiro'
    if (missed >= 2) return `Jogar outra vez, com as ${missed} falhadas primeiro`
    return 'Jogar outra vez, com outras palavras'
}

// The end of a challenge. Same order on a phone and on a computer:
// grid, words, Partilhar, Mais, Voltar à letra.
export default function ChallengeResult({ data, language, items, results, record, seed, challenge, onAgain, onShowLyrics }) {
    const reduce = useReducedMotion()
    const summary = summarize(results)
    const [status, setStatus] = useState('')
    const [copied, setCopied] = useState('')
    const [format, setFormat] = useState('story')
    const [file, setFile] = useState(null)
    const songLevel = record.song?.after || null
    const songRose = Boolean(songLevel && record.song?.before !== songLevel && songLevel !== 'ouvi')
    const [layers, setLayers] = useState(() => loadLayers())
    const [help, setHelp] = useState(false)
    const firstChallenge = layers.challengesDone <= 1
    const friendArrival = challenge?.source === 'friend'

    const reply = pendingReply()
    const replyingTo = challenge?.source !== 'friend' && reply && reply.title !== data?.title ? reply : null
    const code = data?.trackId
        ? encodeChallenge({ trackId: data.trackId, language, seed, correct: summary.correct, total: summary.total, onTime: summary.onTime, title: data.title, artist: data.artist, results, replyTo: replyingTo, shareLocale: 'pt' })
        : null
    const link = code ? challengeUrl(window.location.origin, code) : null
    const song = [data?.title, data?.artist].filter(Boolean).join(' · ')
    const shareText = `${song} no Sinfonia: ${summary.correct} de ${summary.total}${link ? `\n${link}` : ''}`
    const friendText = inviteMessage({
        shareLocale: 'pt', language, title: data?.title, artist: data?.artist, correct: summary.correct, total: summary.total, link, replyTo: replyingTo,
    })
    const toBeat = challenge?.source === 'friend' ? challenge.toBeat : null
    const encontro = toBeat?.results ? together(results, toBeat.results) : null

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

    const markCopied = (which, message) => {
        setCopied(which)
        setStatus(message)
    }

    const share = async (raw, fallback, onShared) => {
        setStatus('')
        setCopied('')
        const payload = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v !== null))
        if (canOpenShareMenu() && (!payload.files || canShareFiles(payload.files[0]))) {
            try {
                await navigator.share(payload)
                setStatus('Partilhado.')
                onShared?.()
                return
            } catch (error) {
                if (error?.name !== 'AbortError') setStatus('A partilha não abriu. A mensagem foi copiada.')
            }
        }
        try {
            await fallback()
            onShared?.()
        } catch (error) {
            setCopied('')
            setStatus(error?.message || 'Não deu para copiar. Tenta outra vez.')
        }
    }

    const shareResult = () => share(
        { files: file ? [file] : undefined, text: shareText },
        async () => {
            if (file) download(file)
            await copyText(shareText)
            markCopied('result', 'Mensagem copiada!')
        },
        () => track('cartao_partilhado', { tipo: 'resultado', formato: format, acao: 'partilhar' }),
    )
    const downloadResult = () => {
        if (!file) return
        download(file)
        setCopied('')
        setStatus('Imagem guardada.')
        track('cartao_partilhado', { tipo: 'resultado', formato: format, acao: 'descarregar' })
    }
    const challengeFriend = () => share(
        { text: friendText },
        async () => {
            await copyText(friendText)
            markCopied('link', 'Mensagem copiada!')
        },
        () => track('convite_criado', { tipo: replyingTo ? 'encontro' : 'desafio' }),
    ).then(() => { if (replyingTo) clearReply() })
    const answerWithMySong = () => {
        startReply({ title: data?.title, artist: data?.artist })
        window.dispatchEvent(new Event(GO_HOME_EVENT))
    }

    const listenItems = items.map((it, i) => ({ it, r: results[i] })).filter(({ it }) => it.type === 'listen')
    const meaningItems = items.map((it, i) => ({ it, r: results[i] })).filter(({ it }) => it.type === 'meaning')
    const missed = results.filter((r) => r === 'missed').length

    return (
        <div className="mx-auto flex h-full min-h-0 w-full max-w-2xl flex-1 flex-col">
            <section aria-label="Resultado" className="flex shrink-0 flex-col items-center gap-1.5 text-center">
                <motion.p initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: DURATION.reveal, ease: EASE_OUT }}
                    className="text-5xl font-semibold tabular-nums leading-none">
                    {summary.correct} <span className="text-3xl text-muted-foreground">de {summary.total}</span>
                </motion.p>
                <p className="text-muted-foreground">
                    {summary.onTime ? `${summary.onTime} na hora` : 'Nenhuma na hora'}
                    {record.isBest ? (record.prevBest ? ' · o teu melhor nesta música' : '') : ` · o teu melhor é ${record.prevBest.correct} de ${record.prevBest.total}`}
                </p>
                {encontro ? (
                    <div className="flex w-full flex-col items-center gap-3">
                        <p className="font-semibold text-under">Perceberam juntos {encontro.count} de {encontro.total}.</p>
                        <div className="flex w-full flex-col items-center gap-1.5">
                            <p className="text-sm font-medium">Juntos</p>
                            <div className="flex flex-wrap justify-center gap-1.5" role="img" aria-label={`Perceberam juntos ${encontro.count} de ${encontro.total} perguntas`}>
                                {encontro.both.map((b, i) => <Shape key={i} result={b ? 'first' : 'missed'} i={i} reduce={reduce} />)}
                            </div>
                            <p className="text-xs text-muted-foreground">Amarelo: os dois perceberam. O teu amigo percebeu {toBeat.correct} de {toBeat.total}.</p>
                        </div>
                        <div className="flex w-full flex-col items-center gap-1.5">
                            <p className="text-sm font-medium">Tu</p>
                            <div className="flex flex-wrap justify-center gap-1.5" role="img" aria-label={`O teu resultado: ${summary.correct} certas de ${summary.total}`}>
                                {results.map((r, i) => <Shape key={i} result={r} i={i} reduce={reduce} />)}
                            </div>
                            <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                                Amarelo: certa à primeira. Azul: certa à segunda. Contorno: falhada.
                            </p>
                        </div>
                    </div>
                ) : (
                    <>
                        {toBeat?.correct != null && (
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
                    </>
                )}
                {songLevel && (
                    <div className="mt-1 flex items-center gap-2">
                        <LevelMark level={songLevel} size={28} />
                        {!songRose && <p className="text-sm font-medium">{songLevel === 'domino' ? 'Dominas esta música.' : songLevel === 'percebi' ? 'Percebeste esta música.' : 'Fizeste o desafio desta música.'}</p>}
                        <LevelHelp open={help} onToggle={() => setHelp((v) => !v)} />
                    </div>
                )}
                {firstChallenge && !noteDismissed(layers, NOTES.levels) && (
                    <OnceNote onDismiss={() => { setLayers(dismissNote(NOTES.levels)); setHelp(false) }}
                        action={<button type="button" onClick={() => { setLayers(dismissNote(NOTES.levels)); setHelp(false) }}
                            className="min-h-[44px] self-start rounded-full px-4 text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable">Entendi</button>}>
                        <span className="flex flex-col gap-1.5 text-left">
                            <span>Ouvi · já fizeste um desafio nesta música, abaixo de 75%.</span>
                            <span>Percebi · acertaste em pelo menos 75% das perguntas.</span>
                            <span>Domino · {DOMINO_RULE}.</span>
                        </span>
                    </OnceNote>
                )}
                {friendArrival && !noteDismissed(layers, NOTES.friend) && (
                    <OnceNote onDismiss={() => setLayers(dismissNote(NOTES.friend))}>
                        Também podes explorar uma música tua e guardar as expressões que descobrires.
                    </OnceNote>
                )}
                {(record.earned.length > 0 || songRose || record.newlyMastered.length > 0) && (
                    <motion.div initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: DURATION.level, ease: EASE_OUT }}
                        className="mt-1 flex w-full flex-col gap-1 rounded-voice bg-card p-3 text-left text-under">
                        {songRose && <p className="font-semibold">{songLevel === 'domino' ? 'Dominas esta música.' : 'Percebeste esta música.'}</p>}
                        {record.newlyMastered.length > 0 && <p>Dominaste: <span className="font-semibold">{record.newlyMastered.join(', ')}</span>.</p>}
                        {record.earned.map((b) => <p key={b} className="font-semibold">Conquista: {BADGES[b]}</p>)}
                    </motion.div>
                )}
            </section>

            <section aria-label="Palavras deste desafio" className="mt-3 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pb-1">
                <h3 className="text-sm text-muted-foreground">Palavras deste desafio</h3>
                {listenItems.map(({ it, r }) => {
                    const context = wordContext(data, it)
                    return (
                        <div key={`${it.lineIndex}-${it.wordIndex}`} className="flex flex-col gap-0.5 rounded-voice bg-card px-3 py-2">
                            <div className="flex items-baseline justify-between gap-3">
                                <span className="font-semibold" dir="auto">{it.answer}</span>
                                <span className={`shrink-0 text-sm ${r === 'missed' ? 'text-muted-foreground' : 'text-under'}`}>{r === 'missed' ? 'volta no próximo' : r === 'now' ? 'na hora' : 'certa'}</span>
                            </div>
                            {context.gloss && <span className="font-serif text-[17px] leading-snug text-tongue" dir="auto">{context.gloss}</span>}
                            {!context.gloss && context.translation && <span className="font-serif text-[17px] italic leading-snug text-tongue" dir="auto">{context.translation}</span>}
                            {context.verse && <span className="text-sm leading-snug text-muted-foreground" dir="auto">{context.verse}</span>}
                        </div>
                    )
                })}
                {meaningItems.map(({ it, r }) => (
                    <div key={it.phrase} className="flex flex-col gap-0.5 rounded-voice bg-card px-3 py-2">
                        <span className="font-semibold text-under" dir="auto">{it.phrase}</span>
                        <span className="font-serif text-[17px] leading-snug text-tongue" dir="auto">{it.answer}</span>
                        {r === 'missed' && <span className="text-sm text-muted-foreground">Falhada desta vez</span>}
                    </div>
                ))}
            </section>

            <div className="flex shrink-0 flex-col gap-2 bg-background pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={shareResult}
                className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground pressable">
                <ShareIcon size={20} /> {copied === 'result' ? 'Mensagem copiada!' : 'Partilhar'}
            </button>

            <details className="group rounded-voice bg-card">
                <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-center rounded-voice px-4 font-semibold">
                    Mais
                </summary>
                <div className="flex max-h-[36dvh] flex-col gap-2 overflow-y-auto px-3 pb-3">
                    <button type="button" onClick={onAgain}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-background font-semibold hover:bg-accent">
                        <Restart size={18} /> {replayLabel(missed)}
                    </button>
                    <button type="button" onClick={challengeFriend}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-full font-semibold shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable">
                        <LinkIcon size={20} /> {copied === 'link' ? 'Mensagem copiada!' : 'Desafiar um amigo'}
                    </button>
                    {toBeat && (
                        <button type="button" onClick={answerWithMySong}
                            className="flex min-h-[48px] items-center justify-center rounded-full font-semibold text-tongue shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable">
                            Responder
                        </button>
                    )}
                    <div role="group" aria-label="Formato da imagem" className="grid grid-cols-2 rounded-full bg-background p-1">
                        {[['story', 'Story 9:16'], ['feed', 'Feed 4:5']].map(([id, label]) => (
                            <button key={id} type="button" aria-pressed={format === id} onClick={() => setFormat(id)}
                                className={`min-h-[44px] rounded-full text-sm font-medium transition-colors duration-150 ${format === id ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                                {label}
                            </button>
                        ))}
                    </div>
                    <button type="button" onClick={downloadResult} disabled={!file}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-full font-semibold shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable disabled:opacity-50">
                        <DownloadIcon size={20} /> Descarregar imagem
                    </button>
                </div>
            </details>

            <p role="status" className="min-h-[1.25rem] text-center text-sm text-muted-foreground">{status}</p>

            {friendArrival && (
                <button type="button" onClick={() => window.dispatchEvent(new Event(GO_HOME_EVENT))}
                    className="min-h-[48px] rounded-full font-semibold text-tongue shadow-[inset_0_0_0_1.5px_hsl(var(--border))] pressable">
                    Procurar uma música minha
                </button>
            )}
            <button type="button" onClick={onShowLyrics}
                className="min-h-[48px] rounded-full font-medium text-muted-foreground hover:text-foreground">
                Voltar à letra
            </button>
            </div>
        </div>
    )
}
