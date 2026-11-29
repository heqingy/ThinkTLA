import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { addPreviewHost, markedRange, OPEN_EVENT, openFile, PREVIEW_EVENT, previewFile } from './file-events.ts'
import {
  actionRange,
  ANIMATION_PROMPTS,
  CODE_PATHS,
  FINDINGS,
  fixtureLayer,
  isV2,
  txCalls,
  type Vectors,
  REVIEW_FINDING,
  reviewSection,
  TOOLS_FINDING,
  fromFiles,
  runtimeOf,
  toyModel,
  traceCheck,
  UNIT_TESTS,
  VARIANTS,
} from './agentic.ts'

// The chapter's widgets read examples/agentic-transfer. These tests read the same
// folder from disk and check that every line the page points at is there, and
// that the browser's replay of the trace and runtime checks agrees with what
// check.py and TLC recorded.

const root = fileURLToPath(new URL('../examples/agentic-transfer/', import.meta.url))

function readAll(dir: string, out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    if (statSync(abs).isDirectory()) {
      if (['target', 'bin', '__pycache__', '.venv', 'build'].includes(name)) continue
      readAll(abs, out)
    } else if (/\.(md|json|tla|cfg|py|go|rs|proto|toml|txt)$/.test(name)) out[relative(root, abs)] = readFileSync(abs, 'utf8')
  }
  return out
}

const data = fromFiles(readAll(root))

test('every build has its mapping and its evidence', () => {
  for (const v of VARIANTS) {
    assert.ok(data.mappings[v.id], `${v.id}: mapping.json`)
    const r = data.reports[v.id]
    assert.ok(r, `${v.id}: report.json`)
    assert.equal(r.verdict.fixed_passed, true, `${v.id}: the fixed build passes`)
    assert.equal(!!r.modes.fixture, !!v.fixture, `${v.id}: a fixture run exactly when the build has a fixture`)
    if (v.fixture) assert.equal(r.verdict.fixture_caught, true, `${v.id}: the fixture is caught`)
    assert.equal(r.model.distinct, 61)
    assert.equal(r.model.edges, 96)
  }
})

test('the fixtures are caught the way the page says', () => {
  for (const v of VARIANTS.filter((x) => x.fixture)) {
    const fx = data.reports[v.id]!.modes.fixture!
    // The Challenge: the one-step tests still pass on the fixture; the overlap's three checks don't.
    assert.equal(fx.conformance.edges_passed, fx.conformance.edges_total, `${v.id}: one-step tests pass on the fixture`)
    for (const c of ['outcome', 'trace', 'runtime']) assert.ok(fx.failed?.includes(`scenario/overlap-overdraft/${c}`), `${v.id}: ${c}`)
  }
  assert.ok(data.reports['go-ledger-json']!.modes.fixture!.failed?.includes('probe/stale-epoch'))
  for (const v of VARIANTS) {
    const probes = data.reports[v.id]!.modes.fixed.probes ?? []
    assert.equal(probes.length, 5, `${v.id}: five probes`)
    assert.ok(probes.every((p) => p.passed), `${v.id}: every probe passes on the fixed build`)
  }
})

test('both rounds of build prompts are saved', () => {
  for (const v of VARIANTS) {
    assert.ok(data.files[`prompts/as-sent/${v.id}.md`], `${v.id}: first build`)
    assert.ok(data.files[`prompts/as-sent/${v.id}-fix.md`], `${v.id}: after review`)
  }
})

test('the stage-by-stage diagram links only to files in the folder, at the right lines', () => {
  const actions = ['Start', 'CheckAndWithdraw', 'Deposit'] as const
  for (const v of VARIANTS) {
    let edges = 0
    let refusals = 0
    for (const action of actions) {
      const m = toyModel(data, v.id, action)
      assert.ok(m, `${v.id}/${action}: a model`)
      assert.equal(m.cards.length, 7, 'seven stages')
      assert.deepEqual(
        m.cards.map((c) => c.n),
        [1, 2, 3, 4, 5, 6, 7],
      )
      for (const f of m.files) {
        const text = data.files[f.path]
        assert.ok(text !== undefined, `${v.id}/${action}: ${f.path} is in the folder`)
        if (f.line) assert.ok(f.line <= text.split('\n').length, `${f.path}:${f.line} is past the end`)
      }
      // The traced action: its PlusCal label in the spec, and its core function in mapping.json.
      const spec = data.files['spec/WireTransferFixed.tla']!.split('\n')
      assert.match(spec[m.trace.specLine - 1], new RegExp(`^\\s+${action}:`), `${action}: line ${m.trace.specLine}`)
      const core = data.files[`variants/${v.id}/${m.trace.core.file}`]!.split('\n')
      assert.ok(core[m.trace.core.line - 1].includes(m.trace.core.function), `${v.id}/${action}: ${m.trace.core.function} at its line`)
      assert.equal(m.trace.unit.path, `variants/${v.id}/${UNIT_TESTS[v.id]}`)
      assert.ok(m.trace.edges > 0 && m.trace.refusals > 0, `${action}: steps and refusals`)
      edges += m.trace.edges
      refusals += m.trace.refusals
    }
    // The three actions are all of the spec's steps and refusals.
    assert.equal(edges, 96, `${v.id}: edges`)
    assert.equal(refusals, 284, `${v.id}: refusals`)
  }
})

