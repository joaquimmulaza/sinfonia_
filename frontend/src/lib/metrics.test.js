import { describe, it, expect, beforeEach, vi } from 'vitest'
import { askedHow, cleanEvent, isOn, markNoticeSeen, METRICS_KEY, noticeDue, pendingEvents, readState, setOn, startSession, track, trackUnderstood, waitBucket, flush } from './metrics'

const day = (s) => new Date(`${s}T12:00:00`).getTime()
const memory = () => {
    const data = {}
    return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = String(v) }, removeItem: (k) => { delete data[k] }, data }
}
const names = (out) => out.map(([name]) => name)

describe('metrics', () => {
    let storage
    beforeEach(() => {
        storage = memory()
        globalThis.navigator.sendBeacon = vi.fn(() => true)
        flush() // leftovers from the test before
        globalThis.navigator.sendBeacon.mockClear()
    })

    it('keeps only names and values from the list', () => {
        expect(cleanEvent('regresso', { semana: '1', instalada: 'sim' })).toEqual({ e: 'regresso', p: { semana: '1', instalada: 'sim' } })
        expect(cleanEvent('regresso', { semana: '9' })).toBeNull()
        expect(cleanEvent('regresso', { semana: '1', nome: 'Ana' })).toBeNull()
        expect(cleanEvent('inventado', {})).toBeNull()
        expect(cleanEvent('semana_ativa')).toEqual({ e: 'semana_ativa', p: {} })
    })

    it('counts the first visit, the day and the week once', () => {
        const now = day('2026-12-25')
        expect(names(startSession({ origem: 'convite', installed: false, now, storage }))).toEqual(['primeira_visita', 'dia_ativo', 'semana_ativa'])
        expect(startSession({ now: now + 3600_000, storage })).toEqual([])
        expect(readState(storage).first).toBe('2026-12-25')
        expect(pendingEvents()[0]).toEqual({ e: 'primeira_visita', p: { origem: 'convite', instalada: 'nao' } })
    })

    it('counts the return in week 1 and week 2, once each', () => {
        startSession({ now: day('2026-12-01'), storage })
        const week1 = startSession({ installed: true, now: day('2026-12-09'), storage })
        expect(week1).toContainEqual(['regresso', { semana: '1', instalada: 'sim' }])
        expect(startSession({ now: day('2026-12-10'), storage }).map(([n]) => n)).not.toContain('regresso')
        expect(startSession({ installed: false, now: day('2026-12-16'), storage })).toContainEqual(['regresso', { semana: '2', instalada: 'nao' }])
        expect(startSession({ now: day('2026-12-30'), storage })).toContainEqual(['dia_ativo', { semana: '3+' }])
    })

    it('marks the first song understood in a week', () => {
        startSession({ now: day('2026-12-21'), storage })
        flush()
        trackUnderstood('leitura', { now: day('2026-12-21'), storage })
        trackUnderstood('desafio', { now: day('2026-12-22'), storage })
        expect(pendingEvents()).toEqual([
            { e: 'musica_percebida', p: { como: 'leitura', primeira_da_semana: 'sim' } },
            { e: 'musica_percebida', p: { como: 'desafio', primeira_da_semana: 'nao' } },
        ])
    })

    it('shows the note once, after the first song understood', () => {
        startSession({ now: day('2026-12-21'), storage })
        expect(noticeDue(storage)).toBe(false)
        trackUnderstood('leitura', { storage })
        expect(noticeDue(storage)).toBe(true)
        markNoticeSeen(storage)
        expect(noticeDue(storage)).toBe(false)
    })

    it('switched off: sends nothing and keeps no marks', () => {
        startSession({ now: day('2026-12-21'), storage })
        setOn(false, { storage })
        expect(isOn(storage)).toBe(false)
        expect(pendingEvents()).toEqual([])
        expect(JSON.parse(storage.data[METRICS_KEY])).toEqual({ on: false, notice: true })
        expect(startSession({ now: day('2026-12-29'), storage })).toEqual([])
        expect(track('musica_pedida', { como: 'nome' }, { storage })).toBe(false)
        trackUnderstood('leitura', { storage })
        expect(pendingEvents()).toEqual([])
    })

    it('switched on again: starts fresh without a new first visit', () => {
        setOn(false, { storage })
        setOn(true, { storage, now: day('2026-12-21') })
        expect(names(startSession({ now: day('2026-12-21'), storage }))).toEqual(['dia_ativo', 'semana_ativa'])
    })

    it('sends what waits in one beacon, as plain text', () => {
        track('musica_pedida', { como: 'link' }, { storage })
        flush()
        expect(globalThis.navigator.sendBeacon).toHaveBeenCalledTimes(1)
        const [url, blob] = globalThis.navigator.sendBeacon.mock.calls[0]
        expect(url).toMatch(/\/api\/m$/)
        expect(blob.type).toBe('text/plain')
        expect(pendingEvents()).toEqual([])
    })

    it('puts waits in buckets and names how the song was asked for', () => {
        expect([waitBucket(1200), waitBucket(9000), waitBucket(20000), waitBucket(61000)]).toEqual(['ate5', '5a15', '15a30', 'mais30'])
        expect([askedHow('search'), askedHow('link'), askedHow('file'), askedHow('challenge'), askedHow('deep'), askedHow('x')])
            .toEqual(['nome', 'link', 'ficheiro', 'desafio', 'partilha', null])
    })
})
