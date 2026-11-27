import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { explore, type Exploration } from './checker.ts'
import { invariantRun } from './wire-transfer.ts'
import {
  appliedAtMostOnce,
  bound,
  checkEveryClientGetsAReply,
  FAIRNESS,
  netSpec,
  noExtraIncrements,
  replay,
  req,
  reply,
  stateKey,
  type Design,
  type FairnessId,
  type NetState,
} from './lossy-network.ts'
import {
  NET_ALGORITHM,
  NET_ALGORITHM_KEY_WEAK,
  NET_BOUND_CFG,
  NET_CLIENT,
  NET_DEFINE,
  NET_FAIRNESS_EDITS,
  NET_NETWORK,
  NET_SERVER_NAIVE,
  NET_TLC,
  type RunId,
} from './lossy-network-sources.ts'
import { parseNetRun, procOf } from './lossy-network-tlc.ts'

// Every number below is from TLC (tla2tools.jar build 2026.11.19.180144) on
// public/specs/LossyNetwork*.tla with LossyNetworkOnce.cfg (AppliedAtMostOnce),
// LossyNetwork.cfg (NoExtraIncrements), LossyNetworkLive.cfg (the liveness
// property), and LossyNetworkBound.cfg (a bounded exploration), N = 2. The pinned outputs are in
// lossy-network-sources.ts; these tests parse them and check the browser model
// gets the same counts, the same invariant traces, and the same liveness verdicts,
// and that each liveness counterexample TLC printed is a fair behavior of the model.

const FILE: Record<Design, string> = {
  naive: 'LossyNetwork.tla',
  key: 'LossyNetworkKey.tla',
  expiry: 'LossyNetworkExpiry.tla',
  safe: 'LossyNetworkSafeExpiry.tla',
}
const spec = (d: Design) => readFileSync(new URL(`../public/specs/${FILE[d]}`, import.meta.url), 'utf8')

test('the excerpts on the page are verbatim from the spec files', () => {
  for (const d of Object.keys(FILE) as Design[]) assert.ok(spec(d).includes(NET_ALGORITHM[d]), d)
  for (const part of [NET_DEFINE, NET_CLIENT, NET_SERVER_NAIVE, NET_NETWORK]) assert.ok(spec('naive').includes(part))
  // The client, timer, and network are the same in every design.
  for (const d of ['key', 'expiry', 'safe'] as Design[]) {
    assert.ok(spec(d).includes(NET_CLIENT), d)
    assert.ok(spec(d).includes(NET_NETWORK), d)
  }
  // The weak-fairness version differs from the key spec only in its fairness keywords.
  assert.equal(NET_ALGORITHM_KEY_WEAK.replaceAll('fair process client', 'fair+ process client').replaceAll('fair process server', 'fair+ process server'), NET_ALGORITHM.key)
  // The bound config on the page is the file.
  const cfg = readFileSync(new URL('../public/specs/LossyNetworkBound.cfg', import.meta.url), 'utf8')
  assert.equal(cfg.trimEnd(), NET_BOUND_CFG)
  assert.ok(!/INVARIANT|PROPERTY/.test(NET_BOUND_CFG.replace(/\\\*.*$/gm, '')))
})

test('each fairness edit the lab shows names lines that are in the key and safe specs, once each', () => {
  for (const d of ['key', 'safe'] as Design[]) {
    for (const [f, edits] of Object.entries(NET_FAIRNESS_EDITS)) {
      let text = spec(d)
      for (const e of edits) {
        assert.equal(text.split(e.from).length - 1, 1, `${d} ${f}: ${e.from}`)
        text = text.replace(e.from, e.to)
      }
      if (f !== 'spec') assert.notEqual(text, spec(d))
    }
  }
})

const sameStates = (a: NetState[], b: NetState[]) =>
  assert.deepEqual(
    a.map((s) => stateKey(s)),
    b.map((s) => stateKey(s)),
  )