test('the stage-by-stage diagram states only what the folder records', () => {
  const vec = JSON.parse(data.files['spec/vectors.json']!) as { counts: { states: number }; init: { balance: { alice: number; bob: number }; amount: number[] } }
  for (const v of VARIANTS) {
    const m = toyModel(data, v.id, 'CheckAndWithdraw')!
    const facts = m.cards.flatMap((c) => c.rows.flatMap((r) => (r.fact ? [r.fact] : [])))
    // Context: the example's starting state.
    assert.ok(facts.includes(`Alice ${vec.init.balance.alice}, Bob ${vec.init.balance.bob}, ${vec.init.amount.length} transfers`))
    // Contract: the states TLC found, the same number every report recorded.
    assert.ok(facts.includes(`${vec.counts.states} states, no overdraft`))
    assert.equal(data.reports[v.id]!.model.distinct, vec.counts.states)
    // Evidence: the verdict, from report.json.
    const r = data.reports[v.id]!
    assert.equal(m.verdict, v.fixture ? 'fixed PASS · bug CAUGHT' : 'fixed PASS · no bug planted')
    assert.equal(r.verdict.fixed_passed, true)
  }
  // Review: every review ended "converged".
  const reviews = Object.keys(data.files).filter((f) => /^reviews\/(?!README)[^/]+\.md$/.test(f))
  assert.equal(reviews.length, 5)
  for (const f of reviews) assert.match(data.files[f]!.trimEnd(), /converged$/, `${f} ends converged`)
})

test('each mapping.json is version 2, and names a function at the file and line it gives', () => {
  for (const v of VARIANTS) {
    const m = data.mappings[v.id]!
    assert.ok(isV2(m), `${v.id}: version 2`)
    const places = [
      ...Object.entries(m.core),
      ...Object.entries(m.interfaces),
      ...m.adapters.stores.map((s) => [`store ${s.store}`, s] as const),
      ['transport', m.adapters.transport] as const,
      ['service', m.adapters.service] as const,
      ['test_hooks', m.adapters.test_hooks] as const,
      ...Object.entries(m.adapters.gates),
    ]
    for (const [name, p] of places) {
      const text = data.files[`variants/${v.id}/${p.file}`]
      assert.ok(text, `${v.id} ${name}: ${p.file}`)
      const line = text.split('\n')[p.line - 1] ?? ''
      assert.ok(line.includes(p.function), `${v.id} ${name}: line ${p.line} of ${p.file} is "${line.trim()}"`)
    }
    // One core file for the three actions.
    assert.equal(new Set(['Start', 'CheckAndWithdraw', 'Deposit'].map((a) => m.core[a as 'Start'].file)).size, 1, `${v.id}: one core file`)
  }
})

test('the core diagram reads each action’s Tx calls from the code, through the core’s helpers', () => {
  for (const v of VARIANTS) {
    const m = data.mappings[v.id]!
    const text = data.files[`variants/${v.id}/${m.core.CheckAndWithdraw.file}`]
    const cw = txCalls(text, m.core.CheckAndWithdraw.line)
    for (const c of ['epoch', 'transfer', 'balance', 'set_balance', 'put_transfer', 'append_event']) assert.ok(cw.includes(c), `${v.id} CheckAndWithdraw calls tx.${c}`)
    const st = txCalls(text, m.core.Start.line)
    assert.ok(!st.includes('set_balance'), `${v.id}: Start doesn't touch a balance`)
    assert.ok(st.includes('put_transfer') && st.includes('append_event'), `${v.id}: Start writes the transfer and its event`)
  }
})

test('the fixtures live where the chapter says: Python in its core, Go in its storage adapter', () => {
  assert.equal(fixtureLayer(data.mappings['python-sqlite-json']!)?.layer, 'core')
  const go = fixtureLayer(data.mappings['go-ledger-json']!)
  assert.equal(go?.layer, 'store')
  assert.equal(go?.store, 'ledger')
  assert.equal(fixtureLayer(data.mappings['rust-sqlite-protobuf']!), null)
})

