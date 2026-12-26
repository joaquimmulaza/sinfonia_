import React, { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { CaretDown, Check, Close } from '../icons'
import { languages as allLanguages } from '@/lib/songInput'
import { DURATION, EASE_OUT, EASE_SHEET } from '@/lib/motion'
import { MOBILE_QUERY, useMediaQuery } from '@/lib/useMediaQuery'

// The language the translation is written in (design page «Seletor de língua do Sinfonia», 26 Dec 2026).
// It replaces the browser's own <select>, whose open list left the brand: white on Android and
// Windows, a wheel on the iPhone.
// Phone: a sheet that rises, like the song's menu (iOS sheet curve). Computer: a menu that grows
// from the button (Emil Kowalski: from scale 0.96, never from 0, from its trigger).
// Each language is written in itself, with the Portuguese name under it when it differs (W3C i18n).
// The chosen one takes the blue of Língua: blue is always the reader's language (brand book).
// Keyboard and screen readers: WAI-ARIA APG select-only combobox on the computer; on the phone a
// modal dialog with a listbox, focus inside, so VoiceOver and TalkBack swipe through the rows.

const CLOSE_AFTER = 120 // ms: the tick is seen on the new row before the list leaves
const DRAG_CLOSE_SPEED = 110 // px/s, Emil Kowalski's 0.11 px/ms flick
const last = (list) => list.length - 1

function OptionRow({ lang, chosen, active, mobile, id, onPick, onHover, optionRef }) {
    return (
        <li id={id} ref={optionRef} role="option" aria-selected={mobile ? chosen : active}
            tabIndex={mobile ? (chosen ? 0 : -1) : undefined}
            data-chosen={chosen || undefined}
            onClick={() => onPick(lang)}
            onMouseDown={mobile ? undefined : (e) => e.preventDefault()}
            onMouseMove={onHover}
            className={`flex min-h-[52px] cursor-pointer select-none items-center gap-3 rounded-2xl py-1.5 pl-3.5 pr-3 transition-[background-color,transform] duration-150 ease-out active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${active ? 'bg-accent' : 'can-hover:hover:bg-accent'}`}>
            <span className="grid min-w-0 flex-1 leading-tight">
                <span lang={lang.id} className={`text-[17px] ${chosen ? 'font-semibold text-tongue' : 'font-medium text-foreground'}`}>{lang.native}</span>
                {lang.native !== lang.label && <span className="text-sm text-muted-foreground">{lang.label}</span>}
            </span>
            <motion.span aria-hidden="true" className="text-tongue"
                initial={false} animate={chosen ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.6 }}
                transition={{ duration: DURATION.press, ease: EASE_OUT }}>
                <Check size={20} />
            </motion.span>
        </li>
    )
}

