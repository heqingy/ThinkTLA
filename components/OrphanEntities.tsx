'use client'

import { useEffect, useMemo, useState } from 'react'
import { traceTo } from '../lib/checker.ts'
import { exploreOrphan, type OState, type Rec } from '../lib/orphan-cleanup.ts'
import { Button, Lab } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

// The entities and the views they have, replayed along the ownership race.
// Each frame is one state from the browser model; the caption says which step
// produced it and what it means.

const RACE = { doubleCheck: true, fix: 'none' as const, grace: 0, maxAge: 0 }

const CAPTIONS: Record<string, string> = {
  init: 'Nothing exists yet. Replica 1 owns the group, and its collector is about to start a scan.',
  Snap: 'Replica 1 starts a scan while it owns the group. Its container read goes through the fence. No container exists yet, so the snapshot is empty.',
  Create: 'The control plane creates a container and its machine. The snapshot was taken before this, so it does not know about them.',
  Move: 'Ownership moves to replica 2, and the epoch goes from 1 to 2. From now on the fence hides the container record from replica 1.',
  ReadM: 'The scan reads the machine records. Machine records are not fenced, so replica 1 sees a running machine.',
  Decide: 'A running machine with no running container in the snapshot is a candidate for the kill.',
  ReCtr: 'The double check re-reads the container record. Replica 1 no longer owns the group, so the fence hides the record and the read comes back empty.',
  ReMach: 'The double check re-reads the machine record. Machine records are not fenced, and the machine is still running, so the candidate survives.',
  Kill: 'The kill goes ahead: nothing checks the epoch. The assert needs the container record to be Terminated, but it is Running, so the assert fails.',
}

const TITLES: Record<string, string> = {
  init: 'Start',
  Snap: 'Replica 1 takes a snapshot',
  Create: 'The container and machine are created',
  Move: 'Ownership moves to replica 2',
  ReadM: 'Replica 1 reads the machine records',
  Decide: 'The machine becomes a candidate',
  ReCtr: 'The double check re-reads the container',
  ReMach: 'The double check re-reads the machine',
  Kill: 'The kill, and the assert',
}

type Frame = { state: OState; label: string; fail: boolean }

const word = (r: Rec | '–') => (r === 'Running' ? 'Running' : r === 'Terminated' ? 'Terminated' : r === '–' ? '–' : 'none')

export function OrphanEntities() {
  const frames = useMemo<Frame[]>(() => {
    const { ex, error } = exploreOrphan(RACE)
    if (!error) return []
    const path = traceTo(ex, error.node).map((id) => ({
      state: ex.nodes[id].state,
      label: ex.nodes[id].via?.label ?? 'init',
      fail: false,
    }))
    return [...path, { state: ex.nodes[error.node].state, label: 'Kill', fail: true }]
  }, [])

  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(false)
  const reduce = useReducedMotion()
  const last = frames.length - 1
  const f = frames[i]

  useEffect(() => {
    if (!playing) return
    if (i >= last) return setPlaying(false)
    const t = setTimeout(() => setI((v) => v + 1), reduce ? 1200 : 1900)
    return () => clearTimeout(t)
  }, [playing, i, last, reduce])

  const s = f.state
  const sc = s.scans[0]
  const fenced = s.owner !== 1
  const started = sc.pc !== 'Snap'
  const decided = sc.pc === 'ReMach' || sc.pc === 'Kill'
  const reread = sc.pc === 'Kill'

  return (
    <Lab className="oc-ent" title="Entities and views: replay the ownership race, one step at a time.">
      <div className="oc-ent-body">
        <div className="oc-ent-grid">
          <section className="oc-card" aria-label="Replicas">
            <h4>Replicas</h4>
            <div className={`oc-replica t1 ${s.owner === 1 ? 'is-owner' : ''}`}>
              <span className="oc-replica-name">Replica 1</span>
              <span className="oc-tag">{s.owner === 1 ? 'owns the group' : 'no longer owns it'}</span>
            </div>
            <div className={`oc-replica t2 ${s.owner === 2 ? 'is-owner' : ''}`}>
              <span className="oc-replica-name">Replica 2</span>
              <span className="oc-tag">{s.owner === 2 ? 'owns the group' : 'does not own it yet'}</span>
            </div>
            <p className="oc-fine">ownership epoch {s.epoch}</p>
          </section>

          <section className="oc-card" aria-label="Database records">
            <h4>Database records</h4>
            <div className={`oc-rec ${fenced ? 'is-fenced' : ''}`}>
              <span className="oc-rec-label">container record</span>
              <span className="oc-rec-value">{s.created ? word(s.ctrDB) : 'not created yet'}</span>
              <span className="oc-fine">{fenced ? 'hidden from replica 1 by the fence' : 'visible to replica 1'}</span>
            </div>
            <div className="oc-rec">
              <span className="oc-rec-label">machine record</span>
              <span className="oc-rec-value">{s.created ? word(s.machDB) : 'not created yet'}</span>
              <span className="oc-fine">not fenced: visible to every replica</span>
            </div>
          </section>

          <section className="oc-card" aria-label="Physical state">
            <h4>Physical state (the cloud)</h4>
            <div className="oc-phys">
              <span>container</span>
              <span className={`oc-state ${!s.created ? 'is-none' : s.ctrUp ? 'is-up' : 'is-down'}`}>
                {s.created ? (s.ctrUp ? 'up' : 'down') : 'not created'}
              </span>
            </div>
            <div className="oc-phys">
              <span>machine</span>
              <span className={`oc-state ${!s.created ? 'is-none' : s.machUp ? 'is-up' : 'is-down'}`}>
                {s.created ? (s.machUp ? 'up' : 'down') : 'not created'}
              </span>
            </div>
          </section>

          <section className="oc-card" aria-label="Replica 1's scan">
            <h4>Replica 1&rsquo;s scan</h4>
            <dl className="oc-kv">
              <dt>snapshot: container</dt>
              <dd>{started ? word(sc.sC) : '–'}</dd>
              <dt>snapshot: machine</dt>
              <dd>{sc.sM !== 'Absent' ? word(sc.sM) : '–'}</dd>
              <dt>candidate</dt>
              <dd>{decided ? (sc.cand ? 'yes' : 'no') : '–'}</dd>
              <dt>re-read: container</dt>
              <dd>{reread ? word(sc.rC) : '–'}</dd>
              <dt>re-read: machine</dt>
              <dd>{reread ? word(sc.rM) : '–'}</dd>
            </dl>
          </section>
        </div>

        <div className="oc-ent-caption" aria-live="polite">
          <p className="oc-step-title">
            <span className="oc-step-no">
              Step {i + 1} of {frames.length}
            </span>
            {' · '}
            {TITLES[f.label] ?? f.label}
          </p>
          <p className="tvc-verdict oc-caption-text">{CAPTIONS[f.label]}</p>
          {f.fail && <p className="oc-bad">TLC: “Failure of assertion at line 120, column 9.”</p>}
        </div>
      </div>
      <div className="oc-ent-controls">
        <Button onClick={() => setI((v) => Math.max(0, v - 1))} disabled={i === 0}>
          Previous step
        </Button>
        <Button
          onClick={() => {
            if (i >= last) setI(0)
            setPlaying((p) => !p)
          }}
        >
          {playing ? 'Pause' : i >= last ? 'Replay' : 'Play'}
        </Button>
        <Button variant="primary" onClick={() => setI((v) => Math.min(last, v + 1))} disabled={i >= last}>
          Next step
        </Button>
      </div>
    </Lab>
  )
}
