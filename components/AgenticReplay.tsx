'use client'

import { useMemo, useState } from 'react'
import { runtimeOf, toWire, traceCheck, VARIANTS, type RecEvent, type RecState, type VariantId } from '../lib/agentic.ts'
import { wireSpec } from '../lib/wire-transfer.ts'
import { FileLink, Loading, useAgentic } from './agentic-ui.tsx'
import { Button, Lab, Segmented } from './ui.tsx'

// A recorded run of the risky overlap, replayed: both transfers want 2, and a
// gate holds both at the decision until both have read. Each row is an event
// the build committed, with the state read in the same transaction.
//   Trace check: does each event match a step of WireTransferFixed? TLC's
//     verdict on the same events is shown at the end, as check.py recorded it.
//   Runtime check: the two invariants on each observed state. Money in flight
//     is expected; it is shown, not flagged.

type Check = 'trace' | 'runtime'
const BUGGY: VariantId[] = ['python-sqlite-json', 'go-ledger-json']
const SCENARIO = 'overlap-overdraft'

export function AgenticReplay() {
  const data = useAgentic()
  const [id, setId] = useState<VariantId>('python-sqlite-json')
  const [mode, setMode] = useState<'fixture' | 'fixed'>('fixture')
  const [check, setCheck] = useState<Check>('trace')
  const [k, setK] = useState(0)
  const v = VARIANTS.find((x) => x.id === id)!
  const report = data?.reports[id]
  const run = report?.modes[mode]
  const s = run?.scenarios.find((x) => x.name === SCENARIO)
  const events = s?.recorded.events ?? []
  const tc = useMemo(() => (s ? traceCheck(s.recorded.initial, events) : null), [s, events])
  const shown = Math.min(k, events.length)
  const done = shown === events.length && events.length > 0
  const reset = () => setK(0)

  return (
    <Lab className="ag-replay" title="The race, in code: one recorded run, checked two ways">
      <div className="ag-replay-controls">
        <Segmented
          label="Build"
          value={id}
          onChange={(x) => (setId(x), reset())}
          options={BUGGY.map((x) => ({ value: x, label: x === 'python-sqlite-json' ? 'Python (SQL)' : 'Go (ledger)' }))}
        />
        <Segmented
          label="Run"
          value={mode}
          onChange={(x) => (setMode(x), reset())}
          options={[
            { value: 'fixture', label: 'With the bug' },
            { value: 'fixed', label: 'Fixed' },
          ]}
        />
        <Segmented
          label="Check"
          value={check}
          onChange={setCheck}
          options={[
            { value: 'trace', label: 'Trace check' },
            { value: 'runtime', label: 'Runtime check' },
          ]}
        />
      </div>
      {!data || !s || !tc ? (
        <Loading />
      ) : (
        <>
          <p className="ag-replay-what">
            <code>check.py {id}</code>, {mode === 'fixture' ? <>with <code>{v.fixture}</code> (a labeled bug)</> : 'the fixed build'}.
            Both transfers want 2.{' '}
            {mode === 'fixture'
              ? 'A gate holds each one after its read and before its write, until both have read.'
              : 'A gate holds each one just before its one-step decision, until both have arrived.'}
          </p>
          <div className="ag-steps">
            <Button onClick={() => setK((x) => Math.min(events.length, x + 1))} disabled={done}>
              Next event
            </Button>
            <Button onClick={() => setK(events.length)} disabled={done}>
              Show all
            </Button>
            <Button onClick={reset} disabled={shown === 0}>
              Reset
            </Button>
            <span className="ag-count" aria-live="polite">
              {shown === 0 ? 'Start: Alice 2, Bob 0' : `Event ${shown} of ${events.length}`}
            </span>
          </div>
          <ol className="ag-events" aria-label="Events, in commit order">
            <li className="ag-ev is-head" aria-hidden>
              <span>#</span>
              <span>Step</span>
              <span>Alice</span>
              <span>Bob</span>
              <span>In flight</span>
              <span>{check === 'trace' ? 'A step of the spec?' : 'Invariants'}</span>
            </li>
            {events.slice(0, shown).map((e, i) => {
              const rt = runtimeOf(e.state)
              const unchecked = tc.firstUnmatched !== null && e.n > tc.firstUnmatched
              const matched = tc.matched[i]
              const bad = check === 'trace' ? !unchecked && matched === false : !rt.noOverdrafts || !rt.conserved
              return (
                <li key={e.n} className={`ag-ev ${bad ? 'is-bad' : ''} ${check === 'trace' && unchecked ? 'is-unchecked' : ''}`}>
                  <span className="ag-ev-n">{e.n}</span>
                  <span className="ag-ev-step">
                    <span className={`ag-who t${e.id}`}>Transfer {e.id}</span> <code>{e.action}</code>
                    {e.action === 'CheckAndWithdraw' && <span className="ag-ev-ok">{e.state.ok[e.id - 1] ? 'ok' : 'refused'}</span>}
                  </span>
                  <Val now={e.state} prev={i ? events[i - 1].state : s.recorded.initial} who="alice" />
                  <Val now={e.state} prev={i ? events[i - 1].state : s.recorded.initial} who="bob" />
                  <span className={`ag-ev-v ${rt.inFlight ? 'is-flight' : ''}`}>{rt.inFlight}</span>
                  <span className="ag-ev-verdict">
                    {check === 'trace'
                      ? unchecked
                        ? 'not checked: TLC stopped'
                        : matched
                          ? `✓ ${e.action}(${e.id})`
                          : '✗ no step of the spec leads here'
                      : !rt.noOverdrafts
                        ? '✗ NoOverdrafts'
                        : rt.inFlight
                          ? `✓ both hold, ${rt.inFlight} in flight`
                          : '✓ both hold'}
                  </span>
                </li>
              )
            })}
          </ol>
          {done && check === 'trace' && (
            <div className={`ag-verdict ${s.trace.accepted ? 'is-ok' : 'is-bad'}`}>
              <p>
                <strong>TLC:</strong> <code>{s.trace.tlc}</code>
              </p>
              {s.trace.accepted ? (
                <p>Every event is a step of WireTransferFixed, so this run is a behavior of the spec.</p>
              ) : (
                <>
                  <p>
                    The trace module allows only the recorded events, in order. At event {s.trace.unmatched_event} no step of the spec
                    leads to the observed state, so TLC can go no further and reports a deadlock.
                  </p>
                  <Rejected events={events} initial={s.recorded.initial} n={s.trace.unmatched_event} />
                  {s.trace.output_tail && (
                    <details className="ag-raw">
                      <summary>Raw TLC output</summary>
                      <pre>{s.trace.output_tail.trim()}</pre>
                    </details>
                  )}
                </>
              )}
            </div>
          )}
          {done && check === 'runtime' && (
            <div className={`ag-verdict ${s.runtime.held ? 'is-ok' : 'is-bad'}`}>
              {s.runtime.held ? (
                <p>
                  Both invariants held in every event, and in {s.runtime.samples === 2 ? 'both' : `all ${s.runtime.samples}`} samples
                  of <code>GET /invariants</code> taken during the run. Money in flight is part of the design: the conservation invariant
                  counts it.
                </p>
              ) : (
                <>
                  <p>
                    <strong>Caught at run time:</strong> the service’s own <code>GET /invariants</code> said so too.
                  </p>
                  <ul>
                    {s.runtime.violations.map((t) => (
                      <li key={t} className="ag-mono">
                        {t}
                      </li>
                    ))}
                  </ul>
                  <p>A runtime check detects the overdraft after it happened. Only the code can prevent it.</p>
                </>
              )}
            </div>
          )}
          {done && (
            <p className="ag-outcome">
              Outcome: transfer 1 {s.outcome.ok[0] ? 'accepted' : 'refused'}, transfer 2 {s.outcome.ok[1] ? 'accepted' : 'refused'}; Alice{' '}
              {s.outcome.balances.alice}, Bob {s.outcome.balances.bob}. <FileLink file={`evidence/${id}/report.json`}>The evidence</FileLink>
            </p>
          )}
        </>
      )}
    </Lab>
  )
}

