import { useEffect, useState } from 'react'

export const MOBILE_QUERY = '(max-width: 767px)'

export function useMediaQuery(query) {
    const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false)
    const [matches, setMatches] = useState(get)
    useEffect(() => {
        if (!window.matchMedia) return undefined
        const list = window.matchMedia(query)
        const update = () => setMatches(list.matches)
        update()
        if (list.addEventListener) {
            list.addEventListener('change', update)
            return () => list.removeEventListener('change', update)
        }
        list.addListener?.(update)
        return () => list.removeListener?.(update)
    }, [query])
    return matches
}
