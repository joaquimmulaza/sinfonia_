import React, { useEffect, useId, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import SpotifyConnect from '../SpotifyConnect'
import { Close, DownloadIcon } from '../icons'
import { isIos } from '@/lib/useInstallPrompt'
import { useMediaQuery } from '@/lib/useMediaQuery'

export const EXTENSION_ZIP = '/sinfonia-extension.zip'
export const SHORTCUT_URL = 'https://sinfonia-six.vercel.app/?q='

const isAndroid = () => /android/i.test(navigator.userAgent)

function Steps({ children }) {
    return (
        <ol className="flex list-none flex-col gap-2.5">
            {React.Children.toArray(children).map((step, i) => (
                <li key={i} className="flex gap-3">
                    <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-card text-xs font-semibold tabular-nums text-tongue">{i + 1}</span>
                    <span className="min-w-0 flex-1">{step}</span>
                </li>
            ))}
        </ol>
    )
}

function CopyAddress() {
    const [copied, setCopied] = useState('')
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(SHORTCUT_URL)
            setCopied('Copiado.')
        } catch {
            setCopied('Não consegui copiar. Seleciona o endereço e copia-o.')
        }
    }
    return (
        <span className="mt-1.5 block">
            <span className="flex items-center gap-2 rounded-voice bg-card py-1 pl-3 pr-1">
                <code className="min-w-0 flex-1 select-all break-all text-xs">{SHORTCUT_URL}</code>
                <button type="button" onClick={copy} className="min-h-[40px] shrink-0 rounded-full px-3 text-sm font-semibold text-tongue hover:bg-background/40">Copiar</button>
            </span>
            <span role="status" className="text-xs text-muted-foreground">{copied}</span>
        </span>
    )
}

function ExtensionGuide() {
    return (
        <>
            <p>Deteta a música no YouTube, YouTube Music, Spotify grátis, Apple Music Web e SoundCloud, e avisa-te quando há letra e significado. Não precisa de Spotify Premium.</p>
            <a href={EXTENSION_ZIP} download
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97]">
                <DownloadIcon size={20} /> Descarregar a extensão
            </a>
            <Steps>
                <>Extrai o ficheiro para uma pasta que não vás apagar.</>
                <>Abre <code className="select-all rounded bg-card px-1.5 py-0.5 text-xs">chrome://extensions</code> no Chrome, Brave, Edge ou Arc e liga o <b className="font-semibold">Modo de programador</b>.</>
                <>Carrega em <b className="font-semibold">Carregar expandida</b> e escolhe a pasta <b className="font-semibold">sinfonia-extension</b>.</>
                <>Põe uma música a tocar. O aviso aparece uns segundos depois.</>
            </Steps>
        </>
    )
}

function ShortcutGuide() {
    return (
        <>
            <p>Cria o atalho uma vez na app Atalhos. Os nomes em inglês são os que vês se o iPhone estiver em inglês.</p>
            <h3 className="font-semibold">Partilhar do YouTube, Spotify ou Apple Music</h3>
            <Steps>
                <>Na app <b className="font-semibold">Atalhos</b>, toca em <b className="font-semibold">+</b> e chama-lhe «Sinfonia». Nos detalhes (ⓘ), liga <b className="font-semibold">Mostrar na folha de partilha</b> (Show in Share Sheet).</>
                <>Junta a ação <b className="font-semibold">Codificar URL</b> (URL Encode), com <b className="font-semibold">Entrada do atalho</b> (Shortcut Input).</>
                <>Junta <b className="font-semibold">Abrir URL</b> (Open URLs), cola este endereço e, logo a seguir ao «=», escolhe <b className="font-semibold">Texto codificado</b> (URL Encoded Text).<CopyAddress /></>
                <>Numa música, toca em <b className="font-semibold">Partilhar</b> e escolhe <b className="font-semibold">Sinfonia</b>.</>
            </Steps>
            <h3 className="pt-1 font-semibold">Reconhecer o que está a tocar à tua volta</h3>
            <Steps>
                <>Cria outro atalho e começa com a ação do <b className="font-semibold">Shazam</b> (Shazam It).</>
                <>Junta <b className="font-semibold">Texto</b> (Text) com o <b className="font-semibold">Artista</b> e o <b className="font-semibold">Título</b> do resultado do Shazam, separados por um espaço.</>
                <>Continua com <b className="font-semibold">Codificar URL</b> e <b className="font-semibold">Abrir URL</b>, como no primeiro atalho.</>
            </Steps>
            <p className="text-muted-foreground">O iPhone não deixa um site ver sozinho o que estás a ouvir, por isso és tu que tocas no atalho. O Sinfonia abre no browser.</p>
        </>
    )
}

