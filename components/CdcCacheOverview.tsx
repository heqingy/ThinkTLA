import { Overview, OvArrow, OvChip, OvGroup, OvItem, OvPanel, OvProblem, OvStore, OvTable } from './Overview.tsx'

// The system at a glance for "A cache fed by change data capture". Colors match the lanes widget:
// writer t1, storage engine t2, CDC t3, poller t4. Static on purpose.
// The snapshot is mid-flight: both writes are in the binlog, write 1 is committed,
// and the cache holds version 1. Nothing here is a bug yet.

export function CdcCacheOverview() {
  return (
    <Overview
      label="A writer appends write 1 and write 2 to the binlog. The storage engine commits binlog entries to the table, which holds version 1 of the key. CDC reads the binlog and a poller reads the table, and both feed one cache, which holds version 1. Which path can get ahead?"
      caption="A writer’s changes reach one cache by two paths, CDC and a poller. Each path reads from a different place. Here both writes are in the binlog, but only write 1 is committed to the table."
      viewBox="0 0 690 318"
      minWidth={580}
      legend={[
        { tone: 't1', text: 'Writer' },
        { tone: 't2', text: 'Storage engine' },
        { tone: 't3', text: 'CDC' },
        { tone: 't4', text: 'Poller' },
        { tone: 'bad', text: 'Problem' },
      ]}
    >
      <OvPanel x={12} y={92} w={136} h={104} title="Writer" tone="t1" />
      <OvItem x={24} y={128} w={112} text="write 1" n={1} tone="t1" mono />
      <OvItem x={24} y={160} w={112} text="write 2" n={2} tone="t1" mono />

      <OvGroup x={180} y={44} w={300} h={262} label="Database" />
      <OvStore x={198} y={72} w={168} h={100} title="Binlog" tone="t1">
        <OvChip x={210} y={124} w={70} h={26} text="write 1" tone="t1" mono />
        <OvChip x={284} y={124} w={70} h={26} text="write 2" tone="t1" mono />
      </OvStore>
      <OvStore x={198} y={198} w={168} h={100} title="Table" tone="t2">
        <OvTable
          x={218}
          y={238}
          cols={[
            { label: 'key', w: 56 },
            { label: 'version', w: 72 },
          ]}
          rows={[['k', '1']]}
        />
      </OvStore>

      <OvStore x={530} y={98} w={148} h={108} title="Cache" tone="t3">
        <OvTable
          x={546}
          y={140}
          cols={[
            { label: 'key', w: 48 },
            { label: 'version', w: 68 },
          ]}
          rows={[['k', '1']]}
        />
      </OvStore>

      <OvArrow from={[148, 144]} to={[198, 126]} label="append" tone="t1" labelDy={-12} />
      <OvArrow from={[282, 174]} to={[282, 198]} label="commit" tone="t2" labelDx={36} labelDy={6} />
      <OvArrow from={[366, 112]} to={[530, 136]} label="CDC push" tone="t3" labelAt={0.4} labelDy={-10} />
      <OvArrow from={[366, 244]} to={[530, 180]} label="poll" tone="t4" labelDy={18} />

      <OvProblem x={190} y={22} text="Which path can get ahead?" />
    </Overview>
  )
}
