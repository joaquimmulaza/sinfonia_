import React from 'react'
import { CaretRight } from '../icons'

// The one «Continuar» card (proposal B). It shows a single thing, chosen by continueFor(), and never
// pulses or counts days. Answering a friend has its own colour (blue, the friend's shape) and a way
// to say «Agora não».
export default function ContinueCard({ item, onOpen, onDismissAnswer }) {
    if (!item) return null
    if (item.kind === 'answer') {
        return (
            <section aria-label="Responder ao teu amigo" className="flex flex-col gap-2.5 rounded-[22px_22px_22px_6px] bg-accent p-4 shadow-[inset_0_0_0_2px_hsl(var(--tongue))]">
                <span className="text-sm font-medium text-tongue">Responder ao teu amigo</span>
                <p className="text-[17px] font-semibold leading-snug">Escolhe uma música na tua língua para responder a «{item.title}». Depois do desafio, envia-a ao teu amigo.</p>
                <button type="button" onClick={onDismissAnswer}
                    className="min-h-[44px] self-start rounded-full px-4 text-sm shadow-[inset_0_0_0_1.5px_hsl(var(--muted-foreground))] pressable">Agora não</button>
            </section>
        )
    }
    const text = {
        review: ['Continuar', `Rever ${item.count} ${item.count === 1 ? 'expressão' : 'expressões'}`, item.song ? `Falhaste «${item.phrase}» em ${item.song}` : `Falhaste «${item.phrase}»`],
        domino: ['Continuar', 'Estás a um desafio do Domino', `em «${item.title}»: já passaram 24 horas, acerta em todas`],
        weekly: ['A música da semana', `${item.weekly?.title} · ${item.weekly?.artist}`, 'Uma música para descobrires esta semana. Sem pressa.'],
    }[item.kind]
    if (!text) return null
    return (
        <button type="button" onClick={() => onOpen(item)}
            className="flex w-full items-center gap-3 rounded-[22px_22px_22px_6px] bg-accent p-4 text-left shadow-[inset_0_0_0_2px_hsl(var(--under))] pressable">
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-under">{text[0]}</span>
                <span className="block truncate text-[17px] font-semibold">{text[1]}</span>
                <span className="block truncate text-sm text-muted-foreground">{text[2]}</span>
            </span>
            <CaretRight size={18} className="shrink-0" />
        </button>
    )
}
