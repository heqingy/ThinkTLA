// The lossy-network example: the shared counter as a service. Two clients each ask
// the server to add 1 and resend the request until a reply arrives. The network
// holds the messages in flight as a set; it delivers them in any order and can lose
// any of them. The four designs differ only in the server:
//
//   naive  : add 1 for every request received          (public/specs/LossyNetwork.tla)
//   key    : the request id is an idempotency key       (LossyNetworkKey.tla)
//   expiry : the key's entries can expire, at any time  (LossyNetworkExpiry.tla)
//   safe   : an entry expires only when no copy of its request can still arrive
//                                                       (LossyNetworkSafeExpiry.tla)
//
// The browser model has the same processes, steps, and variables as the translated
// PlusCal, and computes successors in the order TLC does (server, network, clients,
// timers; set elements in TLC's order), so the counts and the invariant traces match
// TLC exactly (see lossy-network.test.ts).

import type { Action, Exploration, Spec } from './checker.ts'

export type Design = 'naive' | 'key' | 'expiry' | 'safe'

export const CLIENTS = [1, 2] as const
export const TIMERS = [11, 12] as const
export const SERVER = 0
export const NETWORK = 99

export type Msg = { type: 'req' | 'reply'; id: number }

export type ClientPc = 'Send' | 'Wait' | 'Done'
export type TimerPc = 'Tick' | 'Done'

export type NetState = {
  counter: number
  /** A history variable: how many times the server has applied each request (index 0 is request 1). */
  applied: [number, number]
  /** The messages in flight, in TLC's set order: requests before replies, then by id. */
  msgs: Msg[]
  /** The request ids the server has applied, ascending (always empty in the naive design). */
  seen: number[]
  client: [ClientPc, ClientPc]
  timer: [TimerPc, TimerPc]
}

// TLC orders the records [type |-> "req", id |-> c] by type ("req" sorts before
// "reply" in TLC's string order, which follows the order strings first appear in the
// spec), then by id.
const rank = (m: Msg) => (m.type === 'req' ? 0 : 100) + m.id
const sortMsgs = (ms: Msg[]) => [...ms].sort((a, b) => rank(a) - rank(b))
export const req = (id: number): Msg => ({ type: 'req', id })
export const reply = (id: number): Msg => ({ type: 'reply', id })
export const has = (ms: Msg[], m: Msg) => ms.some((x) => x.type === m.type && x.id === m.id)
const add = (ms: Msg[], m: Msg) => (has(ms, m) ? ms : sortMsgs([...ms, m]))
const remove = (ms: Msg[], m: Msg) => ms.filter((x) => !(x.type === m.type && x.id === m.id))

export const msgText = (m: Msg) => `${m.type === 'req' ? 'request' : 'reply'} ${m.id}`
export const msgTla = (m: Msg) => `[type |-> "${m.type}", id |-> ${m.id}]`

export function initState(): NetState {
  return { counter: 0, applied: [0, 0], msgs: [], seen: [], client: ['Send', 'Send'], timer: ['Tick', 'Tick'] }
}

/** Process ids, as in the spec. */
export type Proc = typeof SERVER | typeof NETWORK | (typeof CLIENTS)[number] | (typeof TIMERS)[number]

/** Step labels; the server's expiry is part of its Serve step, as in the spec. */
export type StepLabel = 'Serve' | 'Expire' | 'Lose' | 'Send' | 'Wait' | 'Tick'

function serverSteps(s: NetState, design: Design): Action<NetState>[] {
  const out: Action<NetState>[] = []
  for (const m of s.msgs.filter((x) => x.type === 'req')) {
    const msgs = add(remove(s.msgs, m), reply(m.id))
    const applied = [...s.applied] as NetState['applied']
    applied[m.id - 1] += 1
    if (design === 'naive') {
      out.push({ label: 'Serve', proc: SERVER, next: { ...s, msgs, counter: s.counter + 1, applied } })
    } else if (!s.seen.includes(m.id)) {
      out.push({
        label: 'Serve',
        proc: SERVER,
        next: { ...s, msgs, counter: s.counter + 1, applied, seen: [...s.seen, m.id].sort((a, b) => a - b) },
      })
    } else {
      // A repeat: answer it with the same reply, and don't apply it again.
      out.push({ label: 'Serve', proc: SERVER, next: { ...s, msgs } })
    }
  }
  if (design === 'expiry' || design === 'safe') {
    const expirable =
      design === 'expiry'
        ? s.seen
        : s.seen.filter((id) => s.client[id - 1] === 'Done' && !has(s.msgs, req(id)))
    for (const id of expirable) {
      out.push({ label: 'Expire', proc: SERVER, next: { ...s, seen: s.seen.filter((x) => x !== id) } })
    }
  }
  return out
}

function networkSteps(s: NetState): Action<NetState>[] {
  return s.msgs.map((m) => ({ label: 'Lose', proc: NETWORK, next: { ...s, msgs: remove(s.msgs, m) } }))
}