test('naive design: both invariants fail after 4 steps: 40 generated, 26 distinct, 13 left; the trace is TLC’s', () => {
  for (const [id, name, inv] of [
    ['naive-once', 'AppliedAtMostOnce', appliedAtMostOnce],
    ['naive-inv', 'NoExtraIncrements', noExtraIncrements],
  ] as const) {
    const t = parseNetRun(NET_TLC[id])
    assert.deepEqual(t.error, { kind: 'Invariant', name })
    assert.deepEqual([t.generated, t.distinct, t.left, t.depth], [40, 26, 13, 5])
    const r = invariantRun(netSpec('naive'), inv)
    assert.equal(r.violated, true)
    assert.deepEqual([r.generated, r.distinct, r.left], [40, 26, 13])
    sameStates(
      r.trace.map((i) => r.states[i]),
      t.steps.map((s) => s.state),
    )
  }
  const tlc = parseNetRun(NET_TLC['naive-once'])
  assert.deepEqual(tlc.steps.at(-1)!.state.applied, [2, 0])
  assert.deepEqual(
    tlc.steps.map((s) => s.action),
    ['Initial predicate', 'Send(1)', 'Serve', 'Tick(11)', 'Serve'],
  )
  // Nothing is lost: the timer fires while the reply is still in flight.
  const s3 = tlc.steps[3].state
  assert.deepEqual(s3.msgs, [req(1), reply(1)])
  assert.equal(tlc.steps.at(-1)!.state.counter, 2)
  assert.ok(!tlc.steps.some((s) => s.action === 'Lose'))
})

test('expiry design: both invariants fail after 5 steps: 98 generated, 52 distinct, 27 left; the trace is TLC’s', () => {
  for (const [id, name, inv] of [
    ['expiry-once', 'AppliedAtMostOnce', appliedAtMostOnce],
    ['expiry-inv', 'NoExtraIncrements', noExtraIncrements],
  ] as const) {
    const t = parseNetRun(NET_TLC[id])
    assert.deepEqual(t.error, { kind: 'Invariant', name })
    assert.deepEqual([t.generated, t.distinct, t.left, t.depth], [98, 52, 27, 6])
    const r = invariantRun(netSpec('expiry'), inv)
    assert.deepEqual([r.violated, r.generated, r.distinct, r.left], [true, 98, 52, 27])
    sameStates(
      r.trace.map((i) => r.states[i]),
      t.steps.map((s) => s.state),
    )
  }
  const tlc = parseNetRun(NET_TLC['expiry-once'])
  // Apply, expire (a Serve step that empties seen), resend, apply again.
  const seen = tlc.steps.map((s) => s.state.seen.join(','))
  assert.deepEqual(seen, ['', '', '1', '', '', '1'])
  assert.deepEqual(
    tlc.steps.map((s) => s.state.counter),
    [0, 0, 1, 1, 1, 2],
  )
})

test('key and safe designs: both invariants hold on the full graph (677/169, depth 13; 1157/289, depth 15)', () => {
  const want: Record<'key' | 'safe', number[]> = { key: [677, 169, 0, 13], safe: [1157, 289, 0, 15] }
  for (const d of ['key', 'safe'] as const) {
    for (const id of [`${d}-inv`, `${d}-once`] as const) {
      const tlc = parseNetRun(NET_TLC[id])
      assert.equal(tlc.error, null, id)
      assert.deepEqual([tlc.generated, tlc.distinct, tlc.left, tlc.depth], want[d], id)
    }
    const ex = explore(netSpec(d))
    assert.deepEqual([ex.generated, ex.nodes.length, Math.max(...ex.nodes.map((n) => n.depth)) + 1], [want[d][0], want[d][1], want[d][3]])
    assert.ok(ex.nodes.every((n) => noExtraIncrements(n.state) && appliedAtMostOnce(n.state)))
    for (const inv of [noExtraIncrements, appliedAtMostOnce]) {
      const r = invariantRun(netSpec(d), inv)
      assert.deepEqual([r.violated, r.generated, r.distinct, r.left], [false, want[d][0], want[d][1], 0])
    }
    // Exactly once: whenever both clients have their reply, the counter is exactly 2.
    const done = ex.nodes.filter((n) => n.state.client.every((p) => p === 'Done'))
    assert.ok(done.length > 0)
    assert.ok(done.every((n) => n.state.counter === 2))
  }
})

