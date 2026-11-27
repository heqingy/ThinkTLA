import { Overview, OvArrow, OvChip, OvItem, OvPanel, OvProblem, OvStore, OvTable, OvVm } from './Overview.tsx'
import { isTransitional, STATUS_TONE } from './stuck-status.ts'

// The system at a glance for the stuck-transition chapter: the controller's
// four steps, the record it writes (status and work item, two columns), and
// the machines it drives. Status colors match the state-machine widget.

const STEPS = ['set status to Starting', 'record the work item', 'start the machines', 'set Running, clear work']

const VMS: [string, string][] = [
  ['vm-1', 'Running'],
  ['vm-2', 'Starting'],
  ['vm-3', 'Stopped'],
  ['vm-4', 'Stopping'],
]

export function StuckTransitionOverview() {
  return (
    <Overview
      label="A controller with four steps: set the status to Starting, record the work item, start the machines, then set the status to Running and clear the work item. Steps 1, 2 and 4 write the database record, which has two columns, status and work item; right now they hold Starting and start. Step 3 starts machines in the pool, which are Running, Starting, Stopped and Stopping. A marker asks what survives in the record when a crash lands between two writes."
      caption={
        <>
          A controller drives a pool of machines and records each step in one database record. Sometimes the
          controller crashes between two writes. A status with the circling mark is transitional: the
          controller is on its way to a stable one.
        </>
      }
      viewBox="0 0 720 250"
      minWidth={600}
      legend={[
        { tone: 'ink', text: 'the steps, numbered' },
        { tone: 'bad', text: 'what goes wrong' },
        { tone: 'ink', text: 'outside the controller', dashed: true },
      ]}
    >
      <OvPanel x={12} y={34} w={192} h={176} title="Machine pool" dashed />
      {VMS.map(([name, status], i) => (
        <OvVm
          key={name}
          x={22 + (i % 2) * 90}
          y={68 + Math.floor(i / 2) * 64}
          name={name}
          state={status}
          tone={STATUS_TONE[status]}
          busy={isTransitional(status)}
        />
      ))}

      <OvPanel x={250} y={14} w={228} h={212} title="Controller" tone="t1" />
      {STEPS.map((s, i) => (
        <OvItem key={s} x={262} y={50 + i * 32} w={204} text={s} n={i + 1} tone="t1" />
      ))}
      <OvChip x={289} y={186} w={150} text="can crash and restart" tone="bad" />

      <OvStore x={520} y={30} w={188} h={122} title="Database">
        <OvTable
          x={530}
          y={74}
          cols={[
            { label: 'status', w: 100 },
            { label: 'work item', w: 68 },
          ]}
          rows={[[{ text: 'Starting', tone: STATUS_TONE.Starting, busy: true }, 'start']]}
        />
      </OvStore>

      <OvArrow from={[466, 63]} to={[520, 82]} />
      <OvArrow from={[466, 95]} to={[520, 106]} />
      <OvArrow from={[466, 159]} to={[520, 130]} />
      <OvArrow from={[262, 127]} to={[204, 122]} />

      <OvProblem x={530} y={192} text={'What survives a crash\nbetween these writes?'} />
    </Overview>
  )
}