function clientSteps(s: NetState, i: 0 | 1): Action<NetState>[] {
  const id = i + 1
  const client = [...s.client] as NetState['client']
  if (s.client[i] === 'Send') {
    client[i] = 'Wait'
    return [{ label: 'Send', proc: id, next: { ...s, client, msgs: add(s.msgs, req(id)) } }]
  }
  if (s.client[i] === 'Wait' && has(s.msgs, reply(id))) {
    client[i] = 'Done'
    return [{ label: 'Wait', proc: id, next: { ...s, client, msgs: remove(s.msgs, reply(id)) } }]
  }
  return []
}

function timerSteps(s: NetState, i: 0 | 1): Action<NetState>[] {
  if (s.timer[i] !== 'Tick') return []
  const proc = TIMERS[i]
  if (s.client[i] === 'Done') {
    const timer = [...s.timer] as NetState['timer']
    timer[i] = 'Done'
    return [{ label: 'Tick', proc, next: { ...s, timer } }]
  }
  // `await pc[client] = "Wait"`: a timer only runs once its client has sent.
  if (s.client[i] !== 'Wait') return []
  // Resend. If the request is still in flight, the set doesn't change: TLC still
  // generates this successor (it equals the current state).
  return [{ label: 'Tick', proc, next: { ...s, msgs: add(s.msgs, req(i + 1)) } }]
}

export function netSpec(design: Design): Spec<NetState> {
  return {
    init: [initState()],
    next: (s) => [
      ...serverSteps(s, design),
      ...networkSteps(s),
      ...clientSteps(s, 0),
      ...clientSteps(s, 1),
      ...timerSteps(s, 0),
      ...timerSteps(s, 1),
    ],
    key: stateKey,
    // The server and the network never finish, so no state is a PlusCal "Done" end;
    // the cfg turns deadlock checking off.
    isTerminal: () => false,
  }
}

export const stateKey = (s: NetState) =>
  `${s.counter}|${s.applied.join(',')}|${s.msgs.map((m) => m.type[2] + m.id).join(',')}|${s.seen.join(',')}|${s.client.join(',')}|${s.timer.join(',')}`

/** The clients that have asked for an increment: pc /= "Send". */
export const asked = (s: NetState) => s.client.filter((p) => p !== 'Send').length
/** In total: the counter never exceeds the number of clients that have asked. */
export const noExtraIncrements = (s: NetState) => s.counter <= asked(s)
/** Per request: the server applies each request at most once. */
export const appliedAtMostOnce = (s: NetState) => s.applied.every((n) => n <= 1)
/** The bound LossyNetworkBound.cfg explores up to (TLC's CONSTRAINT). */
export const bound = (s: NetState) => s.counter <= 3

// ---------- Liveness under fairness ----------

/** Which fairness each process has. The network never has any. */
export type FairnessId = 'spec' | 'weak' | 'server' | 'client' | 'notimer'

export type ProcFairness = 'none' | 'weak' | 'strong'

export const FAIRNESS: Record<FairnessId, { client: ProcFairness; timer: ProcFairness; server: ProcFairness }> = {
  // As in the specs: fair+ process client, fair process timer, fair+ process server.
  // In every variant the network has no fairness.
  spec: { client: 'strong', timer: 'weak', server: 'strong' },
  weak: { client: 'weak', timer: 'weak', server: 'weak' },
  server: { client: 'weak', timer: 'weak', server: 'strong' },
  client: { client: 'strong', timer: 'weak', server: 'weak' },
  notimer: { client: 'strong', timer: 'none', server: 'strong' },
}

function fairnessOf(f: FairnessId): { proc: number; kind: ProcFairness }[] {
  const c = FAIRNESS[f]
  return [
    ...CLIENTS.map((p) => ({ proc: p as number, kind: c.client })),
    ...TIMERS.map((p) => ({ proc: p as number, kind: c.timer })),
    { proc: SERVER, kind: c.server },
  ].filter((x) => x.kind !== 'none')
}

export type LiveResult = {
  ok: boolean
  /** A client that may never get its reply, when the property fails. */
  client: number | null
  /** A fair set of states the counterexample can circle in forever (a single state means stuttering). */
  cycle: number[]
}

/**
 * EveryClientGetsAReply == \A c \in Clients : <>(pc[c] = "Done"), under the given
 * fairness. It fails for client c exactly when some fair behavior stays forever in
 * states where c isn't Done. pc[c] = "Done" is permanent, so that means a fair
 * strongly connected set of not-Done states reachable from the start (or a single
 * not-Done state where no fair process can change anything: the behavior stutters).
 *
 * Fairness is about steps that change the state (TLA+'s <<A>>_vars), so a resend of
 * a request that is still in flight (a step back to the same state) neither enables
 * nor satisfies it. WF(p) is met on a cycle if p is disabled somewhere on it or takes
 * a step on it; SF(p) if p is disabled everywhere on it or takes a step on it.
 */
