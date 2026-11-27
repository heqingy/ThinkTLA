'use client'

import { Overview, OvArrow, OvChip, OvGroup, OvItem, OvPanel, OvProblem, OvStore, OvTable, OvText, OvVm, type Tone } from './Overview.tsx'

// The system at a glance, before any detail: the parts, how they interact, and
// where the bug happens. Static on purpose; the replay of the bug is OrphanEntities.
//
// The cloud holds five machines, each with its own container, in the states the
// chapter talks about: healthy, an unhealthy container, an unhealthy machine, an
// orphan machine, and a zombie container. The database holds the records for the
// same five pairs. The fence sits on the container reads only.

type State = 'Running' | 'Unhealthy' | 'Terminated'

const TONE: Record<State, Tone> = { Running: 'good', Unhealthy: 'warn', Terminated: 'muted' }

const PAIRS: {
  vm: State
  ctr: State | 'gone'
  rec: [State, State]
  note: [string, string]
  leftover?: boolean
}[] = [
  { vm: 'Running', ctr: 'Running', rec: ['Running', 'Running'], note: ['healthy', ''] },
  { vm: 'Running', ctr: 'Unhealthy', rec: ['Running', 'Running'], note: ['the container monitor', 'marks it Terminated'] },
  { vm: 'Unhealthy', ctr: 'Running', rec: ['Running', 'Running'], note: ['the machine monitor', 'marks it Terminated'] },
  { vm: 'Running', ctr: 'Terminated', rec: ['Terminated', 'Running'], note: ['orphan machine:', 'the collector kills it'], leftover: true },
  { vm: 'Terminated', ctr: 'gone', rec: ['Running', 'Terminated'], note: ['zombie container:', 'the collector ends it'], leftover: true },
]

const TILE = { x0: 20, y: 506, w: 144, h: 80, gap: 10 }

export function OrphanOverview() {
  return (
    <Overview
      label="The control plane has health monitors and two replicas. The container health monitor marks an unhealthy container terminated, and the machine health monitor marks an unhealthy machine terminated. Replica 1 owns the group; its orphan collector reads the container records, reads the machine records, and kills orphan machines. A fence on the container reads hides a group's container records from a replica that doesn't own it; the machine reads and the kill are not fenced. The database holds a container record and a machine record for each of five pairs, and the cloud provider runs the five machines: one healthy, one with an unhealthy container, one unhealthy machine, an orphan machine whose container record is terminated, and a zombie container whose machine is gone. Ownership of a group can move from replica 1 to replica 2. What happens if it moves during a scan is the question this chapter answers."
      viewBox="0 0 800 640"
      minWidth={600}
      legend={[
        { tone: 't1', text: 'the collector’s steps, numbered' },
        { tone: 't3', text: 'left behind: the collector cleans it up' },
        { tone: 'bad', text: 'where it goes wrong' },
        { tone: 'ink', text: 'outside our control', dashed: true },
      ]}
      caption="A control plane runs containers on cloud machines. Health monitors mark unhealthy ones terminated, and a cleanup job removes what's left behind: orphan machines and zombie containers. A fence hides a group's container records from replicas that don't own it. The question is what happens when ownership of a group moves in the middle of a scan."
    >
      <OvGroup x={12} y={26} w={380} h={448} label="control plane" />

      <OvPanel x={28} y={48} w={348} h={106} title="Health monitors" tone="t4" />
      <OvItem x={40} y={82} w={324} text="container monitor: unhealthy → Terminated" tone="t4" />
      <OvItem x={40} y={114} w={324} text="machine monitor: unhealthy → Terminated" tone="t4" />

      <OvPanel x={28} y={170} w={348} h={176} title="Replica 1" tone="t1" />
      <OvChip x={141} y={200} w={122} text="owns the group" tone="t1" />
      <OvText x={42} y={246} anchor="start" size="sm">
        orphan collector
      </OvText>
      <OvItem x={40} y={254} w={324} text="read container records" n={1} tone="t1" />
      <OvItem x={40} y={284} w={324} text="read machine records" n={2} tone="t1" />
      <OvItem x={40} y={314} w={324} text="kill orphan machines" n={3} tone="t1" />

      <OvPanel x={28} y={388} w={348} h={72} title="Replica 2" tone="t2" />
      <OvChip x={48} y={422} w={118} text="doesn't own it" tone="t2" />
      <OvChip x={174} y={422} w={186} text="the fence hides its reads" tone="t2" />

      <OvStore x={460} y={34} w={328} h={214} title="Database">
        <OvTable
          x={470}
          y={82}
          cols={[
            { label: 'pair', w: 48 },
            { label: 'container record', w: 130 },
            { label: 'machine record', w: 130 },
          ]}
          rowH={24}
          rows={PAIRS.map((p, i) => [String(i + 1), { text: p.rec[0], tone: TONE[p.rec[0]] }, { text: p.rec[1], tone: TONE[p.rec[1]] }])}
        />
      </OvStore>

      {/* The cloud first, so the kill arrow is drawn on top of it. */}
      <OvPanel x={12} y={482} w={776} h={150} title="" dashed />
      <OvText x={24} y={500} anchor="start" size="sm">
        cloud provider: five machines, each with its container
      </OvText>
      {PAIRS.map((p, i) => {
        const x = TILE.x0 + i * (TILE.w + TILE.gap)
        return (
          <g key={i}>
            <OvVm x={x} y={TILE.y} w={TILE.w} h={TILE.h} name={`machine ${i + 1}`} state={p.vm} tone={TONE[p.vm]} />
            <OvText x={x + 9} y={TILE.y + 66} anchor="start" size="sm">
              container
            </OvText>
            <OvChip x={x + 64} y={TILE.y + 52} w={TILE.w - 72} h={20} text={p.ctr} tone={p.ctr === 'gone' ? 'muted' : TONE[p.ctr]} />
            <OvText x={x + TILE.w / 2} y={TILE.y + TILE.h + 16} tone={p.leftover ? 't3' : 'muted'}>
              {p.note[0]}
            </OvText>
            {p.note[1] && (
              <OvText x={x + TILE.w / 2} y={TILE.y + TILE.h + 30} tone={p.leftover ? 't3' : 'muted'}>
                {p.note[1]}
              </OvText>
            )}
          </g>
        )
      })}

      {/* The monitors write records; the collector reads them. */}
      <OvArrow from={[364, 101]} to={[460, 90]} label="mark Terminated" tone="t4" labelAt={0.56} labelDy={-10} />
      <OvArrow from={[364, 267]} to={[460, 176]} tone="t1" />
      <OvArrow from={[364, 297]} to={[460, 232]} label="not fenced" tone="t1" labelAt={0.62} labelDy={18} />
      <OvArrow from={[364, 327]} to={[540, TILE.y]} label="kill, not fenced" tone="t1" labelAt={0.5} labelDx={46} labelDy={4} />

      {/* The fence: a gate on the container reads only. */}
      <g className="oc-ov-fence">
        <rect x={404} y={200} width={9} height={40} rx={2} />
        <text x={408} y={192}>
          fence
        </text>
      </g>

      {/* Ownership can move between replicas. The marker asks the question; the chapter answers it. */}
      <OvArrow from={[70, 348]} to={[70, 386]} tone="muted" />
      <OvProblem x={92} y={367} text="ownership moves during a scan?" />

    </Overview>
  )
}
