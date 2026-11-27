import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { diffLines, foldRows, inlineChange, pairEdits, parseUnified, type DiffOp } from './diff.ts'
import { COUNTER, COUNTER_FIXED } from './sources.ts'
import { WIRE_ATOMIC, WIRE_SPLIT } from './wire-transfer-sources.ts'
import { FIXED_PROCESS, SPLIT_PROCESS } from './stuck-transition-sources.ts'
import { ALGORITHM, DIFF } from './split-brain-restart-sources.ts'
import { COLLECTOR, KILL_STEP, KILL_STEP_UNFENCED } from './orphan-cleanup-sources.ts'

const spec = (name: string) => readFileSync(fileURLToPath(new URL(`../public/specs/${name}`, import.meta.url)), 'utf8')

const sides = (ops: DiffOp[]) => ({
  before: ops.filter((o) => o.kind !== 'add').map((o) => o.text).join('\n'),
  after: ops.filter((o) => o.kind !== 'del').map((o) => o.text).join('\n'),
})

/** The +/- lines of a diff, the way `diff -u` prints them (without context). */
const changes = (ops: DiffOp[]) => ops.filter((o) => o.kind !== 'same').map((o) => (o.kind === 'del' ? '-' : '+') + o.text)

test('a diff rebuilds both sides exactly', () => {
  for (const [a, b] of [
    [COUNTER, COUNTER_FIXED],
    [WIRE_SPLIT, WIRE_ATOMIC],
    [SPLIT_PROCESS, FIXED_PROCESS],
    [ALGORITHM.original, ALGORITHM.fix1],
    [ALGORITHM.original, ALGORITHM.fix2],
    [KILL_STEP_UNFENCED, KILL_STEP],
    ['', 'x'],
    ['x', ''],
    ['a\nb\nc', 'a\nb\nc'],
  ]) {
    const s = sides(diffLines(a, b))
    assert.equal(s.before, a.replace(/\n$/, ''))
    assert.equal(s.after, b.replace(/\n$/, ''))
  }
})

test('the counter fix: three labels become one', () => {
  assert.deepEqual(changes(diffLines(COUNTER, COUNTER_FIXED)), [
    '-  read:',
    '-    temp[self] := counter;',
    '-  add:',
    '-    temp[self] := temp[self] + 1;',
    '-  write:',
    '+  atomicAdd:',
    '+    temp[self] := counter + 1;',
  ])
})

test('the wire-transfer fix: Check and Withdraw become one label', () => {
  assert.deepEqual(changes(diffLines(WIRE_SPLIT, WIRE_ATOMIC)), ['-  Check:', '+  CheckAndWithdraw:', '-  Withdraw:'])
})

test('the stuck-transition fix: SetWork goes, its write joins Begin', () => {
  const ops = diffLines(SPLIT_PROCESS, FIXED_PROCESS)
  // Same size of change as `diff -u StuckTransition.tla StuckTransitionFixed.tla` on the process: 7 lines out, none in.
  assert.equal(ops.filter((o) => o.kind === 'del').length, 7)
  assert.equal(ops.filter((o) => o.kind === 'add').length, 0)
  assert.ok(changes(ops).includes('-SetWork:'))
})

test('the page excerpts are verbatim from the spec files', () => {
  assert.ok(spec('StuckTransition.tla').includes(SPLIT_PROCESS))
  assert.ok(spec('StuckTransitionFixed.tla').includes(FIXED_PROCESS))
  assert.ok(spec('WireTransfer.tla').includes(WIRE_SPLIT))
  assert.ok(spec('WireTransferFixed.tla').includes(WIRE_ATOMIC))
  assert.ok(spec('SplitBrain.tla').includes(ALGORITHM.original))
  assert.ok(spec('SplitBrainFix1.tla').includes(ALGORITHM.fix1))
  assert.ok(spec('SplitBrainFix2.tla').includes(ALGORITHM.fix2))
  assert.ok(COLLECTOR.includes(KILL_STEP))
  assert.ok(spec('OrphanCleanup.tla').includes(KILL_STEP))
})

test('split-brain fix diffs match diff -u of the spec files', () => {
  assert.deepEqual(changes(diffLines(ALGORITHM.original, ALGORITHM.fix1)), [
    '-  done = FALSE;',
    '+  done = FALSE,',
    '+  taskIds = {};',
    '-  WouldRemove(w) == TRUE',
    '+  WouldRemove(w) == w.id \\in taskIds',
    '+    taskIds := {w.id: w \\in workers};',
  ])
  assert.equal(changes(diffLines(ALGORITHM.original, ALGORITHM.fix2)).length, 14)
})

test('a hand-written diff parses into its two sides', () => {
  const { before, after } = parseUnified(DIFF.fix1)
  assert.ok(before.includes('WouldRemove(w) == TRUE'))
  assert.ok(!before.includes('taskIds'))
  assert.ok(after.includes('WouldRemove(w) == w.id \\in taskIds'))
  assert.ok(!after.includes('WouldRemove(w) == TRUE'))
  // Re-diffing the two sides gives back the same + and - lines.
  const written = DIFF.fix1.split('\n').filter((l) => /^[+-]/.test(l)).map((l) => l[0] + l.slice(2))
  assert.deepEqual(changes(diffLines(before, after)).sort(), written.sort())
})

