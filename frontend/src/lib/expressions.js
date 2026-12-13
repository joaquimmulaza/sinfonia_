// Split a lyric line into plain text and expression parts, so expressions can be tapped.
// Each expression is matched once, case-insensitively, at its first free position.
export function splitByExpressions(text, expressions = []) {
    const lower = text.toLowerCase()
    const ranges = []
    for (const expr of expressions) {
        const phrase = (expr.phrase || '').toLowerCase()
        if (!phrase) continue
        let from = 0
        let start = lower.indexOf(phrase, from)
        while (start !== -1 && ranges.some((r) => start < r.end && start + phrase.length > r.start)) {
            from = start + 1
            start = lower.indexOf(phrase, from)
        }
        if (start !== -1) ranges.push({ start, end: start + phrase.length, expr })
    }
    ranges.sort((a, b) => a.start - b.start)

    const parts = []
    let cursor = 0
    for (const r of ranges) {
        if (r.start > cursor) parts.push({ text: text.slice(cursor, r.start) })
        parts.push({ text: text.slice(r.start, r.end), expression: r.expr })
        cursor = r.end
    }
    if (cursor < text.length) parts.push({ text: text.slice(cursor) })
    return parts
}

export function groupByLine(expressions = []) {
    const byLine = new Map()
    for (const expr of expressions) {
        if (!byLine.has(expr.line_index)) byLine.set(expr.line_index, [])
        byLine.get(expr.line_index).push(expr)
    }
    return byLine
}