test('the numbers in "How the code follows the spec" are the vectors’ and the evidence’s', () => {
  const vec = JSON.parse(data.files['spec/vectors.json']) as Vectors
  assert.deepEqual(vec.counts, { states: 61, edges: 96, refusals: 284, failure_paths: 3 })
  const od = vec.failure_paths.find((p) => p.name === 'overdraft')!
  assert.equal(od.split.steps.length, 6, 'the overdraft has six steps')
  assert.equal(od.split.violates?.NoOverdrafts, 6, 'NoOverdrafts breaks at step 6')
  assert.equal(od.split.after[5].balance.alice, -1, 'Alice is at -1 after step 6')
  for (const v of VARIANTS) {
    const u = data.reports[v.id]!.unit!
    assert.equal(u.passed, true, `${v.id}: unit tests pass`)
    assert.equal(Object.keys(u.stores).length, 2, `${v.id}: memory and the real store`)
    for (const [store, c] of Object.entries(u.stores)) {
      assert.deepEqual([c.edges, c.refusals, c.failure_paths], [[96, 96], [284, 284], [3, 3]], `${v.id} ${store}`)
      if (v.id === 'python-sqlite-json') assert.deepEqual(c.split_paths, [3, 3], `${store}: the overdraft replayed through the split core`)
    }
  }
  assert.match(data.files['reviews/core-refactor.md'], /Five \*\*should fix\*\* findings, all in the Go storage adapters/)
  assert.match(data.files['reviews/core-refactor.md'].trim(), /converged$/, 'the refactor review converged')
  assert.ok(data.files['prompts/as-sent/go-ledger-json-core-fix2.md'], 'the second fix of the core review')
})

