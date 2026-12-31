import React from 'react'
import { Close } from '../icons'

// A one-time line, in the place where the new piece appears. Blue border, easy to close.
export default function OnceNote({ children, onDismiss, action = null }) {
    return (
        <div className="flex flex-col gap-2 rounded-voice p-3 shadow-[inset_0_0_0_1.5px_hsl(var(--tongue))]">
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 text-[15px] leading-snug">{children}</div>
                {onDismiss && (
                    <button type="button" onClick={onDismiss} aria-label="Fechar esta explicação"
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-full pressable hover:bg-card">
                        <Close size={16} />
                    </button>
                )}
            </div>
            {action}
        </div>
    )
}
