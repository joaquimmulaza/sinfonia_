import { afterEach, describe, expect, it, vi } from 'vitest'
import { canOpenShareMenu, copyText } from './shareText'

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('copyText', () => {
    it('writes through the clipboard API', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        vi.stubGlobal('navigator', { clipboard: { writeText } })
        await copyText('Link copiado!')
        expect(writeText).toHaveBeenCalledWith('Link copiado!')
    })

    it('falls back to execCommand when the clipboard rejects', async () => {
        vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
        document.execCommand = vi.fn().mockReturnValue(true)
        await copyText('Resultado copiado!')
        expect(document.execCommand).toHaveBeenCalledWith('copy')
    })

    it('throws when neither the clipboard nor execCommand can copy', async () => {
        vi.stubGlobal('navigator', {})
        document.execCommand = vi.fn().mockReturnValue(false)
        await expect(copyText('nada')).rejects.toThrow(/copiar/)
    })
})

describe('canOpenShareMenu', () => {
    it('keeps the system menu on a coarse pointer and skips it for a mouse', () => {
        vi.stubGlobal('navigator', { share: vi.fn() })
        window.matchMedia = (query) => ({ matches: query.includes('pointer: coarse'), addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
        expect(canOpenShareMenu()).toBe(true)
        window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
        expect(canOpenShareMenu()).toBe(false)
    })
})