test('the total bound misses a double application that the per-request invariant catches (TLC’s 5-step trace)', () => {
  // send 1, serve 1, send 2, retry 1, serve 1 again: counter 2, both clients asked, applied <<2, 0>>.
  const states = replay('naive', [
    { proc: 1, label: 'Send' },
    { proc: 0, label: 'Serve', msg: req(1) },
    { proc: 2, label: 'Send' },
    { proc: 11, label: 'Tick' },
    { proc: 0, label: 'Serve', msg: req(1) },
  ])
  const last = states.at(-1)!
  assert.equal(last.counter, 2)
  assert.deepEqual(last.applied, [2, 0])
  assert.equal(noExtraIncrements(last), true)
  assert.equal(appliedAtMostOnce(last), false)
})

test('LossyNetworkBound.cfg: the naive spec up to counter = 3 has 1655 generated, 401 distinct, depth 13', () => {
  const tlc = parseNetRun(NET_TLC['naive-bound'])
  assert.equal(tlc.error, null)
  assert.deepEqual([tlc.generated, tlc.distinct, tlc.left, tlc.depth], [1655, 401, 0, 13])
  // TLC's CONSTRAINT: a successor that breaks it is generated but not kept or explored.
  const sp = netSpec('naive')
  const seen = new Map<string, number>()
  const queue: { s: NetState; d: number }[] = []
  let generated = 0
  let depth = 0
  for (const s of sp.init) {
    generated++
    seen.set(stateKey(s), 1)
    queue.push({ s, d: 1 })
  }
  for (let h = 0; h < queue.length; h++) {
    const { s, d } = queue[h]
    depth = Math.max(depth, d)
    for (const a of sp.next(s)) {
      generated++
      if (!bound(a.next)) continue
      const k = stateKey(a.next)
      if (seen.has(k)) continue
      seen.set(k, 1)
      queue.push({ s: a.next, d: d + 1 })
    }
  }
  assert.deepEqual([generated, seen.size, depth], [1655, 401, 13])
})

test('naive and expiry designs have no end: the counter keeps growing, so only the invariant check finishes', () => {
  for (const d of ['naive', 'expiry'] as const) {
    const ex = explore(netSpec(d), 4000)
    assert.ok(Math.max(...ex.nodes.map((n) => n.state.counter)) >= 6, d)
  }
})

/** Check that TLC's liveness counterexample is a behavior of the browser model and is fair. */
function checkLasso(ex: Exploration<NetState>, id: RunId, fairness: FairnessId) {
  const tlc = parseNetRun(NET_TLC[id])
  const ids = new Map(ex.nodes.map((n) => [n.key, n.id]))
  const node = (s: NetState) => {
    const v = ids.get(stateKey(s))
    assert.ok(v !== undefined, `state ${stateKey(s)} is reachable`)
    return v!
  }
  const path = tlc.steps.map((s) => node(s.state))
  const edge = (from: number, to: number, proc: number) =>
    ex.edges.some((e) => e.from === from && e.to === to && e.proc === proc)
  assert.equal(path[0], 0)
  for (let i = 1; i < path.length; i++) assert.ok(edge(path[i - 1], path[i], procOf(tlc.steps[i].action)!), `${id} step ${i + 1}`)
  assert.ok(tlc.loop)
  // The loop: TLC's state numbers count from 1.
  const loopStart = 'back' in tlc.loop! ? tlc.loop.back - 1 : path.length - 1
  const loop = path.slice(loopStart)
  const changing = ex.edges.filter((e) => e.from !== e.to)
  const enabled = (v: number, p: number) => changing.some((e) => e.from === v && e.proc === p)
  const taken = new Set<number>()
  if ('back' in tlc.loop!) {
    assert.ok(edge(path.at(-1)!, path[loopStart], procOf(tlc.loop.backAction)!), `${id} back edge`)
    for (let i = loopStart + 1; i < path.length; i++) taken.add(procOf(tlc.steps[i].action)!)
    taken.add(procOf(tlc.loop.backAction)!)
  }
  const f = FAIRNESS[fairness]
  const procs = [
    { p: 1, k: f.client },
    { p: 2, k: f.client },
    { p: 11, k: f.timer },
    { p: 12, k: f.timer },
    { p: 0, k: f.server },
  ]
  for (const { p, k } of procs) {
    if (k === 'none' || taken.has(p)) continue
    const en = loop.filter((v) => enabled(v, p))
    if (k === 'weak') assert.ok(en.length < loop.length, `${id}: WF for ${p} holds on the loop`)
    else assert.equal(en.length, 0, `${id}: SF for ${p} holds on the loop`)
  }
  // Some client never gets its reply on the loop.
  assert.ok([0, 1].some((c) => loop.every((v) => ex.nodes[v].state.client[c] !== 'Done')))
}

