import React, { useState } from 'react'
import { isOn, markNoticeSeen, setOn } from '@/lib/metrics'

// What the measurement counts, said the same way in the note and next to the switch.
export const MEASURE_TEXT = 'Para melhorar o Sinfonia, contamos o uso deste telemóvel, como músicas percebidas e desafios feitos. Não enviamos o teu nome, as letras nem as tuas respostas.'

// The switch at the bottom of the start screen. On by default; off sends nothing and deletes the marks.
export function MeasurementSwitch() {
    const [on, setOnState] = useState(() => isOn())
    const toggle = () => {
        setOn(!on)
        setOnState(!on)
    }
    return (
        <div className="flex items-start gap-3 px-1 pt-2">
            <div className="min-w-0 flex-1">
                <p id="measure-label" className="font-semibold">Ajudar a melhorar o Sinfonia</p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                    {on ? `${MEASURE_TEXT} Podes desligar quando quiseres.` : 'A medição está desligada.'}
                </p>
            </div>
            <button type="button" role="switch" aria-checked={on} aria-labelledby="measure-label" onClick={toggle}
                className="grid h-11 w-14 shrink-0 place-items-center rounded-full pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className={`relative block h-7 w-12 rounded-full transition-colors duration-200 ease-out ${on ? 'bg-tongue' : 'bg-card shadow-[inset_0_0_0_1.5px_hsl(var(--muted-foreground))]'}`}>
                    <span className={`absolute top-1 h-5 w-5 rounded-full transition-transform duration-200 ease-out motion-reduce:transition-none ${on ? 'translate-x-6 bg-background' : 'translate-x-1 bg-muted-foreground'}`} />
                </span>
            </button>
        </div>
    )
}

// Shown once on the start screen, after the first song understood.
export function MeasurementNotice({ onDone }) {
    const close = (keep) => {
        if (keep) markNoticeSeen()
        else setOn(false)
        onDone?.()
    }
    return (
        <div role="status" className="rounded-voice bg-card p-4">
            <p className="font-semibold">Ajudas a melhorar o Sinfonia?</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{MEASURE_TEXT} Podes desligar aqui ou no fim deste ecrã.</p>
            <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => close(true)}
                    className="min-h-[44px] rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground pressable">Entendi</button>
                <button type="button" onClick={() => close(false)}
                    className="min-h-[44px] rounded-full px-5 text-sm shadow-[inset_0_0_0_1.5px_hsl(var(--muted-foreground))] pressable">Desligar</button>
            </div>
        </div>
    )
}