test('inline changes and pairing', () => {
  assert.deepEqual(inlineChange('done = FALSE;', 'done = FALSE,'), { x: [[12, 13]], y: [[12, 13]] })
  assert.equal(inlineChange('  read:', '  atomicAdd:'), null)
  // A pure insertion still pairs, and only the inserted words are marked.
  const k = inlineChange('      if cand then', '      if cand /\\ ~(Fix = "epoch" /\\ epoch /= sEp) then')!
  assert.deepEqual(k.x, [])
  assert.deepEqual(k.y.map(([p, q]) => '      if cand /\\ ~(Fix = "epoch" /\\ epoch /= sEp) then'.slice(p, q)), ['/\\ ~(Fix = "epoch" /\\ epoch /= sEp)'])
  // Two separate insertions in one line are two marks, not one span over the middle.
  const w = inlineChange('{[id |-> 0, d |-> TRUE], [id |-> 1, d |-> FALSE]}', '{[id |-> 0, d |-> TRUE, gen |-> 0], [id |-> 1, d |-> FALSE, gen |-> 0]}')!
  assert.deepEqual(w.x, [])
  assert.equal(w.y.length, 2)
  assert.deepEqual(
    w.y.map(([p, q]) => '{[id |-> 0, d |-> TRUE, gen |-> 0], [id |-> 1, d |-> FALSE, gen |-> 0]}'.slice(p, q)),
    [', gen |-> 0', ', gen |-> 0'],
  )
  const ops = diffLines(COUNTER, COUNTER_FIXED)
  const pairs = pairEdits(ops)
  const add = ops.findIndex((o) => o.text === '    temp[self] := counter + 1;')
  assert.equal(ops[pairs.get(add)!].text, '    temp[self] := counter;')
})

test('long unchanged runs fold, with context around each change', () => {
  const nums = Array.from({ length: 12 }, (_, i) => String(i + 1))
  const ops = diffLines(nums.join('\n'), nums.map((x) => (x === '6' ? 'X' : x)).join('\n'))
  const rows = foldRows(ops, 2)
  assert.deepEqual(rows[0], { kind: 'fold', from: 0, to: 3 })
  const shown = rows.filter((r) => r.kind === 'op').map((r) => (r.kind === 'op' ? ops[r.index].text : ''))
  assert.deepEqual(shown, ['4', '5', '6', 'X', '7', '8'])
  assert.deepEqual(rows.at(-1), { kind: 'fold', from: 9, to: 13 })
  // Too short to fold: shown whole.
  assert.ok(foldRows(diffLines('a\nb\nc', 'a\nB\nc')).every((r) => r.kind === 'op'))
})

test('the CDC rule sets: every line that does not depend on Fix is verbatim from the spec', async () => {
  const { cdcRules } = await import('./cdc-cache-rules.ts')
  const { CDC_ALGORITHM } = await import('./cdc-cache-sources.ts')
  const { FIXES } = await import('./cdc-cache.ts')
  const file = CDC_ALGORITHM.split('\n').map((l) => l.trim())
  for (const fix of FIXES) {
    for (const line of cdcRules(fix).split('\n')) {
      const t = line.trim()
      if (!t || /^(OnPush|InstallRT|Stale|Push\d)/.test(t)) continue
      assert.ok(file.includes(t), `${fix}: not in CdcCache.tla: ${t}`)
    }
  }
  // The Fix-dependent lines, as each rule set reads them.
  const diff = (f: (typeof FIXES)[number]) => changes(diffLines(cdcRules('naive'), cdcRules(f)))
  assert.deepEqual(diff('monotone'), ['-  OnPush(v) == v', '-  Stale == cache /= tbl', '+  OnPush(v) == IF cache >= v THEN cache ELSE v', '+  Stale == cache < tbl'])
  assert.deepEqual(diff('wait').filter((l) => l.includes('Push')), [
    '-  Push1: await 1 <= Len(binlog);',
    '+  Push1: await 1 <= Len(binlog) /\\ 1 <= tbl;',
    '-  Push2: await 2 <= Len(binlog);',
    '+  Push2: await 2 <= Len(binlog) /\\ 2 <= tbl;',
  ])
  assert.ok(diff('readcas').includes('+  InstallRT(v) == IF v <= cache THEN cache ELSE v'))
  // The naive rules: the spec's IF expressions with Fix = "naive".
  assert.ok(CDC_ALGORITHM.includes('Stale == IF Fix = "naive" THEN cache /= tbl ELSE cache < tbl'))
  assert.ok(CDC_ALGORITHM.includes('OnPush(v) == IF Monotone /\\ cache >= v THEN cache ELSE v'))
})