const code = (line: string) =>
  line
    .replace(/\s+#\s.*$/, '')
    .replace(/\s+\/\/\s.*$/, '')
    .trim()

test('every line of the two code paths is a line of the build’s source', () => {
  for (const p of CODE_PATHS) {
    const source = new Set(data.files[p.file].split('\n').map(code))
    for (const side of [p.fixture, p.fixed])
      for (const line of side.split('\n').map(code).filter(Boolean)) assert.ok(source.has(line), `${p.id}: "${line}" is not in ${p.file}`)
  }
})

test('the browser’s trace check agrees with TLC’s, scenario by scenario', () => {
  let runs = 0
  for (const v of VARIANTS) {
    const r = data.reports[v.id]!
    for (const mode of [r.modes.fixed, r.modes.fixture]) {
      if (!mode) continue
      for (const s of mode.scenarios) {
        const mine = traceCheck(s.recorded.initial, s.recorded.events)
        assert.equal(mine.firstUnmatched === null, s.trace.accepted, `${v.id} ${s.name}`)
        if (!s.trace.accepted) assert.equal(mine.firstUnmatched, s.trace.unmatched_event, `${v.id} ${s.name}: first unmatched event`)
        runs++
      }
    }
  }
  assert.equal(runs, 15)
})

test('the browser’s runtime checks flag the same events check.py did', () => {
  for (const v of VARIANTS) {
    const r = data.reports[v.id]!
    for (const mode of [r.modes.fixed, r.modes.fixture]) {
      if (!mode) continue
      for (const s of mode.scenarios) {
        const mine = s.recorded.events.filter((e) => {
          const rt = runtimeOf(e.state)
          return !rt.noOverdrafts || !rt.conserved
        })
        const theirs = (s.runtime.event_state_violations ?? []).map((t) => Number(/^event (\d+)/.exec(t)?.[1]))
        // check.py names an event by its seq (the commit order in storage).
        assert.deepEqual(
          mine.map((e) => e.seq),
          theirs,
          `${v.id} ${s.name}`,
        )
      }
    }
  }
})

test('money is in flight in the fixed overlap, and that is not a violation', () => {
  const s = data.reports['python-sqlite-json']!.modes.fixed.scenarios.find((x) => x.name === 'overlap-overdraft')!
  const flying = s.recorded.events.filter((e) => runtimeOf(e.state).inFlight > 0)
  assert.ok(flying.length > 0)
  for (const e of flying) assert.ok(runtimeOf(e.state).conserved && runtimeOf(e.state).noOverdrafts)
})

test('findings point at files and lines that exist', () => {
  for (const f of FINDINGS) {
    const text = data.files[f.where.file]
    assert.ok(text, f.where.file)
    if (f.where.find) assert.ok(text.includes(f.where.find), `${f.where.file}: "${f.where.find}"`)
  }
})

test('the review findings the page quotes are in the review files', () => {
  for (const r of [REVIEW_FINDING, TOOLS_FINDING]) {
    const sec = reviewSection(data.files[r.file], r.marker)
    assert.ok(sec, `${r.file}: ${r.marker}`)
    assert.ok(sec.title.length > 10, sec.title)
  }
  const g2 = reviewSection(data.files[REVIEW_FINDING.file], REVIEW_FINDING.marker)!
  assert.ok(g2.action, 'G2 names its spec action')
  assert.ok(g2.locations, 'G2 names its code locations')
  assert.ok(g2.commands.length >= 1, 'G2 has a reproducer')
})

test('the animation prompts are saved verbatim, in the plan and in the shipped folder', () => {
  const shipped = data.files['prompts/as-sent/animation-revisions.md']
  assert.ok(shipped, 'prompts/as-sent/animation-revisions.md')
  for (const p of ANIMATION_PROMPTS) assert.ok(shipped.includes(p), p)
  const plan = new URL('../.plans/animation-prompts.md', import.meta.url)
  if (!existsSync(plan)) return
  const text = readFileSync(plan, 'utf8')
  for (const p of ANIMATION_PROMPTS) assert.ok(text.includes(p), p)
})

test('every review converged, and G2 is marked resolved in a later round', () => {
  for (const f of ['reviews/go-ledger-json.md', 'reviews/python-sqlite-json.md', 'reviews/rust-sqlite-protobuf.md', 'reviews/tools.md'])
    assert.match(data.files[f].trim(), /converged$/, f)
  assert.ok(reviewSection(data.files[REVIEW_FINDING.file], REVIEW_FINDING.marker)!.resolved, 'G2 resolved')
  assert.ok(data.files['prompts/as-sent/python-sqlite-json-fix2.md'], 'the third-round Python prompt')
})

test('a file preview marks the line, the range, or the function a reference names', () => {
  const core = data.files['variants/python-sqlite-json/core.py']!
  const place = data.mappings['python-sqlite-json']!.core.CheckAndWithdraw
  // A core function: its body, from its definition to its last line, without trailing blanks.
  const [a, b] = markedRange(core, { line: place.line, block: true })!
  assert.equal(a, place.line)
  const lines = core.split('\n')
  assert.match(lines[a - 1], /^def check_and_withdraw\(/)
  assert.match(lines[b - 1], /return done\(tx, "CheckAndWithdraw", self\)/)
  assert.ok(lines[b].trim() === '' && !/^def /.test(lines[b - 1]))
  // A line, a range, and nonsense.
  assert.deepEqual(markedRange(core, { line: 3 }), [3, 3])
  assert.deepEqual(markedRange(core, { line: 3, end: 5 }), [3, 5])
  assert.equal(markedRange(core, {}), null)
  assert.equal(markedRange(core, { line: 100000 }), null)
  // A spec action: the label through its last statement.
  const spec = data.files['spec/WireTransferFixed.tla']!
  const steps = { Start: [26, 29], CheckAndWithdraw: [30, 34], Deposit: [35, 38] } as const
  for (const [action, range] of Object.entries(steps)) {
    assert.deepEqual(actionRange(spec, action), range, action)
    assert.match(spec.split('\n')[range[0] - 1], new RegExp(`^\\s+${action}:`))
  }
  for (const v of VARIANTS) {
    const m = toyModel(data, v.id, 'Deposit')!
    assert.equal(m.trace.specEnd, 38)
  }
})

test('a preview falls back to the folder viewer on a page without a dialog', () => {
  const bus = new EventTarget()
  const seen: string[] = []
  for (const type of [OPEN_EVENT, PREVIEW_EVENT]) bus.addEventListener(type, (e) => seen.push(`${type} ${(e as CustomEvent).detail.file}`))
  const ref = { set: 'agentic-transfer', file: 'context.md' }
  // No host: the old event, so the folder viewer (or the CDC page's) still opens the file.
  previewFile(ref, bus)
  // With a host mounted: the preview event, and only that.
  const off = addPreviewHost()
  previewFile(ref, bus)
  off()
  previewFile(ref, bus)
  // A plain open is always an open.
  openFile({ set: 'cdc', file: 'CdcCache.tla' }, bus)
  assert.deepEqual(seen, [
    'spec-files:open context.md',
    'spec-files:preview context.md',
    'spec-files:open context.md',
    'spec-files:open CdcCache.tla',
  ])
})