test('EveryClientGetsAReply: holds with fair+ on the client and the server, fails with any of them weakened (as TLC reports)', () => {
  for (const d of ['key', 'safe'] as const) {
    const ex = explore(netSpec(d))
    for (const f of Object.keys(FAIRNESS) as FairnessId[]) {
      const id = `${d}-live-${f}` as RunId
      const tlc = parseNetRun(NET_TLC[id])
      assert.equal(tlc.generated, ex.generated, id)
      assert.equal(tlc.distinct, ex.nodes.length, id)
      const mine = checkEveryClientGetsAReply(ex, f)
      if (f === 'spec') {
        assert.equal(tlc.error, null, id)
        assert.equal(mine.ok, true, id)
      } else {
        assert.deepEqual(tlc.error, { kind: 'Temporal property', name: 'EveryClientGetsAReply' }, id)
        assert.equal(mine.ok, false, id)
        checkLasso(ex, id, f)
      }
    }
  }
})

test('what each weakened fairness lets the network do (TLC’s loops)', () => {
  // fair+ on the clients only: the server's step is only weakly fair, and the loop loses only requests.
  // No fairness on the timer: the request is lost and nobody resends it (stuttering).
  const stutter = parseNetRun(NET_TLC['key-live-notimer'])
  assert.deepEqual(stutter.loop, { stutter: true })
  assert.ok(stutter.steps.at(-1)!.state.msgs.length === 0)
  /** The kinds of message the network loses on a run's loop, including the step back. */
  const lostOnLoop = (id: RunId) => {
    const run = parseNetRun(NET_TLC[id])
    const loop = run.loop as { back: number; backAction: string }
    const seq = [...run.steps.slice(loop.back - 1), run.steps[loop.back - 1]]
    const kinds = new Set<string>()
    for (let i = 1; i < seq.length; i++) {
      const action = i === seq.length - 1 ? loop.backAction : seq[i].action
      if (action !== 'Lose') continue
      for (const m of seq[i - 1].state.msgs) if (!seq[i].state.msgs.some((x) => x.type === m.type && x.id === m.id)) kinds.add(m.type)
    }
    return [...kinds]
  }
  // fair+ on the server only: the client's receive step is only weakly fair, and the loop loses
  // the reply (TLC's seed decides whether it also loses a request).
  for (const id of ['key-live-server', 'safe-live-server'] as RunId[]) assert.ok(lostOnLoop(id).includes('reply'), id)
  for (const id of ['key-live-client', 'safe-live-client'] as RunId[]) assert.deepEqual(lostOnLoop(id), ['req'], id)
  for (const id of ['key-live-weak', 'safe-live-weak'] as RunId[]) assert.equal(lostOnLoop(id).length, 1, id)
})

test('the lost-reply story the lanes widget plays is a behavior of the spec', () => {
  const story = (d: Design) =>
    replay(d, [
      { proc: 1, label: 'Send' },
      { proc: 0, label: 'Serve', msg: req(1) },
      { proc: 99, label: 'Lose', msg: reply(1) },
      { proc: 11, label: 'Tick' },
      { proc: 0, label: 'Serve', msg: req(1) },
      { proc: 1, label: 'Wait' },
    ])
  assert.deepEqual(
    story('naive').map((s) => s.counter),
    [0, 0, 1, 1, 1, 2, 2],
  )
  assert.equal(noExtraIncrements(story('naive').at(-1)!), false)
  assert.equal(appliedAtMostOnce(story('naive').at(-1)!), false)
  assert.equal(appliedAtMostOnce(story('key').at(-1)!), true)
  assert.deepEqual(
    story('key').map((s) => s.counter),
    [0, 0, 1, 1, 1, 1, 1],
  )
  assert.equal(story('key').at(-1)!.client[0], 'Done')
  assert.throws(() => replay('naive', [{ proc: 1, label: 'Wait' }]))
})
