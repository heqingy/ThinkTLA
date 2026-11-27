'use client'

import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { appliedAtMostOnce, has, msgText, replay, reply, req, type Design, type Msg, type NetState, type ReplayStep } from '../lib/lossy-network.ts'
import { useReducedMotion } from './motion.ts'
import { Button, Lab, Segmented } from './ui.tsx'

// The lost reply and the retry, one step per row, in three lanes: client 1, the
// network, and the server. The steps are a schedule replayed through the browser
// model (lib/lossy-network.ts), so every row is a state the spec allows. Client 2
// stays idle in this story.

type Mode = 'naive' | 'key'

const MODES: { value: Mode; label: string }[] = [
  { value: 'naive', label: 'Naive server' },
  { value: 'key', label: 'Idempotency key' },
]

const STORY: ReplayStep[] = [
  { proc: 1, label: 'Send' },
  { proc: 0, label: 'Serve', msg: req(1) },
  { proc: 99, label: 'Lose', msg: reply(1) },
  { proc: 11, label: 'Tick' },
  { proc: 0, label: 'Serve', msg: req(1) },
  { proc: 1, label: 'Wait' },
]

type Lane = 'client' | 'network' | 'server'
const LANE_OF: Record<string, Lane> = { Send: 'client', Wait: 'client', Tick: 'client', Lose: 'network', Serve: 'server' }

function words(design: Design, step: ReplayStep, prev: NetState, cur: NetState): string {
  switch (step.label) {
    case 'Send':
      return 'Sends request 1.'
    case 'Serve':
      if (cur.counter > prev.counter) {
        return prev.counter === 0
          ? `Receives request 1, adds 1, and sends reply 1.${design === 'key' ? ' Records id 1.' : ''}`
          : 'Receives request 1 again, and adds 1 again.'
      }
      return 'Receives request 1 again. Id 1 is in its table, so it doesn’t add 1. It sends reply 1 again.'
    case 'Lose':
      return 'Loses reply 1.'
    case 'Tick':
      return 'No reply yet, so it resends request 1.'
    case 'Wait':
      return 'Gets reply 1. Client 1 is done.'
    default:
      return ''
  }
}

const clientWord = (p: NetState['client'][number]) => (p === 'Send' ? 'not sent yet' : p === 'Wait' ? 'waiting' : 'done')

export function NetLanes() {
  const [mode, setMode] = useState<Mode>('naive')
  const states = useMemo(() => replay(mode, STORY), [mode])
  const total = STORY.length
  const [k, setK] = useState(1)
  const reduce = useReducedMotion()
  const shown = Math.min(k, total)
  const last = states[shown]
  const done = shown === total

  return (
    <Lab className="ln-lanes" title="A lost reply and a retry, step by step">
      <div className="ln-controls">
        <Segmented label="Server" value={mode} onChange={setMode} options={MODES} />
        <div className="ln-steps">
          <Button onClick={() => setK(Math.max(0, shown - 1))} disabled={shown === 0}>
            Previous step
          </Button>
          <Button onClick={() => setK(Math.min(total, shown + 1))} disabled={done}>
            Next step
          </Button>
          <Button onClick={() => setK(total)} disabled={done}>
            Show all
          </Button>
          <span className="ln-count" aria-live="polite">
            {shown === 0 ? 'Start' : `Step ${shown} of ${total}`}
          </span>
        </div>
      </div>

      <div className="ln-grid" role="table" aria-label="Client 1, the network, and the server, step by step">
        <div className="ln-row is-head" role="row">
          <span role="columnheader">Step</span>
          <span role="columnheader">What happens</span>
          <span role="columnheader" className="t1">
            Client 1
          </span>
          <span role="columnheader">In flight</span>
          <span role="columnheader" className="t2">
            Server
          </span>
        </div>
        {states.slice(0, shown + 1).map((s, i) => {
          const step = i > 0 ? STORY[i - 1] : null
          const prev = i > 0 ? states[i - 1] : null
          const lane = step ? LANE_OF[step.label] : null
          const text = step && prev ? words(mode, step, prev, s) : 'Start: nothing in flight, and the counter is 0.'
          const lost: Msg[] = prev && step?.label === 'Lose' ? prev.msgs.filter((m) => !has(s.msgs, m)) : []
          const bad = !appliedAtMostOnce(s)
          const tone = lane === 'server' ? 't2' : lane === 'client' ? 't1' : lane === 'network' ? 'is-net' : ''
          const name = lane === 'server' ? 'Server' : lane === 'network' ? 'Network' : step?.label === 'Tick' ? 'Timer 1' : lane ? 'Client 1' : null
          return (
            <motion.div
              key={`${mode}-${i}`}
              role="row"
              className={`ln-row ${bad ? 'is-bad' : ''}`}
              initial={reduce || i < shown ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
            >
              <span role="cell" className="ln-n">
                {i}
              </span>
              <span role="cell" className="ln-what">
                {name && <span className={`ln-who ${tone}`}>{name}</span>}
                <span>{text}</span>
              </span>
              <span role="cell" className="ln-cell" data-k="client 1">
                {clientWord(s.client[0])}
              </span>
              <span role="cell" className="ln-cell" data-k="in flight">
                <span className="ln-msgs">
                  {s.msgs.map((m) => (
                    <span key={msgText(m)} className={`ln-msg ${m.type === 'req' ? 't1' : 't2'}`}>
                      {msgText(m)}
                    </span>
                  ))}
                  {lost.map((m) => (
                    <span key={`lost-${msgText(m)}`} className="ln-msg is-lost" title="lost">
                      {msgText(m)}
                    </span>
                  ))}
                  {s.msgs.length === 0 && lost.length === 0 && <span className="ln-empty">empty</span>}
                </span>
              </span>
              <span role="cell" className="ln-cell" data-k="server">
                counter <b className={bad ? 'is-bad' : ''}>{s.counter}</b>
                {mode === 'key' && <span className="ln-seen">seen {`{${s.seen.join(', ')}}`}</span>}
              </span>
            </motion.div>
          )
        })}
      </div>

      <p className={`tvc-verdict ${done ? (appliedAtMostOnce(last) ? 'is-ok' : 'is-bad') : ''}`} aria-live="polite">
        {!done
          ? 'Step through it. Watch the counter when request 1 arrives the second time.'
          : mode === 'naive'
            ? 'One client asked for one increment, and the counter is 2. The retry was counted as a new request.'
            : 'The repeat was recognized by its id, so the counter is 1. The client still got its reply.'}
      </p>
    </Lab>
  )
}