function AndroidGuide() {
    return (
        <div className="rounded-voice bg-background/50 p-4 text-sm leading-relaxed">
            <h3 className="font-semibold">No Android, basta partilhar</h3>
            <p className="mt-1 text-muted-foreground">Instala o Sinfonia a partir do Chrome. Depois, no YouTube, no Spotify ou no Shazam, toca em Partilhar e escolhe Sinfonia.</p>
        </div>
    )
}

function Option({ title, where, open, onToggle, children }) {
    const id = useId()
    return (
        <section className={`rounded-voice bg-background/50 ${open ? 'shadow-[inset_0_0_0_1.5px_hsl(var(--tongue))]' : ''}`}>
            <h2>
                <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}
                    className="flex min-h-[64px] w-full items-center gap-3 rounded-voice px-4 py-3 text-left">
                    <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{title}</span>
                        <span className="block text-sm text-muted-foreground">{where}</span>
                    </span>
                    <span aria-hidden="true" className={`text-xl leading-none text-muted-foreground transition-transform duration-200 ${open ? 'rotate-45' : ''}`}>+</span>
                </button>
            </h2>
            <div id={id} hidden={!open} className={open ? 'flex flex-col gap-3 px-4 pb-4 text-sm leading-relaxed' : undefined}>
                {open && children}
            </div>
        </section>
    )
}

// The three ways to find out what is playing: the two free ones first, then Spotify's own.
export default function DetectSheet({ language, spotifyConnected, onClose }) {
    const reduce = useReducedMotion()
    const desktop = useMediaQuery('(min-width: 1024px)')
    const [open, setOpen] = useState(() => (isIos() ? 'shortcut' : isAndroid() ? null : 'extension'))
    const [status, setStatus] = useState('')
    const sheetRef = useRef(null)
    const closeRef = useRef(null)

    useEffect(() => {
        const before = document.activeElement
        const scroll = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        closeRef.current?.focus({ preventScroll: true })
        return () => {
            document.body.style.overflow = scroll
            before?.focus?.({ preventScroll: true })
        }
    }, [])

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') onClose()
            if (e.key !== 'Tab') return
            const items = [...sheetRef.current.querySelectorAll('button:not(:disabled), a[href]')]
            const edge = e.shiftKey ? items[0] : items[items.length - 1]
            if (document.activeElement !== edge) return
            e.preventDefault()
            ;(e.shiftKey ? items[items.length - 1] : items[0]).focus()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    const option = (id) => ({ open: open === id, onToggle: () => setOpen(open === id ? null : id) })

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center lg:items-center">
            <motion.div aria-hidden="true" onClick={onClose}
                initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} transition={{ duration: 0.25 }}
                className="absolute inset-0 bg-[#05061a]" />
            <motion.section ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby="detect-title"
                initial={reduce ? { opacity: 0 } : desktop ? { opacity: 0, y: 8 } : { y: '100%' }}
                animate={reduce ? { opacity: 1 } : desktop ? { opacity: 1, y: 0 } : { y: 0 }}
                transition={desktop ? { duration: 0.25, ease: [0.23, 1, 0.32, 1] } : { duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                className={`relative flex flex-col bg-card pt-4 ${desktop ? 'max-h-[88dvh] w-[min(92vw,480px)] rounded-[28px]' : 'max-h-[92dvh] w-full rounded-t-[28px]'}`}>
                <div className="flex items-start gap-2 px-5">
                    <div className="flex-1">
                        <h1 id="detect-title" className="text-lg font-semibold">Detetar o que estás a ouvir</h1>
                        <p className="text-sm text-muted-foreground">Escolhe como o Sinfonia fica a saber que música está a tocar.</p>
                    </div>
                    <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar"
                        className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-background/40">
                        <Close size={20} />
                    </button>
                </div>
                <div className="mt-3 flex flex-col gap-2 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    {isAndroid() && <AndroidGuide />}
                    <Option title="Extensão de browser" where="Computador · Grátis" {...option('extension')}><ExtensionGuide /></Option>
                    <Option title="Atalho iOS" where="iPhone · Grátis" {...option('shortcut')}><ShortcutGuide /></Option>
                    <Option title="Spotify" where="Notificações no telemóvel ou computador" {...option('spotify')}>
                        {spotifyConnected
                            ? <p>O teu Spotify já está ligado. A música a tocar e as notificações estão no ecrã inicial.</p>
                            : (
                                <>
                                    <p>Liga a tua conta para o Sinfonia ver o que toca no Spotify em qualquer aparelho.</p>
                                    <SpotifyConnect language={language} onStatusMessage={setStatus}
                                        unavailable={<p className="text-muted-foreground">A ligação ao Spotify não está disponível neste momento.</p>} />
                                    <p role="status" className="text-tongue empty:hidden">{status}</p>
                                </>
                            )}
                        <p className="text-muted-foreground">O Spotify pode limitar esta ligação a contas Premium. Se não funcionar com a tua, usa uma das opções grátis.</p>
                    </Option>
                    {!isAndroid() && <AndroidGuide />}
                </div>
            </motion.section>
        </div>
    )
}
