// A cache fed by change data capture (CDC): the same model as public/specs/CdcCache.tla.
//
// One key, two writes. A write reaches the database in two phases: it is appended to the binlog
// (the replication log) first, and the storage engine makes it visible to readers later. Two paths
// feed the cache: CDC reads the binlog, and a poller copies the table.
//
// Steps are the PlusCal labels, one per step, in the order TLC's Next lists them:
//   Writer: Append1, Append2                append a write to the binlog (its version is its position)
//   Engine: Commit1, Commit2                make the next binlog entry visible in the table
//   CDC:    Push1, Push2                    push a binlog entry to the cache (naive, monotone, wait, both)
//           Push1, ReadTable1, Install1,    read-through: the push reads the table, then installs what
//           Push2, ReadTable2, Install2     it read in a separate step
//   Poll:   Poll                            copy the table into the cache, or stop
//           Poll, PollRead, PollInstall     read-through: the poller reads, then installs, separately
//
// Properties (see the spec for the TLA+ text):
//   (a) Visible            <>(tbl = 2)                 every write eventually reaches the table
//   (b) CacheNotAhead      cache <= tbl                  the cache never holds a newer version
//   (c) CacheNeverGoesBack [][cache' >= cache]_cache    no step moves the cache to an older version

import { explore, traceTo, type Action, type Exploration, type Spec } from './checker.ts'
import { checkEventually, type Lasso } from './liveness.ts'

/** Which rules the cache follows (the Fix constant in the spec). */
export type Fix = 'naive' | 'monotone' | 'wait' | 'both' | 'readthrough' | 'readcas'

export const FIXES: Fix[] = ['naive', 'monotone', 'wait', 'both', 'readthrough', 'readcas']

export const FIX_NAME: Record<Fix, string> = {
  naive: 'Naive',
  monotone: 'Monotone',
  wait: 'Wait for visibility',
  both: 'Monotone and wait',
  readthrough: 'Read through',
  readcas: 'Read through, install if newer',
}

type CdcPc = 'Push1' | 'ReadTable1' | 'Install1' | 'Push2' | 'ReadTable2' | 'Install2' | 'Done'

export type CdcState = {
  /** Versions appended to the binlog, in order. A write's version is its position (1, 2). */
  binlog: number[]
  /** The version readers see in the table (0 = empty). */
  tbl: number
  /** The version the cache holds (0 = empty). */
  cache: number
  /** How many binlog entries CDC has pushed. */
  pushed: number
  /** The version CDC read from the table (read-through only; 0 otherwise). */
  rd: number
  /** The version the poller read from the table (read-through only; 0 otherwise). */
  pr: number
  pc: {
    writer: 'Append1' | 'Append2' | 'Done'
    engine: 'Commit1' | 'Commit2' | 'Done'
    cdc: CdcPc
    poll: 'Poll' | 'PollRead' | 'PollInstall' | 'Done'
  }
}

/** The process numbers, as in PlusCal's `self`. */
export const PROC = { writer: 1, engine: 2, cdc: 3, poll: 4 } as const

