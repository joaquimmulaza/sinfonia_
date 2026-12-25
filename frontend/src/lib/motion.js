// Motion tokens for the whole app, from the UI/UX design page (24 Dec 2026).
// Rule: animate only when a state changes and the motion explains the change (Apple HIG, Motion).
// Under 300 ms for anything the user does often; ease-out on enter (Emil Kowalski; web.dev easing).
// Nothing on the home screen animates on each visit, no lists, no pulsing cards, no counters.
// With prefers-reduced-motion, show the final state with a short fade only.
export const EASE_OUT = [0.23, 1, 0.32, 1]
export const EASE_IN_OUT = [0.77, 0, 0.175, 1]
export const EASE_SHEET = [0.32, 0.72, 0, 1]

export const DURATION = {
    press: 0.16, // a tap answered (scale, colour), as in the brand note
    exit: 0.15, // leaving is faster than arriving
    enter: 0.25, // a new state comes in (panel, answer, tab content)
    reveal: 0.4, // the challenge result grid: once, never on repeat
    level: 0.25, // a song's level that changed: once, the mark enters at 96 %
    sheet: 0.4, // the «Mais» panel on a phone
}

// A state that comes in: fade and a small rise, or only the fade with reduced motion.
export const enter = (reduce, delay = 0) => ({
    initial: reduce ? { opacity: 0 } : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0, transition: { duration: DURATION.enter, ease: EASE_OUT, delay: reduce ? 0 : delay } },
    exit: { opacity: 0, transition: { duration: DURATION.exit, ease: EASE_OUT } },
})
