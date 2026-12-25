import React, { useState } from 'react'
import { CaretLeft } from '../icons'
import { notebookOf } from '@/lib/progress'
import Notebook from './Notebook'
import ChallengeHistory from './ChallengeHistory'

const TABS = [['expressoes', 'Expressões'], ['desafios', 'Desafios']]

// The Caderno, a screen of its own (proposal B): the expressions understood in every song, and the
// challenges of every song with their images. It opens from one quiet line on the start screen or
// from the «Continuar» card, so it never stacks up on the start screen again (Grok's review).
export default function Caderno({ progress, onBack, review = false }) {
    const [tab, setTab] = useState('expressoes')
    const expressions = notebookOf(progress).length
    const challenges = progress?.plays?.length || 0
    const index = TABS.findIndex(([id]) => id === tab)
    return (
        <div className="mx-auto flex w-full max-w-md flex-col gap-4 pt-2 lg:max-w-2xl">
            <div className="flex min-h-[44px] items-center gap-3">
                <button type="button" onClick={onBack} aria-label="Voltar ao Início"
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-card pressable"><CaretLeft size={18} /></button>
                <div className="min-w-0">
                    <h1 className="text-xl font-semibold">O teu caderno</h1>
                    <p className="text-sm text-muted-foreground">
                        {expressions} {expressions === 1 ? 'expressão' : 'expressões'} e {challenges} {challenges === 1 ? 'desafio' : 'desafios'}, de todas as músicas
                    </p>
                </div>
            </div>
            <div role="tablist" aria-label="Caderno" className="relative grid grid-cols-2 rounded-full bg-card p-1">
                <span aria-hidden="true" className="absolute bottom-1 left-1 top-1 w-[calc((100%-0.5rem)/2)] rounded-full bg-foreground transition-transform duration-200 ease-out motion-reduce:transition-none"
                    style={{ transform: `translateX(${index * 100}%)` }} />
                {TABS.map(([id, label]) => (
                    <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                        className={`relative z-[1] min-h-[40px] rounded-full text-sm font-medium transition-colors duration-200 ${tab === id ? 'text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                        {label}
                    </button>
                ))}
            </div>
            {tab === 'expressoes' ? <Notebook progress={progress} inline startReview={review} /> : <ChallengeHistory progress={progress} inline />}
        </div>
    )
}
