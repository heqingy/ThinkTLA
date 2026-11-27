'use client'

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { motion } from 'motion/react'
import { TLC_FIXED, TLC_NAIVE, TLC_READTHROUGH } from '../lib/cdc-cache-sources.ts'
import { parseTlc, tlaPc, type TlcState } from '../lib/cdc-cache-tlc.ts'
import { Code } from './Code.tsx'
import { useReducedMotion } from './motion.ts'
import { Button, Lab } from './ui.tsx'

// One TLC run on the CDC spec, replayed from TLC's own output (cdc-cache-sources.ts): the
// breadth-first search level by level, the verdict, the counterexample state by state, and
// TLC's counts. The raw output stays one click away. Every value shown is parsed from the
// output string, and lib/cdc-cache-tlc.test.ts checks the browser model reproduces the trace.

type RunId = 'naive' | 'readthrough' | 'fixed'

type Col = { key: string; label: string; hint?: string }

const RUNS: Record<RunId, { raw: string; title: string; command: string; cols: Col[] }> = {
  naive: {
    raw: TLC_NAIVE,
    title: 'Run TLC: the naive cache, checking CacheNotAhead',
    command: 'java -jar tla2tools.jar -workers 1 -config CdcCache.cfg CdcCache.tla',
    cols: [
      { key: 'binlog', label: 'binlog' },
      { key: 'tbl', label: 'table', hint: 'tbl' },
      { key: 'cache', label: 'cache' },
    ],
  },
  readthrough: {
    raw: TLC_READTHROUGH,
    title: 'Run TLC: read through, checking CacheNeverGoesBack',
    command: 'Fix = "readthrough", PROPERTY CacheNeverGoesBack',
    cols: [
      { key: 'binlog', label: 'binlog' },
      { key: 'tbl', label: 'table', hint: 'tbl' },
      { key: 'rd', label: 'CDC read', hint: 'rd' },
      { key: 'pr', label: 'poll read', hint: 'pr' },
      { key: 'cache', label: 'cache' },
    ],
  },
  fixed: {
    raw: TLC_FIXED,
    title: 'Run TLC: monotone and wait, checking all four properties',
    command: 'java -jar tla2tools.jar -workers 1 -config CdcCacheFixed.cfg CdcCache.tla',
    cols: [],
  },
}

/** Which process took a step, from its label: the lanes widget's colors. */
function who(action: string): { name: string; tone: string } | null {
  if (action.startsWith('Append')) return { name: 'Writer', tone: 't1' }
  if (action.startsWith('Commit')) return { name: 'Engine', tone: 't2' }
  if (/^(Push|ReadTable|Install)/.test(action)) return { name: 'CDC', tone: 't3' }
  if (action.startsWith('Poll')) return { name: 'Poller', tone: 't4' }
  return null
}

const num = (s: TlcState, k: string) => Number(s.vars[k])
const ver = (v: number) => (v === 0 ? 'version 0 (empty)' : `version ${v}`)

/** What one step does, in words, from the two states TLC printed on either side of it. */
function describe(prev: TlcState | null, cur: TlcState): string {
  const a = cur.action
  if (!prev) return 'Start. The binlog, the table, and the cache are empty.'
  const n = a.slice(-1)
  if (a.startsWith('Append')) return `The writer appends write ${n} to the binlog.`
  if (a.startsWith('Commit')) return `The storage engine commits ${ver(num(cur, 'tbl'))} to the table.`
  const pcNow = tlaPc(cur.vars.pc)
  if (a.startsWith('Push')) {
    if (pcNow.CDC?.startsWith('ReadTable')) return `CDC takes binlog entry ${n}. Its next step reads the table.`
    return `CDC pushes binlog entry ${n} to the cache.`
  }
  if (a.startsWith('ReadTable')) return `CDC reads the table and gets ${ver(num(cur, 'rd'))}.`
  if (a.startsWith('Install')) return `CDC installs what it read earlier, ${ver(num(cur, 'rd'))}, in the cache.`
  if (a === 'PollRead') return `The poller reads the table and gets ${ver(num(cur, 'pr'))}.`
  if (a === 'PollInstall') return `The poller installs what it read, ${ver(num(cur, 'pr'))}, in the cache.`
  if (a === 'Poll') {
    if (tlaPc(cur.vars.pc).Poller === 'PollRead') return 'The poller starts a poll. Its next step reads the table.'
    return `The poller copies the table into the cache.`
  }
  return a
}

