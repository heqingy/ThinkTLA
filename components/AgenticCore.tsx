'use client'

import { useState } from 'react'
import {
  CONTRACT_CALLS,
  findRange,
  fixtureLayer,
  isV2,
  txCallsDetail,
  VARIANTS,
  type MappingV2,
  type VariantId,
  type Vectors,
} from '../lib/agentic.ts'
import { CodeRef, FileLink, Loading, useAgentic } from './agentic-ui.tsx'
import { Lab, Segmented } from './ui.tsx'

// How the code follows the spec, for one build: each TLA+ action, the core
// function that mirrors it, the interface calls it makes, and the adapters
// behind those interfaces. Everything is read from the build's mapping.json
// (version 2) and its code; until a build has one, the names come from the
// contract and no file or line is shown.

const ACTIONS = ['Start', 'CheckAndWithdraw', 'Deposit'] as const
const CONTRACT_CORE: Record<(typeof ACTIONS)[number], string> = {
  Start: 'start(tx, epoch, id, amount)',
  CheckAndWithdraw: 'check_and_withdraw(tx, epoch, id)',
  Deposit: 'deposit(tx, epoch, id)',
}
const STORE_LABEL: Record<string, string> = { memory: 'MemoryStore', sqlite: 'SqliteStore', ledger: 'LedgerStore' }

/** An identifier that may wrap only after an underscore: `check_and_` / `withdraw`, never mid-word. */
function breakable(name: string) {
  const parts = name.split('_')
  return parts.map((part, i) => (
    <span key={i}>
      {part}
      {i < parts.length - 1 && (
        <>
          _<wbr />
        </>
      )}
    </span>
  ))
}

