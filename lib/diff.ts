// A line diff for showing what a fix changes in a spec. The inputs are a few
// dozen lines, so a plain longest-common-subsequence table is enough.

export type DiffOp = {
  kind: 'same' | 'del' | 'add'
  text: string
  /** 0-based line in `before` (same and del). */
  a?: number
  /** 0-based line in `after` (same and add). */
  b?: number
}

const lines = (s: string) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'))

/**
 * A minimal line diff of `before` against `after`. Within each run of changed
 * lines, the removed lines come first and the added lines after them, the way
 * `diff -u` prints a hunk.
 */
export function diffLines(before: string, after: string): DiffOp[] {
  const a = lines(before)
  const b = lines(after)
  const n = a.length
  const m = b.length
  // L[i][j]: the length of the LCS of a[i..] and b[j..].
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const raw: DiffOp[] = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      raw.push({ kind: 'same', text: a[i], a: i, b: j })
      i++
      j++
    } else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) {
      raw.push({ kind: 'del', text: a[i], a: i })
      i++
    } else {
      raw.push({ kind: 'add', text: b[j], b: j })
      j++
    }
  }
  // Removed lines before added lines within a run of changes.
  const out: DiffOp[] = []
  for (let k = 0; k < raw.length; ) {
    if (raw[k].kind === 'same') {
      out.push(raw[k++])
      continue
    }
    const run: DiffOp[] = []
    while (k < raw.length && raw[k].kind !== 'same') run.push(raw[k++])
    out.push(...run.filter((o) => o.kind === 'del'), ...run.filter((o) => o.kind === 'add'))
  }
  return out
}

/** The two sides of a hand-written diff: "+ " adds a line, "- " removes one, anything else is shared. */
export function parseUnified(text: string, prefix = 2): { before: string; after: string } {
  const before: string[] = []
  const after: string[] = []
  for (const line of lines(text)) {
    if (line.startsWith('+')) after.push(line.slice(prefix))
    else if (line.startsWith('-')) before.push(line.slice(prefix))
    else {
      const t = line.startsWith(' '.repeat(prefix)) ? line.slice(prefix) : line.trimStart()
      before.push(t)
      after.push(t)
    }
  }
  return { before: before.join('\n'), after: after.join('\n') }
}

/** Split a line into words, runs of spaces, and single symbols. */
const words = (s: string) => s.match(/\w+|\s+|[^\w\s]/g) ?? []

export type Ranges = [number, number][]

/**
 * The changed parts of two similar lines, as [start, end) character ranges in
 * each, from a word-level diff. Null when the lines share too little to be an
 * edit of one another: the shared text must be at least `minShared` of the
 * shorter line (so a pure insertion pairs) and a quarter of the longer one.
 */
export function inlineChange(x: string, y: string, minShared = 0.6): { x: Ranges; y: Ranges } | null {
  const a = words(x)
  const b = words(y)
  const L = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const xr: Ranges = []
  const yr: Ranges = []
  const push = (r: Ranges, s: number, e: number) => {
    if (r.length && r[r.length - 1][1] === s) r[r.length - 1][1] = e
    else r.push([s, e])
  }
  let i = 0
  let j = 0
  let xa = 0
  let ya = 0
  let shared = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      if (a[i].trim()) shared += a[i].length
      xa += a[i++].length
      ya += b[j++].length
    } else if (j >= b.length || (i < a.length && L[i + 1][j] >= L[i][j + 1])) {
      push(xr, xa, xa + a[i].length)
      xa += a[i++].length
    } else {
      push(yr, ya, ya + b[j].length)
      ya += b[j++].length
    }
  }
  const nx = x.replace(/\s/g, '').length || 1
  const ny = y.replace(/\s/g, '').length || 1
  if (shared / Math.min(nx, ny) < minShared || shared / Math.max(nx, ny) < 0.25) return null
  // A space alone between two marks joins them; marks don't start or end with spaces.
  const tidy = (r: Ranges, s: string): Ranges => {
    const out: Ranges = []
    for (const [p, q] of r) {
      const last = out[out.length - 1]
      if (last && /^\s*$/.test(s.slice(last[1], p))) last[1] = q
      else out.push([p, q])
    }
    return out
      .map(([p, q]): [number, number] => {
        while (p < q && /\s/.test(s[p])) p++
        while (q > p && /\s/.test(s[q - 1])) q--
        return [p, q]
      })
      .filter(([p, q]) => q > p)
  }
  return { x: tidy(xr, x), y: tidy(yr, y) }
}

/**
 * Pair each added line with a removed line from the same run of changes that
 * it edits, so the changed part can be marked. Returns add index → del index.
 */
export function pairEdits(ops: DiffOp[], minShared = 0.6): Map<number, number> {
  const pairs = new Map<number, number>()
  for (let k = 0; k < ops.length; ) {
    if (ops[k].kind === 'same') {
      k++
      continue
    }
    const dels: number[] = []
    const adds: number[] = []
    while (k < ops.length && ops[k].kind !== 'same') (ops[k].kind === 'del' ? dels : adds).push(k++)
    let from = 0
    for (const ai of adds) {
      for (let d = from; d < dels.length; d++) {
        if (inlineChange(ops[dels[d]].text, ops[ai].text, minShared)) {
          pairs.set(ai, dels[d])
          from = d + 1
          break
        }
      }
    }
  }
  return pairs
}

export type DiffRow = { kind: 'op'; index: number } | { kind: 'fold'; from: number; to: number }

/**
 * Which lines to show: every change, `context` unchanged lines on each side of
 * it, and folds for the longer unchanged runs (only when a fold hides at least
 * `minFold` lines). A diff with no changes is shown whole.
 */
export function foldRows(ops: DiffOp[], context = 2, minFold = 3): DiffRow[] {
  const rows: DiffRow[] = []
  if (!ops.some((o) => o.kind !== 'same')) return ops.map((_, index) => ({ kind: 'op', index }))
  for (let k = 0; k < ops.length; ) {
    if (ops[k].kind !== 'same') {
      rows.push({ kind: 'op', index: k++ })
      continue
    }
    const start = k
    while (k < ops.length && ops[k].kind === 'same') k++
    const end = k // exclusive
    const keepHead = start === 0 ? 0 : context
    const keepTail = end === ops.length ? 0 : context
    const hidden = end - start - keepHead - keepTail
    if (hidden < minFold) {
      for (let q = start; q < end; q++) rows.push({ kind: 'op', index: q })
      continue
    }
    for (let q = start; q < start + keepHead; q++) rows.push({ kind: 'op', index: q })
    rows.push({ kind: 'fold', from: start + keepHead, to: end - keepTail })
    for (let q = end - keepTail; q < end; q++) rows.push({ kind: 'op', index: q })
  }
  return rows
}