/** Where the run breaks its property: the state, and what is wrong in it. */
function badness(run: ReturnType<typeof parseTlc>) {
  if (!run.error || !run.states.length) return null
  const last = run.states[run.states.length - 1]
  if (run.error.name === 'CacheNotAhead') {
    return {
      at: run.states.length - 1,
      why: `In state ${last.n} the cache holds ${ver(num(last, 'cache'))} and the table holds ${ver(num(last, 'tbl'))}. The cache is ahead of the table.`,
      note: `${num(last, 'cache')} > table ${num(last, 'tbl')}`,
    }
  }
  const before = run.states[run.states.length - 2]
  return {
    at: run.states.length - 1,
    why: `The step to state ${last.n} moves the cache from ${ver(num(before, 'cache'))} back to ${ver(num(last, 'cache'))}.`,
    note: `${num(before, 'cache')} → ${num(last, 'cache')}`,
  }
}

type Phase = 'idle' | 'search' | 'trace' | 'done'

/** Run the animation once the widget scrolls into view, or when asked. */
function usePlayer(rows: number, levels: number, reduce: boolean) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [level, setLevel] = useState(0)
  const [shown, setShown] = useState(0)
  const start = () => {
    if (reduce) {
      setLevel(levels)
      setShown(rows)
      setPhase('done')
      return
    }
    setLevel(0)
    setShown(0)
    setPhase('search')
  }
  const finish = () => {
    setLevel(levels)
    setShown(rows)
    setPhase('done')
  }
  useEffect(() => {
    if (phase === 'search') {
      if (level >= levels) {
        const t = setTimeout(() => setPhase(rows ? 'trace' : 'done'), 250)
        return () => clearTimeout(t)
      }
      const t = setTimeout(() => setLevel((l) => l + 1), Math.max(120, 900 / levels))
      return () => clearTimeout(t)
    }
    if (phase === 'trace') {
      if (shown >= rows) {
        setPhase('done')
        return
      }
      const t = setTimeout(() => setShown((s) => s + 1), shown === 0 ? 150 : 520)
      return () => clearTimeout(t)
    }
  }, [phase, level, shown, rows, levels])
  return { phase, level, shown, start, finish }
}

function useAutoplay(ref: RefObject<HTMLElement | null>, go: () => void, idle: boolean) {
  const fired = useRef(false)
  // The latest start function, so a late reduced-motion preference is honored.
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => {
    const el = ref.current
    if (!el || fired.current || !idle || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !fired.current) {
          fired.current = true
          io.disconnect()
          goRef.current()
        }
      },
      { threshold: 0.35 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [ref, idle])
}

function RawOutput({ raw }: { raw: string }) {
  return (
    <details className="cr-raw">
      <summary>Raw TLC output</summary>
      <Code code={raw} />
    </details>
  )
}

function Verdict({ run }: { run: ReturnType<typeof parseTlc> }) {
  return (
    <p className={`cr-verdict ${run.error ? 'is-bad' : 'is-ok'}`}>
      <span className="cr-mark" aria-hidden>
        {run.error ? '✗' : '✓'}
      </span>
      {run.error ? (
        <span>
          {run.error.kind} <code>{run.error.name}</code> is violated.
        </span>
      ) : (
        <span>Model checking completed. No error has been found.</span>
      )}
    </p>
  )
}

function Counts({ run }: { run: ReturnType<typeof parseTlc> }) {
  return (
    <p className="cr-counts">
      {run.generated} states generated, {run.distinct} distinct states found, {run.left} states left on queue. The
      depth of the complete state graph search is {run.depth}.
    </p>
  )
}

/** The short form for the "Run it in real TLC" box: the search, the verdict TLC ends with, and the raw output. */
function CompactRun({ id }: { id: RunId }) {
  const run = useMemo(() => parseTlc(RUNS[id].raw), [id])
  const reduce = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const p = usePlayer(0, run.depth, reduce)
  useAutoplay(root, p.start, p.phase === 'idle')
  return (
    <div className="cr cr-compact" ref={root}>
      <SearchBar run={run} phase={p.phase} level={p.level} />
      {p.phase === 'done' && (
        <motion.div initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
          <Verdict run={run} />
          {run.states.length > 0 && (
            <p className="cr-compact-note">A counterexample of {run.states.length} states, the same as the run above.</p>
          )}
          <Counts run={run} />
        </motion.div>
      )}
      <RawOutput raw={RUNS[id].raw} />
    </div>
  )
}

