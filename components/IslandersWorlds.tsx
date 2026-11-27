'use client'

import { useMemo, useState, type KeyboardEvent } from 'react'
import { allWorlds, bit, members, people, size, status, timeline, type World } from '../lib/islanders.ts'
import { Button, Lab, Segmented } from './ui.tsx'

// The worlds explorer. A world is who has blue eyes. With 3 islanders there are 8 worlds, the
// corners of a cube; with 4 there are 16. Worlds are laid out by how many blue-eyed islanders they
// have. An edge joins two worlds that differ only in one islander's eyes, drawn in that islander's
// color: that islander can't tell the two apart. The reader picks the actual world, says whether
// the visitor speaks, and steps night by night. Worlds that the public history rules out fade.
// An islander's own alternatives are the actual world and the one across their edge; they know
// their color when that other world is ruled out.
// Everything is computed by lib/islanders.ts, the same model TLC checked.

const setText = (w: World, n: number) => {
  const m = members(w, n)
  return m.length ? `{${m.join(', ')}}` : '{ }'
}

const names = (w: World, n: number) => {
  const m = members(w, n)
  if (m.length === 0) return 'nobody'
  if (m.length === 1) return `islander ${m[0]}`
  return `islanders ${m.slice(0, -1).join(', ')} and ${m[m.length - 1]}`
}