export function cdcSpec(fix: Fix): Spec<CdcState> {
  const monotone = fix === 'monotone' || fix === 'both'
  const waitVisible = fix === 'wait' || fix === 'both'
  const readThrough = fix === 'readthrough' || fix === 'readcas'
  const cas = fix === 'readcas'
  /** The value the cache holds after CDC pushes binlog entry v (not read-through). */
  const onPush = (s: CdcState, v: number) => (monotone && s.cache >= v ? s.cache : v)
  /** The value the cache holds after installing v, read from the table (read-through). */
  const installRT = (s: CdcState, v: number) => (cas && v <= s.cache ? s.cache : v)
  /** Whether the poller has work to do: naive copies whenever the two differ, the rest only when the table is ahead. */
  const stale = (s: CdcState) => (fix === 'naive' ? s.cache !== s.tbl : s.cache < s.tbl)

  return {
    init: [
      {
        binlog: [],
        tbl: 0,
        cache: 0,
        pushed: 0,
        rd: 0,
        pr: 0,
        pc: { writer: 'Append1', engine: 'Commit1', cdc: 'Push1', poll: 'Poll' },
      },
    ],
    next: (s) => {
      const out: Action<CdcState>[] = []
      const len = s.binlog.length
      const { pc } = s

      // Writer: append the next write to the binlog. Its version is its position.
      if (pc.writer !== 'Done') {
        out.push({
          label: pc.writer,
          proc: PROC.writer,
          next: {
            ...s,
            binlog: [...s.binlog, len + 1],
            pc: { ...pc, writer: pc.writer === 'Append1' ? 'Append2' : 'Done' },
          },
        })
      }

      // Engine: make the next binlog entry visible in the table.
      if (pc.engine !== 'Done' && s.tbl < len) {
        out.push({
          label: pc.engine,
          proc: PROC.engine,
          next: { ...s, tbl: s.tbl + 1, pc: { ...pc, engine: pc.engine === 'Commit1' ? 'Commit2' : 'Done' } },
        })
      }

      // CDC. Push waits for the table (with "wait") before it reads or pushes entry 1 or 2.
      if (pc.cdc === 'Push1' && len >= 1 && (!waitVisible || s.tbl >= 1)) {
        out.push({
          label: 'Push1',
          proc: PROC.cdc,
          next: readThrough
            ? { ...s, pc: { ...pc, cdc: 'ReadTable1' } }
            : { ...s, cache: onPush(s, 1), pushed: 1, pc: { ...pc, cdc: 'Push2' } },
        })
      }
      if (pc.cdc === 'ReadTable1') {
        out.push({ label: 'ReadTable1', proc: PROC.cdc, next: { ...s, rd: s.tbl, pc: { ...pc, cdc: 'Install1' } } })
      }
      if (pc.cdc === 'Install1') {
        out.push({
          label: 'Install1',
          proc: PROC.cdc,
          next: { ...s, cache: installRT(s, s.rd), pushed: 1, pc: { ...pc, cdc: 'Push2' } },
        })
      }
      if (pc.cdc === 'Push2' && len >= 2 && (!waitVisible || s.tbl >= 2)) {
        out.push({
          label: 'Push2',
          proc: PROC.cdc,
          next: readThrough
            ? { ...s, pc: { ...pc, cdc: 'ReadTable2' } }
            : { ...s, cache: onPush(s, 2), pushed: 2, pc: { ...pc, cdc: 'Done' } },
        })
      }
      if (pc.cdc === 'ReadTable2') {
        out.push({ label: 'ReadTable2', proc: PROC.cdc, next: { ...s, rd: s.tbl, pc: { ...pc, cdc: 'Install2' } } })
      }
      if (pc.cdc === 'Install2') {
        out.push({
          label: 'Install2',
          proc: PROC.cdc,
          next: { ...s, cache: installRT(s, s.rd), pushed: 2, pc: { ...pc, cdc: 'Done' } },
        })
      }

      // Poller: the loop runs while the cache isn't at version 2 or CDC hasn't finished.
      if (pc.poll === 'Poll') {
        const looping = s.cache !== 2 || s.pushed < 2
        if (!looping) {
          out.push({ label: 'Poll', proc: PROC.poll, next: { ...s, pc: { ...pc, poll: 'Done' } } })
        } else if (stale(s)) {
          out.push({
            label: 'Poll',
            proc: PROC.poll,
            next: readThrough ? { ...s, pc: { ...pc, poll: 'PollRead' } } : { ...s, cache: s.tbl },
          })
        }
      }
      if (pc.poll === 'PollRead') {
        out.push({ label: 'PollRead', proc: PROC.poll, next: { ...s, pr: s.tbl, pc: { ...pc, poll: 'PollInstall' } } })
      }
      if (pc.poll === 'PollInstall') {
        out.push({
          label: 'PollInstall',
          proc: PROC.poll,
          next: { ...s, cache: installRT(s, s.pr), pc: { ...pc, poll: 'Poll' } },
        })
      }
      return out
    },
    key: (s) =>
      `${s.binlog.join(',')}|${s.tbl}|${s.cache}|${s.pushed}|${s.rd}|${s.pr}|${s.pc.writer},${s.pc.engine},${s.pc.cdc},${s.pc.poll}`,
    isTerminal: (s) => s.pc.writer === 'Done' && s.pc.engine === 'Done' && s.pc.cdc === 'Done' && s.pc.poll === 'Done',
  }
}

export function exploreCdc(fix: Fix): Exploration<CdcState> {
  return explore(cdcSpec(fix))
}

/** Fairness: every process is a weakly fair `fair process`, as in the spec. */
const PROCS = [1, 2, 3, 4]

/** (d) the cache eventually holds the last version: <>(cache = 2). */
export function checkFresh(ex: Exploration<CdcState>): Lasso {
  return checkEventually(ex, (s) => s.cache === 2, 'weak', PROCS)
}

/** (a) every write eventually reaches the table: <>(tbl = 2). */
export function checkVisible(ex: Exploration<CdcState>): Lasso {
  return checkEventually(ex, (s) => s.tbl === 2, 'weak', PROCS)
}

/** (b) cache <= tbl in every state. Returns the shortest trace (TLC's first error) or null. */
export function checkCacheNotAhead(ex: Exploration<CdcState>): number[] | null {
  const bad = ex.nodes.find((nd) => nd.state.cache > nd.state.tbl)
  return bad ? traceTo(ex, bad.id) : null
}

/**
 * (c) the cache never goes back: [][cache' >= cache]. Returns the trace to the step that goes back
 * (its last node is the state after that step), or null.
 */
export function checkCacheNeverGoesBack(ex: Exploration<CdcState>): number[] | null {
  const e = ex.edges.find((x) => ex.nodes[x.to].state.cache < ex.nodes[x.from].state.cache)
  return e ? [...traceTo(ex, e.from), e.to] : null
}

export type CdcResult = {
  fix: Fix
  distinct: number
  generated: number
  depth: number
  visible: boolean
  fresh: boolean
  notAhead: boolean
  neverBack: boolean
  /** Node ids, initial state first, for each violated property (null if it holds). */
  traceB: number[] | null
  traceC: number[] | null
}

/** Everything the chapter reports for one variant, from one exploration. */
export function checkAll(fix: Fix): CdcResult {
  const ex = exploreCdc(fix)
  const traceB = checkCacheNotAhead(ex)
  const traceC = checkCacheNeverGoesBack(ex)
  return {
    fix,
    distinct: ex.nodes.length,
    generated: ex.generated,
    depth: Math.max(...ex.nodes.map((nd) => nd.depth)),
    visible: checkVisible(ex).ok,
    fresh: checkFresh(ex).ok,
    notAhead: traceB === null,
    neverBack: traceC === null,
    traceB,
    traceC,
  }
}
