'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { explore } from '../lib/checker.ts'
import {
  appliedAtMostOnce,
  checkEveryClientGetsAReply,
  msgText,
  netSpec,
  noExtraIncrements,
  type Design,
  type FairnessId,
  type NetState,
} from '../lib/lossy-network.ts'
import { NET_FAIRNESS_EDITS, NET_TLC, type RunId } from '../lib/lossy-network-sources.ts'
import { parseNetRun, type TlcNetRun, type TlcStep } from '../lib/lossy-network-tlc.ts'
import { invariantRun } from '../lib/wire-transfer.ts'
import { Code } from './Code.tsx'
import { useReducedMotion } from './motion.ts'
import { Button, Lab, Segmented } from './ui.tsx'

// Pick a design, a property, and (for the liveness property) the fairness, and run
// TLC. What plays is TLC's own output for that run (lossy-network-sources.ts), parsed:
// the search level by level, the verdict, the counterexample state by state, and the
// counts. Your browser runs the same check on the browser model at the same time, and
// the widget shows that it gets the same answer. The raw output stays one click away.

type Prop = 'once' | 'inv' | 'live'

const DESIGNS: { value: Design; label: string }[] = [
  { value: 'naive', label: 'Naive' },
  { value: 'key', label: 'Idempotency key' },
  { value: 'expiry', label: 'Key, expiring' },
  { value: 'safe', label: 'Key, safe expiry' },
]

const PROPS: { value: Prop; label: string }[] = [
  { value: 'once', label: 'AppliedAtMostOnce' },
  { value: 'inv', label: 'NoExtraIncrements' },
  { value: 'live', label: 'EveryClientGetsAReply' },
]

const FAIRNESS_OPTIONS: { value: FairnessId; label: string }[] = [
  { value: 'spec', label: 'As in the spec' },
  { value: 'weak', label: 'Plain fair' },
  { value: 'server', label: 'fair+ server only' },
  { value: 'client', label: 'fair+ client only' },
  { value: 'notimer', label: 'Timer not fair' },
]

const FILE: Record<Design, string> = {
  naive: 'LossyNetwork.tla',
  key: 'LossyNetworkKey.tla',
  expiry: 'LossyNetworkExpiry.tla',
  safe: 'LossyNetworkSafeExpiry.tla',
}

const pcWord = (p: string) => (p === 'Send' ? 'not sent' : p === 'Wait' ? 'waiting' : 'done')
/** A client's pc in a few letters, for the trace: not sent yet, waiting, done. */
const pcShort = (p: string) => (p === 'Send' ? '–' : p === 'Wait' ? 'wait' : 'done')
const setText = (xs: number[]) => `{${xs.join(', ')}}`

/** Who took a step, from TLC's action name, in the overview's colors. */
function who(step: TlcStep, prev: TlcStep | null): { name: string; tone: string } {
  const m = step.action.match(/^(Send|Wait|Tick)\((\d+)\)$/)
  if (m) return m[1] === 'Tick' ? { name: `Timer ${Number(m[2]) - 10}`, tone: 't1' } : { name: `Client ${m[2]}`, tone: 't1' }
  if (step.action === 'Lose') return { name: 'Network', tone: 'is-net' }
  if (step.action === 'Serve' && prev && step.state.seen.length < prev.state.seen.length) return { name: 'Server: expire', tone: 't2' }
  return { name: 'Server', tone: 't2' }
}

