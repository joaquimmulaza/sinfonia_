// Copy that still works when the clipboard API is missing or the browser blocks it.
export async function copyText(value) {
    const text = String(value ?? '')
    if (!text) throw new Error('Não há texto para copiar.')
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text)
            return
        }
    } catch {
        // A blocked clipboard still gets the selection fallback below.
    }
    const field = document.createElement('textarea')
    field.value = text
    field.setAttribute('readonly', '')
    field.style.cssText = 'position:fixed;left:-9999px;top:0'
    document.body.appendChild(field)
    field.focus()
    field.select()
    field.setSelectionRange(0, text.length)
    let copied = false
    try { copied = document.execCommand('copy') } catch { /* the throw below reports the failure */ }
    field.remove()
    if (!copied) throw new Error('Não deu para copiar. Tenta outra vez.')
}

// A computer with a mouse often exposes navigator.share and then closes it without a sheet.
// Phones and tablets keep the system share menu; a fine pointer copies instead.
export function canOpenShareMenu() {
    if (typeof navigator.share !== 'function') return false
    try { return window.matchMedia('(pointer: coarse)').matches } catch { return false }
}
