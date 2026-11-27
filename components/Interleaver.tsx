'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  groups,
  pluscalSource,
  replay,
  SPLIT,
  stepProc,
  type CounterState,
} from '../lib/counter.ts'
import { Code } from './Code.tsx'
import { Button, Lab, Thread } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

const N = 2

const PSEUDO: Record<string, string> = {
  read: 'temp = counter',
  add: 'temp = temp + 1',
  write: 'counter = temp',
}

const PRESETS = [
  { name: 'One after the other', schedule: [1, 1, 1, 2, 2, 2] },
  { name: 'Both read first', schedule: [1, 1, 2, 2, 2, 1] },
]

type Flight = { id: number; value: number; proc: number; from: DOMRect; to: DOMRect }

export function Interleaver({ view = 'pseudo' }: { view?: 'pseudo' | 'pluscal' }) {
  const reduce = useReducedMotion()
  const [schedule, setSchedule] = useState<number[]>([])
  const [playing, setPlaying] = useState<number[] | null>(null)
  const [flights, setFlights] = useState<Flight[]>([])
  const stage = useRef<HTMLDivElement>(null)
  const counterEl = useRef<HTMLElement>(null)
  const tempEls = useRef<Record<number, HTMLElement | null>>({})
  const flightId = useRef(0)
  const strip = useRef<HTMLOListElement>(null)
  const [scrolled, setScrolled] = useState(false)
  // Each thread's code lines, so a step's line can be copied onto the state it produces.
  const lineEls = useRef<Record<string, HTMLElement | null>>({})
  // A step's line flying onto its new state: `from` is the line, `to` the tag on the card (filled
  // in once the card is laid out), both in viewport coordinates; `base` is the stage's box.
  const [tagFly, setTagFly] = useState<{ index: number; from: DOMRect; to?: DOMRect; base?: DOMRect } | null>(null)
  const scheduleLen = useRef(0)

  const states = replay(N, schedule)
  scheduleLen.current = schedule.length
  const cur = states.at(-1)!
  const done = cur.pc.every((p) => p === 'Done')
  const labels = groups(SPLIT).map((g) => g.label)
  const source = pluscalSource(SPLIT, true, true)
  const statement = (label: string) =>
    source.code.split('\n')[source.labelLine[label]]?.trim().replace(/;$/, '') ?? label

  const fly = useCallback(
    (value: number, proc: number, from: HTMLElement | null, to: HTMLElement | null) => {
      if (reduce || !from || !to) return
      const id = ++flightId.current
      setFlights((f) => [
        ...f,
        { id, value, proc, from: from.getBoundingClientRect(), to: to.getBoundingClientRect() },
      ])
    },
    [reduce],
  )

  const step = useCallback(
    (proc: number, from: CounterState) => {
      const label = from.pc[proc - 1]
      if (!stepProc(from, proc)) return
      if (label === 'read') fly(from.counter, proc, counterEl.current, tempEls.current[proc])
      if (label === 'write') fly(from.temp[proc - 1], proc, tempEls.current[proc], counterEl.current)
      // The executed line (in the thread's list, or in the PlusCal source) flies onto the new state.
      const lineEl =
        lineEls.current[`${proc}-${label}`] ??
        stage.current?.querySelector<HTMLElement>(`.il-spec .tla-line[data-line="${source.labelLine[label] + 1}"]`)
      if (lineEl && !reduce) setTagFly({ index: scheduleLen.current + 1, from: lineEl.getBoundingClientRect() })
      setSchedule((s) => [...s, proc])
    },
    [fly, reduce],
  )

  // Play a preset one step at a time.
  useEffect(() => {
    if (!playing) return
    if (playing.length === 0) {
      setPlaying(null)
      return
    }
    const t = setTimeout(
      () => {
        step(playing[0], replay(N, schedule).at(-1)!)
        setPlaying(playing.slice(1))
      },
      reduce ? 0 : 750,
    )
    return () => clearTimeout(t)
  }, [playing, schedule, step, reduce])

  const reset = () => {
    setPlaying(null)
    setTagFly(null)
    setSchedule([])
  }
  const play = (s: number[]) => {
    setSchedule([])
    setPlaying(s)
  }

  // The behavior is one scrolling row; keep the newest state in view.
  useLayoutEffect(() => {
    const el = strip.current
    if (!el) return
    el.scrollTo({ left: el.scrollWidth, behavior: 'auto' })
  }, [schedule.length])

  const origin = stage.current?.getBoundingClientRect()

  return (
    <Lab
      title={
        view === 'pseudo' ? (
          <>You are the scheduler. Pick which thread runs next.</>
        ) : (
          <>The same program in PlusCal. Each colored marker is one process’s <code>pc</code>.</>
        )
      }
    >
      <div className={`il il-${view}`} ref={stage}>
        {view === 'pseudo' ? (
          <div className="il-stage">
            {[1, 2].map((p) => (
              <div key={p} className={`il-thread t${p}`} style={{ gridArea: `t${p}` }}>
                <div className="il-thread-head">
                  <Thread proc={p} />
                </div>
                <ol className="il-steps">
                  {labels.map((l, i) => {
                    const at = cur.pc[p - 1]
                    const pos = at === 'Done' ? labels.length : labels.indexOf(at)
                    const state = i < pos ? 'is-done' : i === pos ? 'is-next' : ''
                    return (
                      <li key={l} className={state} ref={(el) => {
                        lineEls.current[`${p}-${l}`] = el
                      }}>
                        <span className="il-step-mark" aria-hidden>
                          {i < pos ? '✓' : i === pos ? '▸' : ''}
                        </span>
                        <code>{PSEUDO[l]}</code>
                      </li>
                    )
                  })}
                </ol>
                <div className="il-local">
                  <span className="il-var">temp</span>
                  <Value
                    refCb={(el) => (tempEls.current[p] = el)}
                    value={cur.temp[p - 1]}
                    proc={p}
                  />
                </div>
                <Button
                  variant="thread"
                  proc={p}
                  disabled={cur.pc[p - 1] === 'Done' || !!playing}
                  onClick={() => step(p, cur)}
                >
                  {cur.pc[p - 1] === 'Done' ? 'Finished' : `Run Thread ${p}`}
                </Button>
              </div>
            ))}
            <div className="il-memory" style={{ gridArea: 'mem' }}>
              <span className="il-var">counter</span>
              <Value refCb={(el) => (counterEl.current = el)} value={cur.counter} big />
              <span className="il-memory-note">shared by both threads</span>
            </div>
          </div>
        ) : (
          <div className="il-spec">
            <Code
              code={source.code}
              reserveMarkers
              markers={[1, 2].map((p) => ({
                line: source.labelLine[cur.pc[p - 1]],
                proc: p,
                title: `pc[${p}] = "${cur.pc[p - 1]}"`,
              }))}
            />
            <div className="il-spec-side">
              <dl className="il-vars">
                <dt>counter</dt>
                <dd>
                  <Value refCb={(el) => (counterEl.current = el)} value={cur.counter} />
                </dd>
                {[1, 2].map((p) => (
                  <Row key={p} name={`temp[${p}]`}>
                    <Value refCb={(el) => (tempEls.current[p] = el)} value={cur.temp[p - 1]} proc={p} />
                  </Row>
                ))}
                {[1, 2].map((p) => (
                  <Row key={`pc${p}`} name={`pc[${p}]`}>
                    <span className={`il-pc t${p}`}>"{cur.pc[p - 1]}"</span>
                  </Row>
                ))}
              </dl>
              <div className="il-spec-buttons">
                {[1, 2].map((p) => (
                  <Button
                    key={p}
                    variant="thread"
                    proc={p}
                    disabled={cur.pc[p - 1] === 'Done' || !!playing}
                    onClick={() => step(p, cur)}
                  >
                    {cur.pc[p - 1] === 'Done' ? `Process ${p} is Done` : `Run ${cur.pc[p - 1]}(${p})`}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="il-controls">
          <Button
            onClick={() => {
              setTagFly(null)
              setSchedule((s) => s.slice(0, -1))
            }}
            disabled={!schedule.length || !!playing}
          >
            Undo
          </Button>
          <Button onClick={reset} disabled={!schedule.length && !playing}>
            Reset
          </Button>
          <span className="il-controls-sep" />
          {PRESETS.map((pr) => (
            <Button key={pr.name} onClick={() => play(pr.schedule)} disabled={!!playing}>
              Play: {pr.name.toLowerCase()}
            </Button>
          ))}
        </div>

        <div className="il-behavior">
          <div className="il-behavior-head">
            The behavior so far: {states.length} state{states.length === 1 ? '' : 's'}
          </div>
          <ol
            className={`il-strip ${scrolled ? 'is-scrolled' : ''}`}
            ref={strip}
            onScroll={(e) => setScrolled(e.currentTarget.scrollLeft > 4)}
          >
            {states.map((s, i) => {
              const prev = states[i - 1]
              const p = schedule[i - 1]
              const label = prev ? prev.pc[p - 1] : null
              const changed = (k: 'counter' | 'temp' | 'pc') =>
                prev && JSON.stringify(prev[k]) !== JSON.stringify(s[k]) ? 'is-changed' : ''
              return (
                <li key={i} className="il-frame">
                  {label && <span className={`il-arrow t${p}`} aria-hidden />}
                  <div className="il-card">
                    {label ? (
                      <StepTag
                        proc={p}
                        who={view === 'pluscal' ? `${label}(${p})` : `T${p}`}
                        code={view === 'pluscal' ? statement(label) : PSEUDO[label]}
                        pending={tagFly?.index === i}
                        onMeasure={(to) =>
                          setTagFly((t) =>
                            t && t.index === i && !t.to ? { ...t, to, base: stage.current!.getBoundingClientRect() } : t,
                          )
                        }
                      />
                    ) : (
                      <span className="il-steptag is-start">{view === 'pluscal' ? 'Init' : 'start'}</span>
                    )}
                    <span className="il-card-name">s{i}</span>
                    <span className={changed('counter')}>counter = {s.counter}</span>
                    <span className={changed('temp')}>temp = ⟨{s.temp.join(', ')}⟩</span>
                    {view === 'pluscal' && <span className={changed('pc')}>pc = ⟨{s.pc.join(', ')}⟩</span>}
                  </div>
                </li>
              )
            })}
            {done && (
              <li className="il-frame">
                <span className="il-arrow is-stutter">forever</span>
                <div className="il-card is-ghost">
                  <span className="il-card-name">s{states.length - 1} …</span>
                  <span>nothing changes</span>
                </div>
              </li>
            )}
          </ol>
        </div>

        <p className={`il-verdict ${done ? (cur.counter === N ? 'is-ok' : 'is-bad') : ''}`} aria-live="polite">
          {!done && schedule.length === 0 && 'Start by running either thread.'}
          {!done && schedule.length > 0 && `${6 - schedule.length} step${6 - schedule.length === 1 ? '' : 's'} left.`}
          {done && cur.counter === N && '✓ counter = 2. Both increments landed.'}
          {done && cur.counter !== N && (
            <>✗ counter = {cur.counter}. Both threads read the same value, so one write overwrote the other and an increment was lost.</>
          )}
        </p>

        {tagFly?.to && tagFly.base && (() => {
          const i = tagFly.index
          const p = schedule[i - 1]
          const label = states[i - 1]?.pc[p - 1]
          if (!p || !label) return null
          const { from, to, base } = tagFly
          return (
            <motion.span
              key={`tag-${i}`}
              className={`il-steptag il-tag-flight t${p}`}
              style={{ width: to.width }}
              initial={{ x: from.left - base.left, y: from.top - base.top, opacity: 0.9 }}
              animate={{ x: to.left - base.left, y: to.top - base.top, opacity: 1 }}
              transition={{ duration: 0.6, ease: [0.3, 0.7, 0.3, 1] }}
              onAnimationComplete={() => setTagFly(null)}
              aria-hidden
            >
              <span className="il-steptag-who">{view === 'pluscal' ? `${label}(${p})` : `T${p}`}</span>
              <code>{view === 'pluscal' ? statement(label) : PSEUDO[label]}</code>
            </motion.span>
          )
        })()}

        <AnimatePresence>
          {flights.map((f) =>
            origin ? (
              <motion.span
                key={f.id}
                className={`il-flight t${f.proc}`}
                initial={{
                  x: f.from.left - origin.left + f.from.width / 2 - 14,
                  y: f.from.top - origin.top + f.from.height / 2 - 14,
                  scale: 1,
                  opacity: 1,
                }}
                animate={{
                  x: f.to.left - origin.left + f.to.width / 2 - 14,
                  y: f.to.top - origin.top + f.to.height / 2 - 14,
                }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.55, ease: [0.3, 0.7, 0.3, 1] }}
                onAnimationComplete={() => setFlights((fs) => fs.filter((x) => x.id !== f.id))}
              >
                {f.value}
              </motion.span>
            ) : null,
          )}
        </AnimatePresence>
      </div>
    </Lab>
  )
}

/**
 * The code line that produced a state, at the top of its card. While its copy is flying in
 * (`pending`), the tag stays hidden and reports where it sits, after the strip has scrolled.
 */
function StepTag({
  proc,
  who,
  code,
  pending,
  onMeasure,
}: {
  proc: number
  who: string
  code: string
  pending: boolean
  onMeasure: (to: DOMRect) => void
}) {
  const el = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (pending && el.current) onMeasure(el.current.getBoundingClientRect())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending])
  return (
    <span ref={el} className={`il-steptag t${proc}`} style={pending ? { visibility: 'hidden' } : undefined}>
      <span className="il-steptag-who">{who}</span>
      <code>{code}</code>
    </span>
  )
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Value({
  value,
  proc,
  big,
  refCb,
}: {
  value: number
  proc?: number
  big?: boolean
  refCb: (el: HTMLElement | null) => void
}) {
  const reduce = useReducedMotion()
  return (
    <span ref={refCb} className={`il-value ${big ? 'is-big' : ''} ${proc ? `t${proc}` : ''}`}>
      <motion.span
        key={value}
        initial={reduce ? false : { scale: 1.35 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.3, delay: 0.45 }}
      >
        {value}
      </motion.span>
    </span>
  )
}