function Val({ now, prev, who }: { now: RecState; prev: RecState; who: 'alice' | 'bob' }) {
  const changed = now.balance[who] !== prev.balance[who]
  return (
    <span className={`ag-ev-v ${changed ? 'is-changed' : ''} ${now.balance[who] < 0 ? 'is-neg' : ''}`}>{now.balance[who]}</span>
  )
}

/**
 * The event TLC rejected, as a table: the state the build recorded, and the state the spec's
 * step would have produced from the state before it. The cells that differ are marked.
 */
function Rejected({ events, initial, n }: { events: RecEvent[]; initial: RecState; n?: number }) {
  const i = events.findIndex((e) => e.n === n)
  if (i < 0) return null
  const e = events[i]
  const before = toWire(i ? events[i - 1].state : initial)
  const got = toWire(e.state)
  const step = wireSpec('atomic')
    .next(before)
    .find((a) => a.proc === e.id && a.label === e.action)
  const want = step?.next
  const cols: { k: string; of: (w: typeof got) => string }[] = [
    { k: 'Alice', of: (w) => String(w.alice) },
    { k: 'Bob', of: (w) => String(w.bob) },
    { k: 'ok', of: (w) => `${w.ok[0]}, ${w.ok[1]}` },
    { k: 'pc', of: (w) => `${w.pc[0]}, ${w.pc[1]}` },
  ]
  return (
    <table className="ag-rej">
      <caption>
        Event {e.n}: <code>
          {e.action}({e.id})
        </code>
      </caption>
      <thead>
        <tr>
          <th scope="col" />
          {cols.map((c) => (
            <th key={c.k} scope="col">
              {c.k}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">The build recorded</th>
          {cols.map((c) => (
            <td key={c.k} className={want && c.of(got) !== c.of(want) ? 'is-off' : ''}>
              {c.of(got)}
            </td>
          ))}
        </tr>
        {want && (
          <tr>
            <th scope="row">The spec’s step gives</th>
            {cols.map((c) => (
              <td key={c.k}>{c.of(want)}</td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  )
}
