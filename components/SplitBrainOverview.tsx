'use client'

import { Overview, OvArrow, OvChip, OvGroup, OvItem, OvPanel, OvProblem, OvStore, OvTable, OvText } from './Overview.tsx'
import { DRIVER_TONE, TASK_TONE, WORKER_TONE } from './split-brain-tones.ts'

// "The system at a glance" for the split-brain chapter. Static.
// Numbers are the steps of the normal flow; both controllers run the same code.
// Remove and create act on the whole worker group (driver and worker). The red
// dashed arrow is the bug: controller 2 is paused at its remove step, a former
// owner, and it wakes up after controller 1 created the new group.
// The task status, driver, and worker colors match the step-by-step timeline.

const STEPS = ['read the task', 'remove old workers', 'create new ones']

function Controller({ x, n, tone, role, paused }: { x: number; n: 1 | 2; tone: 't1' | 't2'; role: string[]; paused?: boolean }) {
  return (
    <>
      <OvPanel x={x} y={150} w={210} h={158} title={`Controller ${n}`} tone={tone} />
      {role.map((r, i) => {
        const w = r.length * 7 + 22
        const total = role.reduce((s, q) => s + q.length * 7 + 22, 0) + (role.length - 1) * 6
        const x0 = x + (210 - total) / 2 + role.slice(0, i).reduce((s, q) => s + q.length * 7 + 28, 0)
        return <OvChip key={r} x={x0} y={182} w={w} text={r} tone={tone} />
      })}
      {STEPS.map((s, i) => (
        <OvItem key={s} x={x + 12} y={214 + i * 30} w={186} h={26} text={s} n={i + 2} tone={tone} faded={paused && i === 2}>
          {paused && i === 1 && (
            <g className="ov-pause">
              <rect x={x + 176} y={214 + i * 30 + 7} width={4} height={12} rx={1} />
              <rect x={x + 184} y={214 + i * 30 + 7} width={4} height={12} rx={1} />
            </g>
          )}
        </OvItem>
      ))}
    </>
  )
}

export function SplitBrainOverview() {
  return (
    <Overview
      label="A request handler writes a restart task to the database, where its status is requested. The ownership lease says controller 1 owns the group. Both controllers run the same steps: read the task, remove the old workers, create new ones. Controller 1 removes driver 0 and worker 1 and creates driver 2 and worker 3. Controller 2 is paused at its remove step and was the former owner. When it wakes up, its remove step removes the new driver."
      caption={
        <>
          A restart is a task in the database, run by one of two controller replicas: remove the old
          workers, then create new ones. A paused replica can wake up late and remove the workers the other
          replica just created.
        </>
      }
      viewBox="0 0 680 488"
      minWidth={580}
      legend={[
        { tone: 't1', text: 'controller 1' },
        { tone: 't2', text: 'controller 2' },
        { tone: 'bad', text: 'the bug' },
      ]}
    >
      <OvPanel x={16} y={14} w={190} h={78} title="Request handler" />
      <OvItem x={28} y={52} w={166} text="write restart task" n={1} />

      <OvStore x={262} y={8} w={190} h={112} title="Database">
        <OvTable
          x={277}
          y={52}
          cols={[
            { label: 'task', w: 70 },
            { label: 'status', w: 90 },
          ]}
          rows={[['restart', { text: 'requested', tone: TASK_TONE.requested }]]}
        />
      </OvStore>

      <Controller x={16} n={2} tone="t2" role={['paused', 'former owner']} paused />
      <Controller x={454} n={1} tone="t1" role={['owner']} />

      <OvPanel x={258} y={170} w={164} h={100} title="Ownership lease" tone="muted" />
      <OvTable
        x={270}
        y={206}
        cols={[
          { label: 'group', w: 56 },
          { label: 'owner', w: 84 },
        ]}
        rows={[['A', { text: 'ctrl 1', tone: 't1' }]]}
      />

      <OvArrow from={[194, 65]} to={[262, 65]} />
      <OvArrow from={[430, 104]} to={[520, 150]} tone="t1" label="read" labelDx={14} labelDy={-4} />
      <OvArrow from={[284, 104]} to={[150, 150]} tone="t2" label="read" labelDx={-14} labelDy={-4} />
      <OvArrow from={[422, 220]} to={[454, 220]} tone="t1" />
      <OvArrow from={[258, 220]} to={[226, 220]} tone="muted" dashed />

      <OvGroup x={16} y={362} w={648} h={112} label="Worker group" />
      <OvText x={94} y={417} anchor="end" size="sm">
        new
      </OvText>
      <OvChip x={104} y={400} w={100} h={26} text="driver 2" tone={DRIVER_TONE} mono />
      <OvChip x={214} y={400} w={100} h={26} text="worker 3" tone={WORKER_TONE} mono />
      <OvText x={422} y={417} anchor="end" size="sm">
        old, removed
      </OvText>
      <g className="ov-gone">
        <OvChip x={432} y={400} w={100} h={26} text="driver 0" tone={DRIVER_TONE} mono />
        <OvChip x={542} y={400} w={100} h={26} text="worker 1" tone={WORKER_TONE} mono />
      </g>

      <OvArrow from={[560, 308]} to={[537, 398]} label="remove old" tone="t1" labelAt={0.4} labelDx={40} />
      <OvArrow from={[500, 308]} to={[209, 398]} label="create new" tone="t1" labelAt={0.4} labelDy={-6} />
      <OvArrow from={[110, 308]} to={[160, 398]} label="late remove" tone="bad" dashed labelAt={0.4} labelDx={50} labelDy={4} />

      <OvProblem x={116} y={450} text="wakes up late, removes the new driver" />
    </Overview>
  )
}
