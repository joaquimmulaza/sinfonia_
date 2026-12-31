import { beforeEach, describe, expect, it } from 'vitest'
import { PROGRESS_KEY, emptyProgress } from './progress'
import {
    HISTORY_KEY, LAYERS_KEY, NOTES, dismissNote, emptyLayers, layerFromCounts, loadLayers,
    noteChallengeDone, noteSongOpened, saveLayers,
} from './layers'
import { continueFor } from './continueCard'

const memory = () => {
    const data = new Map()
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => { data.set(key, String(value)) },
        removeItem: (key) => { data.delete(key) },
    }
}

beforeEach(() => localStorage.clear())

describe('layerFromCounts', () => {
    it('opens each layer at its threshold', () => {
        expect(layerFromCounts({})).toBe(0)
        expect(layerFromCounts({ songsOpened: 1 })).toBe(1)
        expect(layerFromCounts({ songsOpened: 1, challengesDone: 1 })).toBe(2)
        expect(layerFromCounts({ challengesDone: 2 })).toBe(2)
        expect(layerFromCounts({ challengesDone: 3 })).toBe(3)
        expect(layerFromCounts({ friendChallengeDone: true })).toBe(3)
        expect(layerFromCounts({ songsOpened: 1, challengesDone: 1, friendChallengeDone: true })).toBe(3)
    })
})

describe('sinfonia:camadas:v1', () => {
    it('starts at layer 0 on a new phone', () => {
        const storage = memory()
        expect(loadLayers(storage)).toEqual(emptyLayers())
        expect(JSON.parse(storage.getItem(LAYERS_KEY)).reached).toBe(0)
    })

    it('only goes up: a layer once shown never hides again', () => {
        const storage = memory()
        noteSongOpened(storage)
        expect(loadLayers(storage).reached).toBe(1)
        noteChallengeDone({}, storage)
        expect(loadLayers(storage).reached).toBe(2)
        noteChallengeDone({}, storage)
        noteChallengeDone({}, storage)
        expect(loadLayers(storage).reached).toBe(3)
        saveLayers({ ...loadLayers(storage), songsOpened: 0, challengesDone: 0, reached: 1 }, storage)
        expect(loadLayers(storage).reached).toBe(3)
        expect(loadLayers(storage).challengesDone).toBe(3)
    })

    it('a friend challenge jumps to layer 3 even on the first play', () => {
        const storage = memory()
        noteSongOpened(storage)
        noteChallengeDone({ friend: true }, storage)
        expect(loadLayers(storage)).toMatchObject({ reached: 3, friendChallengeDone: true, challengesDone: 1 })
    })

    it('migrates history to at least layer 1, and does not treat history as a life counter', () => {
        const storage = memory()
        storage.setItem(HISTORY_KEY, JSON.stringify([{ id: '1', title: 'Imagine' }]))
        expect(loadLayers(storage).reached).toBe(1)
        storage.setItem(HISTORY_KEY, '[]')
        expect(loadLayers(storage).reached).toBe(1)
    })

    it('migrates one play to layer 2 and three plays or a friend badge to layer 3', () => {
        const one = memory()
        one.setItem(PROGRESS_KEY, JSON.stringify({ ...emptyProgress(), plays: [{ song: 'a|b' }] }))
        expect(loadLayers(one).reached).toBe(2)

        const three = memory()
        three.setItem(PROGRESS_KEY, JSON.stringify({
            ...emptyProgress(),
            plays: [{ song: 'a|b' }, { song: 'c|d' }, { song: 'e|f' }],
        }))
        expect(loadLayers(three).reached).toBe(3)

        const friend = memory()
        friend.setItem(PROGRESS_KEY, JSON.stringify({ ...emptyProgress(), plays: [{ song: 'a|b' }], badges: ['friend'] }))
        expect(loadLayers(friend).reached).toBe(3)
    })

    it('keeps dismissed one-time lines, and dismissing never lowers the layer', () => {
        const storage = memory()
        noteSongOpened(storage)
        dismissNote(NOTES.invite, storage)
        expect(loadLayers(storage).dismissed).toContain(NOTES.invite)
        expect(loadLayers(storage).reached).toBe(1)
    })
})

describe('weekly song by layer', () => {
    const weekly = { title: 'Aquarela', artist: 'Toquinho' }
    it('hides the song of the week before layer 3', () => {
        expect(continueFor({ progress: emptyProgress(), weekly, layer: 0 })).toBeNull()
        expect(continueFor({ progress: emptyProgress(), weekly, layer: 1 })).toBeNull()
        expect(continueFor({ progress: emptyProgress(), weekly, layer: 2 })).toBeNull()
    })
    it('shows the song of the week from layer 3', () => {
        expect(continueFor({ progress: emptyProgress(), weekly, layer: 3 })).toEqual({ kind: 'weekly', weekly })
    })
    it('still puts answering a friend first, even on a first visit', () => {
        expect(continueFor({ answering: { title: 'X' }, weekly, layer: 0 })).toEqual({ kind: 'answer', title: 'X' })
    })
})
