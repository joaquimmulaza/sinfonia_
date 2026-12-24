import { describe, expect, it } from 'vitest'
import { inviteMessage, ogCopy } from './invite'

describe('invite copy', () => {
    it('puts the Portuguese CTA alone on the last line', () => {
        const text = inviteMessage({
            language: 'Portuguese', title: 'Sum 2 Prove', artist: 'Lil Baby', correct: 6, total: 8, link: 'https://sinfonia.test/d/abc',
        })
        expect(text).toBe('Desafio-te a perceber a letra de «Sum 2 Prove», de Lil Baby. Eu percebi 6 de 8. E tu?\nAceita o desafio: https://sinfonia.test/d/abc')
        expect(text.split('\n').at(-1)).toBe('Aceita o desafio: https://sinfonia.test/d/abc')
    })

    it('has a reply variant and OG titles in the song language', () => {
        const reply = inviteMessage({
            language: 'English', title: 'Hello', artist: 'Adele', correct: 7, total: 8, link: 'https://sinfonia.test/d/x', replyTo: { title: 'Canção' },
        })
        expect(reply).toMatch(/Canção/)
        expect(ogCopy({ language: 'Portuguese', title: 'Hello' }).title).toBe('Desafiaram-te: percebes «Hello»?')
        expect(ogCopy({ language: 'Portuguese', title: 'Hello', replyTo: { title: 'X' } }).title).toBe('Responderam ao teu desafio de «Hello»')
        expect(ogCopy({ language: 'Portuguese', title: 'Hello' }).description).toBe('8 perguntas sobre a letra. Sem conta.')
        for (const language of ['English', 'Spanish', 'French', 'German', 'Italian', 'Japanese']) {
            expect(inviteMessage({ language, title: 'T', artist: 'A', correct: 1, total: 8, link: 'L' })).toContain('L')
        }
    })
})
