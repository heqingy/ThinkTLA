import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAll, exploreCdc, type Fix } from './cdc-cache.ts'
import { TLC_FIXED, TLC_NAIVE, TLC_READTHROUGH } from './cdc-cache-sources.ts'
import { parseTlc, tlaPc, tlaSeq } from './cdc-cache-tlc.ts'

// The run widget animates what parseTlc reads from the pinned TLC output. These tests check the
// parse, and that the browser model reproduces the same trace, state by state.

const PC_KEY = { Writer: 'writer', Engine: 'engine', CDC: 'cdc', Poller: 'poll' } as const

function sameTrace(fix: Fix, trace: number[], text: string) {
  const run = parseTlc(text)
  const ex = exploreCdc(fix)
  assert.equal(run.states.length, trace.length, 'trace length')
  run.states.forEach((t, i) => {
    const s = ex.nodes[trace[i]].state
    if (i > 0) assert.equal(t.action, ex.nodes[trace[i]].via!.label, `state ${t.n} action`)
    assert.deepEqual(tlaSeq(t.vars.binlog), s.binlog, `state ${t.n} binlog`)
    assert.equal(Number(t.vars.tbl), s.tbl, `state ${t.n} tbl`)
    assert.equal(Number(t.vars.cache), s.cache, `state ${t.n} cache`)
    assert.equal(Number(t.vars.pushed), s.pushed, `state ${t.n} pushed`)
    assert.equal(Number(t.vars.rd), s.rd, `state ${t.n} rd`)
    assert.equal(Number(t.vars.pr), s.pr, `state ${t.n} pr`)
    const pc = tlaPc(t.vars.pc)
    for (const [k, v] of Object.entries(PC_KEY)) assert.equal(pc[k], s.pc[v], `state ${t.n} pc[${k}]`)
  })
}

test('naive run: the CacheNotAhead violation, its 3 states, and the counts', () => {
  const run = parseTlc(TLC_NAIVE)
  assert.deepEqual(run.error, { kind: 'Invariant', name: 'CacheNotAhead' })
  assert.deepEqual(
    run.states.map((s) => s.action),
    ['Initial predicate', 'Append1', 'Push1'],
  )
  assert.deepEqual([run.generated, run.distinct, run.left, run.depth], [5, 5, 2, 3])
  sameTrace('naive', checkAll('naive').traceB!, TLC_NAIVE)
})

test('read-through run: the CacheNeverGoesBack violation, its 9 states, and wrapped pc records', () => {
  const run = parseTlc(TLC_READTHROUGH)
  assert.deepEqual(run.error, { kind: 'Action property', name: 'CacheNeverGoesBack' })
  assert.equal(run.states.length, 9)
  assert.deepEqual(tlaPc(run.states[2].vars.pc), { Writer: 'Append2', Engine: 'Commit1', CDC: 'ReadTable1', Poller: 'Poll' })
  assert.deepEqual([run.generated, run.distinct, run.left, run.depth], [172, 100, 27, 9])
  sameTrace('readthrough', checkAll('readthrough').traceC!, TLC_READTHROUGH)
})

test('fixed run: no error, and the counts match the browser model', () => {
  const run = parseTlc(TLC_FIXED)
  assert.equal(run.error, null)
  assert.equal(run.states.length, 0)
  assert.deepEqual([run.generated, run.distinct, run.left, run.depth], [27, 16, 0, 8])
  const r = checkAll('both')
  assert.equal(r.generated, run.generated)
  assert.equal(r.distinct, run.distinct)
})
