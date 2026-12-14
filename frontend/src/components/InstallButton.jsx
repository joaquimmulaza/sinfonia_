import React, { useState } from 'react'
import { DownloadIcon, ShareIos } from './icons'
import { useInstallPrompt } from '@/lib/useInstallPrompt'

// Offered only when the browser allows it. On an iPhone, a short note says how.
export default function InstallButton() {
    const { canInstall, showIosHint, install } = useInstallPrompt()
    const [hintOpen, setHintOpen] = useState(false)
    const cls = 'inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-sm font-medium shadow-[inset_0_0_0_1.5px_hsl(var(--border))] transition-colors duration-150 hover:bg-card'

    if (canInstall) {
        return <button type="button" onClick={install} className={cls}><DownloadIcon size={18} /> Instalar</button>
    }
    if (!showIosHint) return null
    return (
        <div className="relative">
            <button type="button" onClick={() => setHintOpen((v) => !v)} aria-expanded={hintOpen} className={cls}>
                <DownloadIcon size={18} /> Instalar
            </button>
            {hintOpen && (
                <div role="note" className="absolute right-0 z-50 mt-2 w-64 rounded-reply bg-card p-4 text-sm">
                    No iPhone, toca em <ShareIos size={16} className="inline align-text-bottom" /> e depois em “Adicionar ao ecrã principal”.
                </div>
            )}
        </div>
    )
}
