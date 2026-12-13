import React, { useState } from 'react'
import { Download, Share } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useInstallPrompt } from '@/lib/useInstallPrompt'

export default function InstallButton() {
    const { canInstall, showIosHint, install } = useInstallPrompt()
    const [hintOpen, setHintOpen] = useState(false)

    if (canInstall) {
        return (
            <Button variant="outline" size="sm" onClick={install} className="gap-1 h-10">
                <Download className="w-4 h-4" aria-hidden="true" /> Instalar
            </Button>
        )
    }
    if (!showIosHint) return null
    return (
        <div className="relative">
            <Button variant="outline" size="sm" onClick={() => setHintOpen((v) => !v)} aria-expanded={hintOpen} className="gap-1 h-10">
                <Download className="w-4 h-4" aria-hidden="true" /> Instalar
            </Button>
            {hintOpen && (
                <div role="note" className="absolute right-0 mt-2 w-64 rounded-[1.5rem_0.375rem_1.5rem_1.5rem] bg-popover p-4 text-sm z-50">
                    No iPhone, toca em <Share className="inline w-4 h-4 align-text-bottom" aria-label="Partilhar" /> e depois em “Adicionar ao ecrã principal”.
                </div>
            )}
        </div>
    )
}