/** What one step does, in a few words, from the states TLC printed on either side of it. */
function describe(prev: TlcStep | null, cur: TlcStep, design: Design): string {
  if (!prev) return 'Start. Nothing in flight.'
  const a = cur.action
  const p = prev.state
  const s = cur.state
  const m = a.match(/^(Send|Wait|Tick)\((\d+)\)$/)
  if (m && m[1] === 'Send') return `Sends request ${m[2]}.`
  if (m && m[1] === 'Wait') return `Gets reply ${m[2]}. Done.`
  if (m && m[1] === 'Tick') {
    const c = Number(m[2]) - 10
    if (s.timer[c - 1] === 'Done') return `Stops: client ${c} has its reply.`
    return `Resends request ${c}.`
  }
  if (a === 'Lose') {
    const lost = p.msgs.find((x) => !s.msgs.some((y) => y.type === x.type && y.id === x.id))
    return `Loses ${lost ? msgText(lost) : 'a message'}.`
  }
  // Serve: an expiry, or a request delivered.
  if (s.seen.length < p.seen.length) {
    const gone = p.seen.find((x) => !s.seen.includes(x))
    return `Forgets id ${gone}: the entry expires.`
  }
  const got = p.msgs.find((x) => x.type === 'req' && !s.msgs.some((y) => y.type === 'req' && y.id === x.id))
  const id = got?.id
  if (s.counter > p.counter) return design === 'naive' ? `Receives request ${id}, adds 1.` : `Receives request ${id}, adds 1, records id ${id}.`
  return `Request ${id} again: id ${id} is seen, so it only replies.`
}

const short = (x: NetState) => (x.msgs.length ? x.msgs.map((m) => `${m.type} ${m.id}`).join(', ') : 'empty')

/** What a run's counterexample shows, in one or two sentences. */
function explain(run: TlcNetRun, fairness: FairnessId): string | null {
  if (!run.error) return null
  const last = run.steps[run.steps.length - 1]
  if (run.error.kind === 'Invariant') {
    if (run.error.name === 'AppliedAtMostOnce') {
      const c = last.state.applied.findIndex((n) => n > 1) + 1
      const k = last.state.applied[c - 1]
      return `In state ${last.n} the server has applied request ${c} ${k === 2 ? 'twice' : `${k} times`}.`
    }
    const asked = last.state.client.filter((p) => p !== 'Send').length
    return `In state ${last.n} the counter is ${last.state.counter}, but only ${asked} client${asked === 1 ? ' has' : 's have'} asked.`
  }
  if (run.loop && 'stutter' in run.loop) {
    const waiting = [1, 2].filter((c) => last.state.client[c - 1] !== 'Done').map((c) => `client ${c}`)
    const inFlight = last.state.msgs.length ? `${last.state.msgs.map(msgText).join(' and ')} is in flight` : 'nothing is in flight'
    return `From state ${last.n} on, nothing happens: ${inFlight}, and the timers have no fairness, so ${waiting.join(' and ')} ${waiting.length > 1 ? 'wait' : 'waits'} forever.`
  }
  const back = (run.loop as { back: number }).back
  const loop = run.steps.slice(back - 1)
  const stuck = [1, 2].filter((c) => loop.every((s) => s.state.client[c - 1] !== 'Done'))
  const lost = new Set<string>()
  for (let i = back; i < run.steps.length; i++) {
    const s = run.steps[i]
    if (s.action !== 'Lose') continue
    const before = run.steps[i - 1].state.msgs
    for (const m of before) if (!s.state.msgs.some((y) => y.type === m.type && y.id === m.id)) lost.add(msgText(m))
  }
  // The step back into the loop can be a loss too.
  if (run.loop && 'back' in run.loop && run.loop.backAction === 'Lose') {
    const before = last.state.msgs
    const after = run.steps[back - 1].state.msgs
    for (const m of before) if (!after.some((y) => y.type === m.type && y.id === m.id)) lost.add(msgText(m))
  }
  const who = stuck.map((c) => `client ${c}`).join(' and ')
  const what = [...lost].join(' and ')
  return `From state ${back} on, this loops forever${what ? `: the network loses ${what} each time it is sent,` : ','} so ${who} never gets a reply.`
}

type Phase = 'idle' | 'search' | 'trace' | 'done'

