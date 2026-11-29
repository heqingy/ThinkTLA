'use client'

import { useState } from 'react'
import { VARIANTS, type UnitCounts, type VariantId } from '../lib/agentic.ts'
import { CodeRef, FileLink, Loading, useAgentic } from './agentic-ui.tsx'
import { Lab, Segmented } from './ui.tsx'

// One contract, three builds. Pick a build: where each spec action lives in its
// core (from the build's own mapping.json), the layers around the core, and
// what check.py recorded for it. Every file and line opens in the folder viewer.

const ACTIONS = ['Start', 'CheckAndWithdraw', 'Deposit'] as const
const ROUNDS = [
  { suffix: '', label: 'first build' },
  { suffix: '-fix', label: 'after review' },
  { suffix: '-fix2', label: 'after review round 2' },
  { suffix: '-core', label: 'core refactor' },
  { suffix: '-core-fix', label: 'after the core review' },
  { suffix: '-core-fix2', label: 'after its round 2' },
]
const STORE_LABEL: Record<string, string> = { memory: 'MemoryStore', sqlite: 'SQLite', ledger: 'text ledger' }

export function AgenticImplMatrix() {
  const data = useAgentic()
  const [id, setId] = useState<VariantId>('python-sqlite-json')
  const v = VARIANTS.find((x) => x.id === id)!
  const m = data?.mappings[id]
  const r = data?.reports[id]
  const ev = `evidence/${id}/report.json`
  const dir = `variants/${id}/`
  const rounds = data ? ROUNDS.filter((r) => data.files[`prompts/as-sent/${id}${r.suffix}.md`]) : []

  return (
    <Lab className="ag-matrix" title="One contract, three builds: where each spec action lives">
      <div className="ag-row">
        <Segmented label="Build" value={id} onChange={setId} options={VARIANTS.map((x) => ({ value: x.id, label: x.label }))} />
      </div>
      {!data || !m?.core || !r ? (
        <Loading />
      ) : (
        <>
          <p className="ag-made">
            Written by {v.model}, without seeing the other two builds. Its prompts:{' '}
            {rounds.map((r, i) => (
              <span key={r.suffix}>
                {i ? ' · ' : ''}
                <FileLink file={`prompts/as-sent/${id}${r.suffix}.md`}>{r.label}</FileLink>
              </span>
            ))}
            .
          </p>
          <div className="ag-map" role="table" aria-label={`${v.label}: spec actions in the code`}>
            <div className="ag-map-row is-head" role="row">
              <span role="columnheader">Spec action</span>
              <span role="columnheader">Core function</span>
              <span role="columnheader">Runs inside</span>
            </div>
            {ACTIONS.map((a) => {
              const x = m.core[a]
              return (
                <div key={a} className="ag-map-row" role="row">
                  <span role="cell">
                    <code className="ag-action">{a}</code>
                  </span>
                  <span role="cell">
                    <CodeRef file={x.file} path={dir + x.file} line={x.line} name={x.function} stacked block />
                  </span>
                  <span role="cell" className="ag-atomic">
                    one <code>Store.atomically</code> step, on{' '}
                    {m.adapters.stores.map((s, i) => (
                      <span key={s.store}>
                        {i ? ' or ' : ''}
                        <FileLink file={dir + s.file} line={s.line}>
                          {STORE_LABEL[s.store] ?? s.store}
                        </FileLink>
                      </span>
                    ))}
                  </span>
                </div>
              )
            })}
          </div>
          <ul className="ag-cells" aria-label="What check.py recorded">
            {Object.entries(r.unit?.stores ?? {}).map(([store, u]) => (
              <Cell key={store} label={`Unit tests on ${STORE_LABEL[store] ?? store}`} value={unitValue(u)} ok={unitOk(u)} file={ev} />
            ))}
            <Cell
              label="Every step, through the API"
              value={`${r.modes.fixed.conformance.edges_passed}/${r.modes.fixed.conformance.edges_total} steps, ${r.modes.fixed.conformance.refused}/${r.modes.fixed.conformance.refused_total} refused`}
              ok={r.modes.fixed.conformance.passed && r.modes.fixed.conformance.refused === r.modes.fixed.conformance.refused_total}
              file={ev}
            />
            <Cell
              label="Forced overlaps, checked by TLC"
              value={`${r.modes.fixed.scenarios.filter((s) => s.passed).length}/${r.modes.fixed.scenarios.length} runs`}
              ok={r.modes.fixed.scenarios.every((s) => s.passed)}
              file={ev}
            />
            <Cell
              label="Probes added after review"
              value={`${(r.modes.fixed.probes ?? []).filter((p) => p.passed).length}/${(r.modes.fixed.probes ?? []).length}`}
              ok={(r.modes.fixed.probes ?? []).every((p) => p.passed)}
              file={ev}
            />
            <Cell
              label="Deliberate bug"
              value={r.modes.fixture ? (r.verdict.fixture_caught ? 'caught' : 'missed') : 'none in this build'}
              sub={r.modes.fixture ? `${v.fixture} · ${caughtBy(r.modes.fixture.failed ?? [])}` : undefined}
              ok={r.modes.fixture ? !!r.verdict.fixture_caught : undefined}
              file={ev}
            />
          </ul>
          <p className="ag-recorded">
            Recorded {r.recorded_at.slice(0, 10)} with {r.tools.tlc}. The structure check found all {r.structure?.checked_places ?? '?'}{' '}
            places <FileLink file={`variants/${id}/mapping.json`}>mapping.json</FileLink> names.{' '}
            <FileLink file={`evidence/${id}/summary.txt`}>The summary line</FileLink> is what <code>check.py</code> printed.
          </p>
        </>
      )}
    </Lab>
  )
}

const pair = ([a, b]: [number, number]) => `${a}/${b}`
const unitValue = (u: UnitCounts) =>
  `${pair(u.edges)} steps, ${pair(u.refusals)} refused, ${pair(u.failure_paths)} paths${u.split_paths ? `, ${pair(u.split_paths)} split` : ''}`
const unitOk = (u: UnitCounts) =>
  [u.edges, u.refusals, u.failure_paths, ...(u.split_paths ? [u.split_paths] : [])].every(([a, b]) => a === b)

/** The checks that caught a fixture, short: "overlap: outcome, trace, runtime · probe: stale-epoch". */
function caughtBy(failed: string[]) {
  const byScenario = new Map<string, string[]>()
  for (const f of failed.filter((x) => x.startsWith('scenario/'))) {
    const [, name, check] = f.split('/')
    byScenario.set(name, [...(byScenario.get(name) ?? []), check])
  }
  const parts = [...byScenario].map(([name, checks]) => `${name.replace('overlap-', '')}: ${checks.join(', ')}`)
  const probes = failed.filter((f) => f.startsWith('probe/')).map((f) => f.slice(6))
  return [...parts, ...(probes.length ? [`probe: ${probes.join(', ')}`] : [])].join(' · ')
}

function Cell({ label, value, ok, file, sub }: { label: string; value: string; ok?: boolean; file: string; sub?: string }) {
  return (
    <li className={`ag-cell ${ok === undefined ? '' : ok ? 'is-ok' : 'is-bad'}`}>
      <span className="ag-cell-k">{label}</span>
      <FileLink file={file}>
        <span className="ag-cell-v">
          {ok === undefined ? '' : ok ? '✓ ' : '✗ '}
          {value}
        </span>
      </FileLink>
      {sub && <span className="ag-cell-sub">{sub}</span>}
    </li>
  )
}
