import { Overview, OvArrow, OvChip, OvItem, OvPanel, OvProblem, OvText, type Tone } from './Overview.tsx'

// The puzzle at a glance: five islanders, three with blue eyes. Each sees the others' eyes but
// never their own. A visitor says one sentence to everyone. Then the nights pass. The marker asks
// what happens; the answer is the chapter's.

const EYES: [number, 'blue' | 'brown'][] = [
  [1, 'blue'],
  [2, 'brown'],
  [3, 'blue'],
  [4, 'blue'],
  [5, 'brown'],
]

const TONE: Record<'blue' | 'brown', Tone> = { blue: 't4', brown: 'warn' }

export function IslandersOverview() {
  return (
    <Overview
      label="Five islanders: 1, 3 and 4 have blue eyes, 2 and 5 have brown. Each sees everyone else's eyes but not their own, and nobody talks about eye color. Anyone who learns they have blue eyes must leave that night. A visitor tells everyone at once: at least one of you has blue eyes. Then night 1, night 2, night 3 and so on pass. The question: what happens, and when?"
      viewBox="0 0 720 300"
      minWidth={560}
      legend={[
        { tone: 't4', text: 'blue eyes' },
        { tone: 'warn', text: 'brown eyes' },
        { tone: 'bad', text: 'the question' },
      ]}
      caption="Everyone is a perfect logician, and everyone knows that everyone is. Each islander sees the others' eyes, never their own. The visitor's sentence is something every islander can already see for themselves."
    >
      <OvPanel x={16} y={20} w={250} h={240} title="The island" />
      {EYES.map(([p, c], i) => (
        <OvChip key={p} x={34} y={56 + i * 34} w={214} h={26} text={`islander ${p}: ${c} eyes`} tone={TONE[c]} />
      ))}
      <OvText x={141} y={244}>
        sees the others, never their own
      </OvText>

      <OvPanel x={296} y={20} w={190} h={110} title="A visitor, to everyone" tone="ink" />
      <OvItem x={308} y={56} w={166} h={60} text="" />
      <OvText x={391} y={81} tone="ink" size="md">
        “At least one of you
      </OvText>
      <OvText x={391} y={101} tone="ink" size="md">
        has blue eyes.”
      </OvText>

      <OvPanel x={516} y={20} w={190} h={240} title="Then, each night" />
      {['night 1: ?', 'night 2: ?', 'night 3: ?', 'night 4: ?'].map((t, i) => (
        <OvItem key={t} x={528} y={56 + i * 36} w={166} text={t} />
      ))}
      <OvText x={611} y={218}>
        whoever knows they have
      </OvText>
      <OvText x={611} y={234}>
        blue eyes leaves that night
      </OvText>

      <OvArrow from={[266, 140]} to={[296, 100]} />
      <OvArrow from={[486, 75]} to={[516, 75]} />
      <OvProblem x={312} y={186} text={'who leaves,\nand on which night?'} />
    </Overview>
  )
}