function SearchBar({ run, phase, level }: { run: ReturnType<typeof parseTlc>; phase: Phase; level: number }) {
  const searching = phase === 'search'
  const searched = phase === 'trace' || phase === 'done'
  return (
    <div className={`cr-search ${searching ? 'is-on' : ''} ${searched ? 'is-done' : ''}`} aria-live="polite">
      {phase === 'idle' ? (
        <span>TLC hasn’t run yet.</span>
      ) : (
        <>
          <span className="cr-levels" aria-hidden>
            {Array.from({ length: run.depth }, (_, i) => (
              <span key={i} className={i < level ? 'is-on' : ''} />
            ))}
          </span>
          <span>
            {searching
              ? `Searching breadth first: level ${Math.max(1, level)} of the state graph`
              : run.error
                ? `Stopped at level ${run.depth}: ${run.error.kind === 'Invariant' ? 'a state there breaks the invariant' : 'a step there breaks the property'}.`
                : `Searched all ${run.depth} levels of the state graph.`}
          </span>
        </>
      )}
    </div>
  )
}

export function CdcCacheRun({ run: id, compact }: { run: RunId; compact?: boolean }) {
  if (compact) return <CompactRun id={id} />
  return <FullRun id={id} />
}

function FullRun({ id }: { id: RunId }) {
  const spec = RUNS[id]
  const run = useMemo(() => parseTlc(spec.raw), [spec.raw])
  const bad = useMemo(() => badness(run), [run])
  const reduce = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const p = usePlayer(run.states.length, run.depth, reduce)
  useAutoplay(root, p.start, p.phase === 'idle')

  const searched = p.phase === 'trace' || p.phase === 'done'
  const cols = spec.cols

  return (
    <div ref={root}>
      <Lab className="cr" title={spec.title}>
        <div className="cr-top">
          <code className="cr-cmd">{spec.command}</code>
          <div className="cr-actions">
            {p.phase === 'idle' && (
              <Button variant="primary" onClick={p.start}>
                Run TLC
              </Button>
            )}
            {(p.phase === 'search' || p.phase === 'trace') && <Button onClick={p.finish}>Skip to the end</Button>}
            {p.phase === 'done' && <Button onClick={p.start}>Run again</Button>}
          </div>
        </div>

        <SearchBar run={run} phase={p.phase} level={p.level} />

        {searched && (
          <motion.div initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
            <Verdict run={run} />
          </motion.div>
        )}

        {searched && run.states.length > 0 && (
          <div className="cr-trace">
            <p className="cr-trace-head">The behavior up to this point:</p>
            <div className="cr-grid" style={{ ['--cr-cols' as string]: cols.length }}>
              <div className="cr-row is-head" aria-hidden>
                <span>State</span>
                <span>Step</span>
                <span className="cr-vals">
                  {cols.map((c) => (
                    <span key={c.key} className="cr-v" title={c.hint}>
                      {c.label}
                    </span>
                  ))}
                </span>
              </div>
              <ol className="cr-rows">
                {run.states.slice(0, p.shown).map((s, i) => {
                  const prev = i > 0 ? run.states[i - 1] : null
                  const w = who(s.action)
                  const isBad = bad?.at === i
                  return (
                    <motion.li
                      key={s.n}
                      className={`cr-row ${w?.tone ?? ''} ${isBad ? 'is-bad' : ''}`}
                      initial={reduce || p.phase === 'done' ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3 }}
                    >
                      <span className="cr-n">{s.n}</span>
                      <span className="cr-step">
                        {w ? (
                          <span className={`cr-who ${w.tone}`}>
                            {w.name} <code>{s.action}</code>
                          </span>
                        ) : (
                          <span className="cr-who is-init">Initial state</span>
                        )}
                        <span className="cr-desc">{describe(prev, s)}</span>
                      </span>
                      <span className="cr-vals">
                        {cols.map((c) => {
                          const changed = prev && prev.vars[c.key] !== s.vars[c.key]
                          const wrong = isBad && c.key === 'cache'
                          return (
                            <span key={c.key} className={`cr-v ${changed ? 'is-changed' : ''} ${wrong ? 'is-wrong' : ''}`}>
                              <span className="cr-k">{c.label}</span>
                              <code>{s.vars[c.key]}</code>
                              {wrong && <span className="cr-why">{bad!.note}</span>}
                            </span>
                          )
                        })}
                      </span>
                    </motion.li>
                  )
                })}
              </ol>
            </div>
          </div>
        )}

        {p.phase === 'done' && (
          <>
            {bad && <p className="cr-explain">{bad.why}</p>}
            <Counts run={run} />
          </>
        )}

        <RawOutput raw={spec.raw} />
      </Lab>
    </div>
  )
}