export function IslandersWorlds() {
  const [n, setN] = useState<3 | 4>(3)
  const [announce, setAnnounce] = useState(true)
  const [blue, setBlue] = useState<World>(0b101)
  const [d, setD] = useState(0)

  const days = useMemo(() => timeline(n, announce, blue), [n, announce, blue])
  const day = days[Math.min(d, days.length - 1)]
  const s = day.state
  const possible = new Set(s.W)
  const last = days.length - 1

  const pick = (w: World) => {
    if (w === 0) return
    setBlue(w)
    setD(0)
  }
  const onKey = (w: World) => (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      pick(w)
    }
  }

  // Layout: one row per number of blue-eyed islanders.
  const boxW = n === 3 ? 92 : 100
  const boxH = 40
  const gap = 14
  // The widest row (the middle one) sets the width, so adjacent cards always have a gap.
  const widest = Math.max(...Array.from({ length: n + 1 }, (_, k) => allWorlds(n).filter((w) => size(w) === k).length))
  const W = Math.max(640, widest * (boxW + gap) + gap)
  const rowH = n === 3 ? 78 : 70
  const top = 34
  const H = top * 2 + n * rowH
  const pos = new Map<World, [number, number]>()
  for (let k = 0; k <= n; k++) {
    const row = allWorlds(n).filter((w) => size(w) === k)
    const span = row.length * boxW + (row.length - 1) * gap
    row.forEach((w, i) => pos.set(w, [(W - span) / 2 + boxW / 2 + i * (boxW + gap), top + k * rowH]))
  }
  const edges: { a: World; b: World; p: number }[] = []
  for (const w of allWorlds(n)) for (const p of people(n)) if (!(w & bit(p))) edges.push({ a: w, b: w | bit(p), p })

  const nightText = (i: number) => {
    const out = days[i].leftTonight
    return out ? `${names(out, n)} ${size(out) === 1 ? 'leaves' : 'leave'}` : 'nobody leaves'
  }

  return (
    <Lab className="isl" title="The worlds: what the public history rules out, and what each islander knows, night by night">
      <div className="isl-controls">
        <Segmented
          label="Islanders"
          value={n}
          onChange={(v) => {
            setN(v)
            setBlue(v === 3 ? 0b101 : 0b1011)
            setD(0)
          }}
          options={[
            { value: 3, label: '3 islanders' },
            { value: 4, label: '4 islanders' },
          ]}
        />
        <Segmented
          label="The visitor"
          value={announce ? 'speaks' : 'silent'}
          onChange={(v) => {
            setAnnounce(v === 'speaks')
            setD(0)
          }}
          options={[
            { value: 'speaks', label: 'The visitor speaks' },
            { value: 'silent', label: 'No visitor' },
          ]}
        />
      </div>
      <div className="isl-controls">
        <Button onClick={() => setD(Math.max(0, d - 1))} disabled={d === 0}>
          Previous night
        </Button>
        <Button variant="primary" onClick={() => setD(Math.min(last, d + 1))} disabled={d >= last}>
          Next night
        </Button>
        <Button onClick={() => setD(0)} disabled={d === 0}>
          Reset
        </Button>
        <span className="isl-when" aria-live="polite">
          {d === 0 ? (announce ? 'Just after the visitor speaks' : 'Day 0, no visitor') : `The morning after night ${d}`}
          {' · '}
          {possible.size} of {1 << n} worlds compatible with the public history
        </span>
      </div>

      <div className="isl-graph">
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`The ${1 << n} worlds of ${n} islanders. Click a world to make it the actual one.`}>
          {edges.map(({ a, b, p }) => {
            const [x1, y1] = pos.get(a)!
            const [x2, y2] = pos.get(b)!
            const live = possible.has(a) && possible.has(b)
            const mine = a === s.blue || b === s.blue
            return (
              <line
                key={`${a}-${b}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                className={`isl-edge isl-p${p} ${live ? '' : 'is-gone'} ${mine ? 'is-mine' : ''}`}
              />
            )
          })}
          {allWorlds(n).map((w) => {
            const [x, y] = pos.get(w)!
            const isActual = w === s.blue
            const gone = !possible.has(w)
            return (
              <g
                key={w}
                className={`isl-world ${gone ? 'is-gone' : ''} ${isActual ? 'is-actual' : ''} ${w === 0 ? 'is-empty' : ''}`}
                transform={`translate(${x - boxW / 2}, ${y - boxH / 2})`}
                role="button"
                tabIndex={w === 0 ? -1 : 0}
                aria-pressed={isActual}
                aria-label={`World ${setText(w, n)}: ${names(w, n)} with blue eyes. ${gone ? 'Ruled out.' : 'Still possible.'}${isActual ? ' The actual world.' : ''}`}
                onClick={() => pick(w)}
                onKeyDown={onKey(w)}
              >
                <title>
                  {w === 0
                    ? announce
                      ? 'Nobody has blue eyes. The visitor said at least one does, so this world is ruled out.'
                      : 'Nobody has blue eyes. With no visitor this world is still a possibility the islanders reason about, but this exercise always picks an actual world with someone blue.'
                    : `Make ${setText(w, n)} the actual world`}
                </title>
                <rect width={boxW} height={boxH} rx={9} />
                {people(n).map((p, i) => (
                  <circle key={p} cx={16 + i * 22} cy={15} r={6.5} className={w & bit(p) ? 'isl-eye is-blue' : 'isl-eye is-brown'} />
                ))}
                <text x={boxW / 2} y={33} className="isl-set">
                  {setText(w, n)}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      <p className="isl-key">
        A world is who has blue eyes (the dots: <span className="isl-dot is-blue" /> blue, <span className="isl-dot is-brown" /> brown).
        Faded worlds are ruled out in public. An edge joins two worlds that differ only in one islander’s eyes, in that
        islander’s color: they can’t tell the two apart. So each islander knows their color once the world across their edge
        from the actual one is ruled out. Click a world to make it actual.
      </p>

      <div className="isl-status" role="table" aria-label="What each islander knows">
        {people(n).map((p) => {
          const st = status(n, s, p)
          const across = s.blue ^ bit(p)
          const isBlue = (s.blue & bit(p)) !== 0
          const leftOn = days.findIndex((x) => x.leftTonight & bit(p))
          return (
            <div key={p} className={`isl-row isl-p${p}`} role="row">
              <span role="cell" className="isl-who">
                islander {p}
                <span className={`isl-dot ${isBlue ? 'is-blue' : 'is-brown'}`} aria-label={isBlue ? 'blue eyes' : 'brown eyes'} />
              </span>
              <span role="cell" className={`isl-st is-${st.replace(/[^a-z]/g, '')}`}>
                {st === 'left'
                  ? `left on night ${leftOn}`
                  : st === 'knows blue'
                    ? `knows: blue. ${setText(across, n)} is ruled out, so leaves tonight`
                    : st === 'knows brown'
                      ? `knows: brown. ${setText(across, n)} is ruled out`
                      : `doesn’t know: can’t tell ${setText(s.blue, n)} from ${setText(across, n)}`}
              </span>
            </div>
          )
        })}
      </div>

      <ol className="isl-nights" aria-label="Who left each night">
        {days.slice(1, d + 1).map((_, i) => (
          <li key={i}>
            <span className="isl-night-n">Night {i + 1}</span> {nightText(i + 1)}
          </li>
        ))}
        {d === 0 && <li className="isl-night-none">No nights yet. Press Next night.</li>}
      </ol>
    </Lab>
  )
}