export function AgenticCore() {
  const data = useAgentic()
  const [id, setId] = useState<VariantId>('python-sqlite-json')
  const v = VARIANTS.find((x) => x.id === id)!
  const raw = data?.mappings[id] as unknown
  const m: MappingV2 | null = isV2(raw) ? raw : null
  const dir = `variants/${id}/`
  const spec = data?.files['spec/WireTransferFixed.tla']
  const vectors: Vectors | null = data?.files['spec/vectors.json'] ? JSON.parse(data.files['spec/vectors.json']) : null
  const fx = m ? fixtureLayer(m) : null
  // The first fixture line in the core file, for a core-level fixture.
  const fixLine = m && fx?.layer === 'core' ? Object.values(m.fixtures ?? {})[0]?.find((l) => l.file === m.core.Start.file) : undefined
  const realStore = v.id === 'go-ledger-json' ? 'ledger' : 'sqlite'
  const encoding = v.id === 'rust-sqlite-protobuf' ? 'protobuf' : 'JSON'

  return (
    <Lab className="ag-core" title="How the code follows the spec: actions, core, interfaces, adapters">
      <div className="ag-row">
        <Segmented label="Build" value={id} onChange={setId} options={VARIANTS.map((x) => ({ value: x.id, label: x.label }))} />
      </div>
      {!data ? (
        <Loading />
      ) : (
        <>
          {!m && (
            <p className="ag-core-note">
              This build doesn’t have the core structure yet, so the names below are the contract’s, without files or lines.
            </p>
          )}
          <div className="ag-core-grid" role="table" aria-label={`${v.label}: from each spec action to the adapters`}>
            <div className="ag-core-head" role="row">
              <span role="columnheader">TLA+ action</span>
              <span role="columnheader">Core function</span>
              <span role="columnheader">Interface calls</span>
              <span role="columnheader">Adapters</span>
            </div>
            {ACTIONS.map((a, i) => {
              const at = findRange(spec, { file: 'spec/WireTransferFixed.tla', from: `  ${a}:` })
              const place = m?.core[a]
              const text = place ? data.files[dir + place.file] : undefined
              const detail = place && text ? txCallsDetail(text, place.line) : null
              const calls = detail ? detail.own : CONTRACT_CALLS[a]
              const viaHelpers = detail
                ? [...new Set(detail.helpers.flatMap((h) => h.calls))].filter((c) => !calls.includes(c))
                : []
              const helperNames = detail ? detail.helpers.filter((h) => h.calls.length).map((h) => h.name) : []
              const coreBug = fx?.layer === 'core' && a === 'CheckAndWithdraw'
              return (
                <div key={a} className="ag-core-row" role="row">
                  <span role="cell" className="ag-core-cell is-spec ag-codecell" style={{ gridRow: i + 2, gridColumn: 1 }}>
                    {at ? (
                      <FileLink file="spec/WireTransferFixed.tla" line={at[0]}>
                        <span className="ag-fn">{a}</span>
                        <span className="ag-fnloc">WireTransferFixed.tla, line {at[0]}</span>
                      </FileLink>
                    ) : (
                      <code>{a}</code>
                    )}
                  </span>
                  <span role="cell" className={`ag-core-cell is-core ag-codecell ${coreBug ? 'has-bug' : ''}`} style={{ gridRow: i + 2, gridColumn: 2 }}>
                    {place ? (
                      <FileLink file={dir + place.file} line={place.line}>
                        <span className="ag-fn">{breakable(place.function)}</span>
                        <span className="ag-fnloc">
                          {place.file}, line {place.line}
                        </span>
                      </FileLink>
                    ) : (
                      <code>{CONTRACT_CORE[a]}</code>
                    )}
                    {coreBug && fixLine && (
                      <span className="ag-core-bug">
                        the fixture runs two steps instead:{' '}
                        <CodeRef file={fixLine.file} path={dir + fixLine.file} line={fixLine.line} />
                      </span>
                    )}
                  </span>
                  <span role="cell" className="ag-core-cell is-calls" style={{ gridRow: i + 2, gridColumn: 3 }}>
                    <span className="ag-core-wrap">
                      <code>Store.atomically</code>
                      <code className="ag-core-tx">tx: {calls.join(', ')}</code>
                      {viaHelpers.length > 0 && (
                        <span className="ag-core-via">
                          and through <code>{helperNames.join(', ')}</code>: {viaHelpers.join(', ')}
                        </span>
                      )}
                    </span>
                  </span>
                </div>
              )
            })}
            <div className="ag-core-adapters" role="cell">
              <p className="ag-core-k">Storage</p>
              <ul>
                {(m?.adapters.stores ?? [{ store: 'memory' }, { store: realStore }]).map((s) => {
                  const p = 'file' in s ? (s as MappingV2['adapters']['stores'][number]) : null
                  const bug = fx?.layer === 'store' && fx.store === s.store
                  const storeFix = bug ? Object.values(m!.fixtures ?? {})[0]?.find((l) => l.file === (s as { file?: string }).file) : undefined
                  return (
                    <li key={s.store} className={bug ? 'has-bug' : ''}>
                      {p ? (
                        <FileLink file={dir + p.file} line={p.line}>
                          <code>{p.function}</code>
                        </FileLink>
                      ) : (
                        <code>{STORE_LABEL[s.store] ?? s.store}</code>
                      )}
                      <span className="ag-core-sub">{s.store === 'memory' ? 'for unit tests' : 'the real one'}</span>
                      {bug && (
                        <span className="ag-core-bug">
                          the fixture is here:{' '}
                          {storeFix ? (
                            <>
                              its lock, <CodeRef file={storeFix.file} path={dir + storeFix.file} line={storeFix.line} />
                            </>
                          ) : (
                            fx!.name
                          )}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
              <p className="ag-core-k">Around the core</p>
              <ul>
                {(
                  [
                    ['transport', `HTTP, ${encoding}`],
                    ['service', 'service layer: gates, after-commit'],
                    ['test_hooks', 'test hooks'],
                  ] as const
                ).map(([k, label]) => {
                  const p = m?.adapters[k]
                  return (
                    <li key={k}>
                      {p ? (
                        <FileLink file={dir + p.file} line={p.line}>
                          {label}
                        </FileLink>
                      ) : (
                        label
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
          <p className="ag-core-tests">
            <span className="ag-core-k">Tests:</span>{' '}
            <FileLink file="spec/vectors.json">spec/vectors.json</FileLink>, generated from TLC
            {vectors
              ? `: ${vectors.counts.edges} steps, ${vectors.counts.refusals} refusals, and ${vectors.counts.failure_paths} failure paths`
              : ''}
            , run as unit tests on the core with <code>MemoryStore</code> and with the real store.
          </p>
        </>
      )}
    </Lab>
  )
}