export default function LanguagePicker({ value, onChange, labelId, languages = allLanguages }) {
    const reduce = useReducedMotion()
    const mobile = useMediaQuery(MOBILE_QUERY)
    const [open, setOpen] = useState(false)
    const [byKeyboard, setByKeyboard] = useState(false)
    const [active, setActive] = useState(0)
    const trigger = useRef(null)
    const rows = useRef([])
    const closer = useRef(null)
    const typed = useRef({ text: '', timer: 0 })
    const listId = useId()
    const valueId = useId()
    const titleId = useId()
    const chosenIndex = Math.max(0, languages.findIndex((l) => l.id === value.id))
    const optionId = (i) => `${listId}-${languages[i].id}`

    useEffect(() => () => { clearTimeout(closer.current); clearTimeout(typed.current.timer) }, [])

    const show = (at = chosenIndex, keyboard = false) => {
        clearTimeout(closer.current)
        setActive(at)
        setByKeyboard(keyboard)
        setOpen(true)
    }
    const hide = (refocus = true) => {
        setOpen(false)
        if (refocus) trigger.current?.focus({ preventScroll: true })
    }
    const pick = (lang) => {
        if (lang.id !== value.id) onChange(lang)
        clearTimeout(closer.current)
        closer.current = setTimeout(() => hide(), CLOSE_AFTER)
    }

    // A letter jumps to the next language starting with it, by its own name or the Portuguese one.
    const typeAhead = (key) => {
        const t = typed.current
        clearTimeout(t.timer)
        t.text += key.toLowerCase()
        t.timer = setTimeout(() => { t.text = '' }, 500)
        const from = (open ? active : chosenIndex) + (t.text.length === 1 ? 1 : 0)
        for (let n = 0; n < languages.length; n++) {
            const i = (from + n) % languages.length
            const l = languages[i]
            if (l.native.toLowerCase().startsWith(t.text) || l.label.toLowerCase().startsWith(t.text)) return i
        }
        return -1
    }

    // Computer: APG select-only combobox. Focus stays on the button; the active row is named by
    // aria-activedescendant.
    const onTriggerKey = (e) => {
        if (mobile) return
        const k = e.key
        if (k.length === 1 && k !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault()
            const i = typeAhead(k)
            if (i < 0) return
            if (open) setActive(i)
            else show(i, true)
            return
        }
        if (!open) {
            if (k === 'ArrowDown' || k === 'Enter' || k === ' ') { e.preventDefault(); show(chosenIndex, true) }
            else if (k === 'ArrowUp' || k === 'Home') { e.preventDefault(); show(0, true) }
            else if (k === 'End') { e.preventDefault(); show(last(languages), true) }
            return
        }
        if (k === 'ArrowUp' && e.altKey) { e.preventDefault(); pick(languages[active]) }
        else if (k === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(last(languages), a + 1)) }
        else if (k === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
        else if (k === 'Home' || k === 'PageUp') { e.preventDefault(); setActive(0) }
        else if (k === 'End' || k === 'PageDown') { e.preventDefault(); setActive(last(languages)) }
        else if (k === 'Enter' || k === ' ') { e.preventDefault(); pick(languages[active]) }
        else if (k === 'Escape') { e.preventDefault(); hide() }
        else if (k === 'Tab') { if (languages[active].id !== value.id) onChange(languages[active]); hide(false) }
    }

    // Computer: a click outside closes the menu.
    useEffect(() => {
        if (!open || mobile) return undefined
        const onDown = (e) => { if (!trigger.current?.parentElement?.contains(e.target)) hide(false) }
        document.addEventListener('mousedown', onDown)
        return () => document.removeEventListener('mousedown', onDown)
    }, [open, mobile])

    // Phone: focus goes to the chosen language when the sheet opens.
    useEffect(() => {
        if (open && mobile) rows.current[chosenIndex]?.focus({ preventScroll: true })
    }, [open, mobile]) // eslint-disable-line react-hooks/exhaustive-deps

    // Phone: arrows move between rows, Enter or Space choose, Escape closes, Tab stays in the sheet.
    const onSheetKey = (e) => {
        const i = rows.current.indexOf(document.activeElement)
        if (e.key === 'Escape') { e.preventDefault(); hide() }
        else if (e.key === 'ArrowDown' && i >= 0) { e.preventDefault(); rows.current[Math.min(last(languages), i + 1)]?.focus() }
        else if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); rows.current[Math.max(0, i - 1)]?.focus() }
        else if (e.key === 'Home' && i >= 0) { e.preventDefault(); rows.current[0]?.focus() }
        else if (e.key === 'End' && i >= 0) { e.preventDefault(); rows.current[last(languages)]?.focus() }
        else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); pick(languages[i]) }
        else if (e.key === 'Tab') {
            e.preventDefault()
            const closeButton = e.currentTarget.querySelector('[data-close]')
            if (document.activeElement === closeButton) rows.current[chosenIndex]?.focus()
            else closeButton?.focus()
        }
    }

    const rowsFor = (isMobile) => languages.map((lang, i) => (
        <OptionRow key={lang.id} lang={lang} id={optionId(i)} mobile={isMobile}
            chosen={i === chosenIndex} active={!isMobile && i === active}
            optionRef={(el) => { rows.current[i] = el }}
            onPick={pick} onHover={isMobile ? undefined : () => i !== active && setActive(i)} />
    ))

    const swap = reduce
        ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
        : {
            initial: { opacity: 0, y: 8 },
            animate: { opacity: 1, y: 0, transition: { duration: DURATION.enter, ease: EASE_OUT } },
            exit: { opacity: 0, y: -8, transition: { duration: DURATION.exit, ease: EASE_OUT } },
        }

    const triggerProps = mobile
        ? { 'aria-haspopup': 'dialog', 'aria-labelledby': `${labelId} ${valueId}` }
        : {
            role: 'combobox', 'aria-haspopup': 'listbox', 'aria-controls': listId, 'aria-labelledby': labelId,
            'aria-activedescendant': open ? optionId(active) : undefined,
        }

    return (
        <div className="relative inline-block">
            <button ref={trigger} type="button" aria-expanded={open} {...triggerProps}
                onClick={() => (open ? hide() : show(chosenIndex, false))}
                onKeyDown={onTriggerKey}
                onBlur={() => { if (open && !mobile) hide(false) }}
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-card pl-4 pr-3 text-[15px] font-medium text-foreground pressable can-hover:hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span id={valueId} className="inline-grid overflow-hidden">
                    <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span key={value.id} lang={value.id} {...swap} className="[grid-area:1/1]">{value.native}</motion.span>
                    </AnimatePresence>
                </span>
                <motion.span aria-hidden="true" className="text-muted-foreground" initial={false}
                    animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduce ? 0 : DURATION.enter, ease: EASE_OUT }}>
                    <CaretDown size={18} />
                </motion.span>
            </button>

            {!mobile && (
                <AnimatePresence>
                    {open && (
                        <motion.ul key="menu" id={listId} role="listbox" aria-labelledby={labelId} tabIndex={-1}
                            initial={byKeyboard ? false : reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                            animate={{ opacity: 1, scale: 1, transition: { duration: DURATION.enter - 0.05, ease: EASE_OUT } }}
                            exit={reduce ? { opacity: 0, transition: { duration: DURATION.exit } } : { opacity: 0, scale: 0.96, transition: { duration: DURATION.exit, ease: EASE_OUT } }}
                            style={{ transformOrigin: '0 0' }}
                            className="absolute left-0 top-[calc(100%+8px)] z-30 m-0 grid w-[260px] list-none gap-0.5 rounded-[6px_24px_24px_24px] bg-card p-1.5 shadow-[0_0_0_1px_hsl(var(--border)),0_18px_40px_rgba(4,5,20,0.55)]">
                            {rowsFor(false)}
                        </motion.ul>
                    )}
                </AnimatePresence>
            )}

            {mobile && (
                <AnimatePresence>
                    {open && (
                        <div key="sheet" className="fixed inset-0 z-40">
                            <motion.div className="absolute inset-0 bg-background" onClick={() => hide()}
                                initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} exit={{ opacity: 0 }}
                                transition={{ duration: DURATION.enter, ease: EASE_OUT }} />
                            <motion.div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onSheetKey}
                                initial={reduce ? { opacity: 0 } : { y: '100%' }}
                                animate={reduce ? { opacity: 1 } : { y: 0 }}
                                exit={reduce ? { opacity: 0 } : { y: '100%', transition: { duration: DURATION.sheet - 0.1, ease: EASE_SHEET } }}
                                transition={{ duration: DURATION.sheet, ease: EASE_SHEET }}
                                drag={reduce ? false : 'y'} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 1 }} dragSnapToOrigin
                                onDragEnd={(_, info) => {
                                    // Closes past 30 % of the screen (at most 160 px) or with a downward flick.
                                    const far = Math.min(window.innerHeight * 0.3, 160)
                                    if (info.offset.y > far || (info.offset.y > 16 && info.velocity.y > DRAG_CLOSE_SPEED)) hide()
                                }}
                                className="absolute inset-x-0 bottom-0 mx-auto max-w-md rounded-t-[28px] bg-card px-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2">
                                <div aria-hidden="true" className="mx-auto mb-1.5 mt-0.5 h-[5px] w-9 rounded-full bg-border" />
                                <div className="flex items-center justify-between pb-1 pl-3.5 pr-1">
                                    <p id={titleId} className="text-[17px] font-semibold">Traduzir para</p>
                                    <button type="button" data-close onClick={() => hide()} aria-label="Fechar"
                                        className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground pressable focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Close size={20} /></button>
                                </div>
                                <ul role="listbox" aria-labelledby={titleId} className="m-0 grid list-none gap-0.5 p-0">
                                    {rowsFor(true)}
                                </ul>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>
            )}
        </div>
    )
}
