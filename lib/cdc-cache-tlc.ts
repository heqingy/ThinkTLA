// Reads TLC's text output (the pinned runs in cdc-cache-sources.ts) into data the
// run widget can animate: the verdict, the trace state by state, and the counts.
// Nothing here is invented: every value comes from the output string.

export type TlcState = {
  /** TLC's state number, from 1. */
  n: number
  /** The action that reached this state, e.g. "Append1"; "Initial predicate" for state 1. */
  action: string
  /** Each variable's value as TLC printed it, e.g. binlog -> "<<1>>". */
  vars: Record<string, string>
}

export type TlcRun = {
  /** null when TLC found no error. */
  error: { kind: string; name: string } | null
  states: TlcState[]
  generated: number
  distinct: number
  left: number
  depth: number
}

const COUNTS = /^(\d+) states generated, (\d+) distinct states found, (\d+) states left on queue\.$/

export function parseTlc(text: string): TlcRun {
  const lines = text.split('\n')
  let error: TlcRun['error'] = null
  const states: TlcState[] = []
  let generated = NaN
  let distinct = NaN
  let left = NaN
  let depth = NaN
  let lastVar: string | null = null
  for (const raw of lines) {
    const line = raw.trimEnd()
    const err = line.match(/^Error: (.+) (\S+) is violated\.$/)
    if (err) {
      error = { kind: err[1], name: err[2] }
      continue
    }
    const st = line.match(/^State (\d+): <(.+?)(?: line \d+, col \d+ to line \d+, col \d+ of module \w+)?>$/)
    if (st) {
      states.push({ n: Number(st[1]), action: st[2], vars: {} })
      lastVar = null
      continue
    }
    const v = line.match(/^\/\\ (\w+) = (.*)$/)
    if (v && states.length) {
      states[states.length - 1].vars[v[1]] = v[2]
      lastVar = v[1]
      continue
    }
    const c = line.match(COUNTS)
    if (c) {
      generated = Number(c[1])
      distinct = Number(c[2])
      left = Number(c[3])
      continue
    }
    const d = line.match(/^The depth of the complete state graph search is (\d+)\.$/)
    if (d) {
      depth = Number(d[1])
      continue
    }
    // A record TLC wrapped onto more lines continues the variable before it.
    if (lastVar && states.length && /^\s+\S/.test(raw)) {
      const s = states[states.length - 1]
      s.vars[lastVar] = `${s.vars[lastVar]} ${line.trim()}`
    }
  }
  return { error, states, generated, distinct, left, depth }
}

/** "<<1, 2>>" -> [1, 2]. */
export function tlaSeq(v: string): number[] {
  const inner = v.replace(/^<<\s*/, '').replace(/\s*>>$/, '')
  return inner ? inner.split(',').map((x) => Number(x.trim())) : []
}

/** The pc record TLC printed, as { Writer: "Append2", ... }, however it was wrapped. */
export function tlaPc(v: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of v.matchAll(/(\w+) \|-> "(\w+)"/g)) out[m[1]] = m[2]
  return out
}