function usePlayer(rows: number, levels: number, reduce: boolean, key: string) {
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
  // A new pick resets the run.
  useEffect(() => {
    setPhase('idle')
    setLevel(0)
    setShown(0)
  }, [key])
  useEffect(() => {
    if (phase === 'search') {
      if (level >= levels) {
        const t = setTimeout(() => setPhase(rows ? 'trace' : 'done'), 250)
        return () => clearTimeout(t)
      }
      const t = setTimeout(() => setLevel((l) => l + 1), Math.max(80, 900 / levels))
      return () => clearTimeout(t)
    }
    if (phase === 'trace') {
      if (shown >= rows) {
        setPhase('done')
        return
      }
      const t = setTimeout(() => setShown((s) => s + 1), shown === 0 ? 150 : 420)
      return () => clearTimeout(t)
    }
  }, [phase, level, shown, rows, levels])
  return { phase, level, shown, start, finish }
}

/** The same check, run on the browser model. */
function browserCheck(design: Design, prop: Prop, fairness: FairnessId) {
  if (prop !== 'live') {
    const r = invariantRun(netSpec(design), prop === 'once' ? appliedAtMostOnce : noExtraIncrements)
    return { generated: r.generated, distinct: r.distinct, left: r.left, ok: !r.violated }
  }
  const ex = explore(netSpec(design))
  return { generated: ex.generated, distinct: ex.nodes.length, left: 0, ok: checkEveryClientGetsAReply(ex, fairness).ok }
}

function Vals({ s, prev, design, bad }: { s: NetState; prev: NetState | null; design: Design; bad: Prop | null }) {
  const changed = (a: string, b: string | null) => (b !== null && a !== b ? 'is-changed' : '')
  const clients = (x: NetState) => `${pcShort(x.client[0])} · ${pcShort(x.client[1])}`
  return (
    <span className="cr-vals">
      <span className={`cr-v ln-clients ${changed(clients(s), prev && clients(prev))}`}>
        <span className="cr-k">clients</span>
        <code title={`client 1 ${pcWord(s.client[0])}, client 2 ${pcWord(s.client[1])}`}>{clients(s)}</code>
      </span>
      <span className={`cr-v ${changed(short(s), prev && short(prev))}`}>
        <span className="cr-k">in flight</span>
        <code>{short(s)}</code>
      </span>
      <span className={`cr-v ${changed(String(s.counter), prev && String(prev.counter))} ${bad === 'inv' ? 'is-wrong' : ''}`}>
        <span className="cr-k">counter</span>
        <code>{s.counter}</code>
      </span>
      <span className={`cr-v ${changed(s.applied.join(), prev && prev.applied.join())} ${bad === 'once' ? 'is-wrong' : ''}`}>
        <span className="cr-k">applied</span>
        <code>{s.applied.join(' · ')}</code>
      </span>
      {design !== 'naive' && (
        <span className={`cr-v ${changed(setText(s.seen), prev && setText(prev.seen))}`}>
          <span className="cr-k">seen</span>
          <code>{setText(s.seen)}</code>
        </span>
      )}
    </span>
  )
}

