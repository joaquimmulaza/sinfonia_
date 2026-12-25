import { describe, expect, it } from 'vitest'
import { inviteMessage, ogCopy, scoreLabel, shareLocaleOf } from './invite'

describe('invite copy', () => {
    it('puts the Portuguese CTA alone on the last line', () => {
        const text = inviteMessage({
            language: 'Portuguese', title: 'Sum 2 Prove', artist: 'Lil Baby', correct: 6, total: 8, link: 'https://sinfonia.test/d/abc',
        })
        expect(text).toBe('Desafio-te a perceber a letra de «Sum 2 Prove», de Lil Baby. Eu percebi 6 de 8. E tu?\nAceita o desafio: https://sinfonia.test/d/abc')
        expect(text.split('\n').at(-1)).toBe('Aceita o desafio: https://sinfonia.test/d/abc')
    })

    it('uses the interface locale, and falls back to the song language on old links', () => {
        expect(shareLocaleOf(null, 'English')).toBe('en')
        expect(shareLocaleOf('pt', 'English')).toBe('pt')
        expect(shareLocaleOf(null, null)).toBe('pt')
        const englishSong = inviteMessage({
            shareLocale: 'pt', language: 'English', title: 'Hello', artist: 'Adele', correct: 7, total: 8, link: 'https://sinfonia.test/d/x',
        })
        expect(englishSong).toMatch(/^Desafio-te/)
        expect(ogCopy({ shareLocale: 'en', language: 'Portuguese', title: 'Hello' }).title).toBe('You\'ve been challenged: do you understand «Hello»?')
        expect(ogCopy({ language: 'English', title: 'Hello' }).lang).toBe('en')
        expect(ogCopy({ title: 'Hello' }).lang).toBe('pt')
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
            const text = inviteMessage({ language, title: 'T', artist: 'A', correct: 1, total: 8, link: 'L' })
            expect(text).toContain('L')
            expect(text.split('\n')).toHaveLength(2)
        }
    })

    it('keeps the team wording in German, Japanese, Italian, French and Spanish', () => {
        const de = inviteMessage({ language: 'German', title: 'Übung', artist: 'Band', correct: 6, total: 8, link: 'L' })
        expect(de).toContain('den Text von «Übung», Band, zu verstehen')
        expect(de).not.toMatch(/von «Übung» von/)
        const ja = inviteMessage({ language: 'Japanese', title: '紅蓮華', artist: 'LiSA', correct: 6, total: 8, link: 'L' })
        expect(ja).toContain('何問わかる？')
        expect(ja).not.toMatch(/私は|あなたは/)
        const it = inviteMessage({ language: 'Italian', title: 'Ciao', artist: 'A', correct: 6, total: 8, link: 'L' })
        expect(it).toMatch(/capire/)
        expect(ogCopy({ language: 'Italian', title: 'Ciao' }).title).toMatch(/capisci/)
        expect(`${it} ${ogCopy({ language: 'Italian', title: 'Ciao' }).title}`).not.toMatch(/indovin/)
        const fr = inviteMessage({ language: 'French', title: 'Garçon', artist: 'A', correct: 6, total: 8, link: 'L' })
        expect(fr).toContain('«\u00a0Garçon\u00a0»')
        expect(fr).not.toContain('« Garçon »')
        const es = inviteMessage({ language: 'Spanish', title: 'Hola', artist: 'A', correct: 6, total: 8, link: 'L' })
        expect(es).toContain('Entendí 6 de 8')
        expect(es).not.toMatch(/Adivin/)
    })

    it('localizes the score on the share card', () => {
        expect(scoreLabel(6, 8, 'pt')).toBe('6 de 8')
        expect(scoreLabel(6, 8, 'en')).toBe('6 of 8')
        expect(scoreLabel(6, 8, null, 'French')).toBe('6 sur 8')
        expect(scoreLabel(6, 8, 'de')).toBe('6 von 8')
        expect(scoreLabel(6, 8, 'it')).toBe('6 su 8')
        expect(scoreLabel(6, 8, 'ja')).toBe('8問中6問')
    })
})