export function checkEveryClientGetsAReply(ex: Exploration<NetState>, fairnessId: FairnessId): LiveResult {
  const fair = fairnessOf(fairnessId)
  const n = ex.nodes.length
  const out: { to: number; proc: number }[][] = Array.from({ length: n }, () => [])
  for (const e of ex.edges) if (e.from !== e.to) out[e.from].push({ to: e.to, proc: e.proc })
  const enabled = out.map((es) => new Set(es.map((e) => e.proc)))

  for (const c of CLIENTS) {
    const notDone = (v: number) => ex.nodes[v].state.client[c - 1] !== 'Done'
    const reach = new Set<number>()
    const stack = ex.nodes.filter((nd) => nd.parent < 0 && notDone(nd.id)).map((nd) => nd.id)
    for (const v of stack) reach.add(v)
    while (stack.length) {
      const v = stack.pop()!
      for (const e of out[v]) if (notDone(e.to) && !reach.has(e.to)) {
        reach.add(e.to)
        stack.push(e.to)
      }
    }
    // Stuttering forever in one state is fair when no fair process can change it.
    for (const v of reach) {
      if (fair.every((f) => !enabled[v].has(f.proc))) return { ok: false, client: c, cycle: [v] }
    }
    const found = fairCycle(reach, out, enabled, fair)
    if (found) return { ok: false, client: c, cycle: found }
  }
  return { ok: true, client: null, cycle: [] }
}

/** A fair strongly connected set inside S (a Streett-style search), or null. */
function fairCycle(
  S: Set<number>,
  out: { to: number; proc: number }[][],
  enabled: Set<number>[],
  fair: { proc: number; kind: ProcFairness }[],
): number[] | null {
  for (const comp of sccs(S, out)) {
    const C = new Set(comp)
    const takenBy = new Set<number>()
    for (const v of comp) for (const e of out[v]) if (C.has(e.to)) takenBy.add(e.proc)
    let ok = true
    for (const f of fair) {
      if (takenBy.has(f.proc)) continue
      const en = comp.filter((v) => enabled[v].has(f.proc))
      const violated = f.kind === 'strong' ? en.length > 0 : en.length === comp.length
      if (violated) {
        ok = false
        // A fair cycle would have to avoid the states where this process is enabled.
        const rest = new Set(comp.filter((v) => !enabled[v].has(f.proc)))
        const sub = rest.size ? fairCycle(rest, out, enabled, fair) : null
        if (sub) return sub
        break
      }
    }
    if (ok) return comp
  }
  return null
}

/** Nontrivial strongly connected components of the subgraph on S (Tarjan, iterative). */
function sccs(S: Set<number>, out: { to: number; proc: number }[][]): number[][] {
  const index = new Map<number, number>()
  const low = new Map<number, number>()
  const onStack = new Set<number>()
  const st: number[] = []
  const comps: number[][] = []
  let counter = 0
  for (const root of S) {
    if (index.has(root)) continue
    const work: [number, number][] = [[root, 0]]
    index.set(root, counter)
    low.set(root, counter++)
    st.push(root)
    onStack.add(root)
    while (work.length) {
      const top = work[work.length - 1]
      const v = top[0]
      const nbrs = out[v].map((e) => e.to).filter((w) => S.has(w))
      if (top[1] < nbrs.length) {
        const w = nbrs[top[1]++]
        if (!index.has(w)) {
          index.set(w, counter)
          low.set(w, counter++)
          st.push(w)
          onStack.add(w)
          work.push([w, 0])
        } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!))
      } else {
        work.pop()
        if (work.length) {
          const u = work[work.length - 1][0]
          low.set(u, Math.min(low.get(u)!, low.get(v)!))
        }
        if (low.get(v) === index.get(v)) {
          const comp: number[] = []
          let w: number
          do {
            w = st.pop()!
            onStack.delete(w)
            comp.push(w)
          } while (w !== v)
          if (comp.length > 1) comps.push(comp)
        }
      }
    }
  }
  return comps
}

// ---------- A schedule, replayed step by step (for the lanes widget) ----------

export type ReplayStep = { proc: Proc; label: StepLabel; msg?: Msg; id?: number }

/**
 * Run a schedule: each step names the process and, where the spec has a choice,
 * the message or id it picks. Throws if a step isn't allowed, so a widget can't
 * show a step the spec doesn't have.
 */
export function replay(design: Design, steps: ReplayStep[]): NetState[] {
  const spec = netSpec(design)
  const states = [initState()]
  for (const st of steps) {
    const cur = states[states.length - 1]
    const options = spec.next(cur).filter((a) => a.proc === st.proc && a.label === st.label)
    const pick = options.find((a) => {
      // The step that takes this message out of the network.
      if ((st.label === 'Serve' || st.label === 'Lose') && st.msg) return !has(a.next.msgs, st.msg)
      if (st.label === 'Expire' && st.id !== undefined) return !a.next.seen.includes(st.id)
      return true
    })
    if (!pick) throw new Error(`step not allowed: ${st.proc} ${st.label}`)
    states.push(pick.next)
  }
  return states
}