export function NetCheck() {
  const [design, setDesign] = useState<Design>('naive')
  const [prop, setProp] = useState<Prop>('once')
  const [fairness, setFairness] = useState<FairnessId>('spec')
  const infinite = prop === 'live' && (design === 'naive' || design === 'expiry')
  const runId: RunId | null = infinite ? null : prop === 'live' ? (`${design}-live-${fairness}` as RunId) : (`${design}-${prop}` as RunId)
  const raw = runId ? NET_TLC[runId] : ''
  const run = useMemo(() => (runId ? parseNetRun(raw) : null), [runId, raw])
  const reduce = useReducedMotion()
  const p = usePlayer(run?.steps.length ?? 0, run?.depth ?? 0, reduce, runId ?? 'none')
  const mine = useMemo(() => (p.phase === 'done' && runId ? browserCheck(design, prop, fairness) : null), [p.phase, runId, design, prop, fairness])
  const searched = p.phase === 'trace' || p.phase === 'done'
  const cfg = prop === 'once' ? 'LossyNetworkOnce.cfg' : prop === 'inv' ? 'LossyNetwork.cfg' : 'LossyNetworkLive.cfg'
  const cols = design === 'naive' ? 4 : 5
  const edits = prop === 'live' ? NET_FAIRNESS_EDITS[fairness] : []
  const loopFrom = run?.loop && 'back' in run.loop ? run.loop.back : null
  // Keep the newest row in view while the counterexample plays.
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    if (el && (p.phase === 'trace' || p.phase === 'done')) el.scrollTop = el.scrollHeight
  }, [p.shown, p.phase])

  return (
    <Lab className="cr ln-run" title="Run TLC on each design">
      <div className="ln-pickers">
        <Segmented label="Design" value={design} onChange={setDesign} options={DESIGNS} />
        <Segmented label="Property" value={prop} onChange={setProp} options={PROPS} />
        {prop === 'live' && <Segmented label="Fairness" value={fairness} onChange={setFairness} options={FAIRNESS_OPTIONS} />}
      </div>

      {infinite ? (
        <p className="ln-note">
          This design has no finite state space: each resend that reaches the server can add 1 again. TLC can’t verify
          a liveness property on it, because it can’t finish the graph. It can still find a counterexample early: it
          checks liveness on the part it has explored so far, and with plain fair it reports a violation here within
          seconds. The browser checks liveness only on a finished graph, so to keep the run short, the lab doesn’t
          offer this one. Pick an invariant, or a design with a finite graph.
        </p>
      ) : (
        run && (
          <>
            {edits.length > 0 && (
              <p className="ln-edit">
                First edit {FILE[design]}:{' '}
                {edits.every((e) => e.from.startsWith('fair+ ') && e.to === e.from.replace('fair+ ', 'fair ')) ? (
                  <>
                    change <code>fair+</code> to <code>fair</code> on{' '}
                    {edits.map((e, i) => (
                      <span key={e.from}>
                        {i > 0 && ' and '}
                        <code>{e.to.replace('fair ', '')}</code>
                      </span>
                    ))}
                  </>
                ) : (
                  edits.map((e, i) => (
                    <span key={e.from}>
                      {i > 0 && ', '}
                      change <code>{e.from}</code> to <code>{e.to}</code>
                    </span>
                  ))
                )}
                ; then run <code>pcal.trans -nocfg</code> again.
              </p>
            )}
            <code className="cr-cmd ln-cmd">
              java -jar tla2tools.jar -workers 1 -config {cfg} {FILE[design]}
            </code>
            <div className="ln-runbar">
              {p.phase === 'idle' && (
                <Button variant="primary" onClick={p.start}>
                  Run TLC
                </Button>
              )}
              {(p.phase === 'search' || p.phase === 'trace') && <Button onClick={p.finish}>Skip to the end</Button>}
              {p.phase === 'done' && <Button onClick={p.start}>Run again</Button>}
              <div className={`cr-search ${p.phase === 'search' ? 'is-on' : ''} ${searched ? 'is-done' : ''}`} aria-live="polite">
                {p.phase === 'idle' ? (
                  <span>TLC hasn’t run yet.</span>
                ) : (
                  <>
                    <span className="cr-levels" aria-hidden>
                      {Array.from({ length: run.depth }, (_, i) => (
                        <span key={i} className={i < p.level ? 'is-on' : ''} />
                      ))}
                    </span>
                    <span>
                      {p.phase === 'search'
                        ? `Breadth first: level ${Math.max(1, p.level)}`
                        : run.error?.kind === 'Invariant'
                          ? `Stopped at level ${run.depth}: a state breaks the invariant.`
                          : `Searched all ${run.depth} levels${run.error ? ', then found a fair loop' : ''}.`}
                    </span>
                  </>
                )}
              </div>
            </div>

            {searched && (
              <motion.p
                className={`cr-verdict ${run.error ? 'is-bad' : 'is-ok'}`}
                initial={reduce ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
              >
                <span aria-hidden>{run.error ? '✗' : '✓'}</span>
                {run.error ? (
                  <span>
                    {run.error.kind} <code>{run.error.name}</code> {run.error.kind === 'Invariant' ? 'is' : 'was'} violated.
                  </span>
                ) : (
                  <span>Model checking completed. No error has been found.</span>
                )}
              </motion.p>
            )}

            {searched && run.steps.length > 0 && (
              <div className="cr-trace">
                <p className="cr-trace-head">
                  {run.error?.kind === 'Invariant'
                    ? 'The behavior up to this point:'
                    : 'A behavior that never ends this way:'}
                </p>
                <div className={`ln-cols-${cols}`} style={{ ['--cr-cols' as string]: cols }}>
                  <div className="cr-row is-head" aria-hidden>
                    <span>State</span>
                    <span>Step</span>
                    <span className="cr-vals">
                      <span className="cr-v">clients 1 · 2</span>
                      <span className="cr-v">in flight</span>
                      <span className="cr-v">counter</span>
                      <span className="cr-v" title="how many times the server applied request 1 and request 2">applied</span>
                      {design !== 'naive' && <span className="cr-v">seen</span>}
                    </span>
                  </div>
                  <div className="ln-trace-scroll" ref={scroller} tabIndex={0} role="region" aria-label="TLC’s counterexample">
                  <ol className="cr-rows">
                    {run.steps.slice(0, p.shown).map((s, i) => {
                      const prev = i > 0 ? run.steps[i - 1] : null
                      const w = prev ? who(s, prev) : null
                      const isBad = run.error?.kind === 'Invariant' && i === run.steps.length - 1
                      const inLoop = loopFrom !== null && s.n >= loopFrom
                      return (
                        <motion.li
                          key={s.n}
                          className={`cr-row ${w?.tone ?? ''} ${isBad ? 'is-bad' : ''} ${inLoop ? 'ln-in-loop' : ''}`}
                          initial={reduce || p.phase === 'done' ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.3 }}
                        >
                          <span className="cr-n">{s.n}</span>
                          <span className="cr-step">
                            {w ? (
                              <span className={`cr-who ${w.tone}`} title={s.action}>
                                {w.name}
                              </span>
                            ) : (
                              <span className="cr-who is-init">Initial state</span>
                            )}
                            <span className="cr-desc">{describe(prev, s, design)}</span>
                          </span>
                          <Vals s={s.state} prev={prev?.state ?? null} design={design} bad={isBad ? prop : null} />
                        </motion.li>
                      )
                    })}
                  </ol>
                  </div>
                  {p.phase === 'done' && run.loop && (
                    <p className="ln-loop">
                      {'stutter' in run.loop
                        ? `↺ State ${run.steps[run.steps.length - 1].n} repeats forever.`
                        : `↺ Back to state ${run.loop.back} (${run.loop.backAction}), and around again, forever.`}
                    </p>
                  )}
                </div>
              </div>
            )}

            {p.phase === 'done' && (
              <>
                {explain(run, fairness) && <p className="cr-explain">{explain(run, fairness)}</p>}
                <p className="cr-counts">
                  {run.generated} states generated, {run.distinct} distinct states found, {run.left} states left on queue.
                  The depth of the complete state graph search is {run.depth}.
                </p>
                {mine && (
                  <p className="ln-mine">
                    {mine.generated === run.generated && mine.distinct === run.distinct && mine.left === run.left && mine.ok === !run.error
                      ? '✓ Your browser checked its own model too: the same counts and verdict.'
                      : `Your browser’s check differs: ${mine.generated} generated, ${mine.distinct} distinct, ${mine.left} left, property ${mine.ok ? 'holds' : 'fails'}.`}
                  </p>
                )}
              </>
            )}

            <details className="cr-raw">
              <summary>Raw TLC output</summary>
              <Code code={raw} />
            </details>
          </>
        )
      )}
    </Lab>
  )
}
