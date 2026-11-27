import { Overview, OvArrow, OvItem, OvPanel, OvProblem, OvStore, OvTable } from './Overview.tsx'

// The system at a glance for the wire-transfer chapter: two accounts, two
// concurrent transfers, and the one place where the bug happens.
// Each transfer runs the same numbered steps in its own color: 1 check, 2 withdraw,
// 3 deposit. The two transfers' numbers are separate, so 1 does not mean "first" for both.
// Each step's arrow starts at the step: dashed reads the balance, solid changes it.

const STEPS = ['check balance', 'withdraw from Alice', 'deposit into Bob']

function Transfer({ x, n, tone }: { x: number; n: 1 | 2; tone: 't1' | 't2' }) {
  return (
    <>
      <OvPanel x={x} y={30} w={212} h={142} title={`Transfer ${n}`} tone={tone} />
      {STEPS.map((s, i) => (
        <OvItem key={s} x={x + 12} y={66 + i * 32} w={188} text={s} n={i + 1} tone={tone} />
      ))}
    </>
  )
}

function Account({ y, name, balance }: { y: number; name: string; balance: number }) {
  return (
    <OvStore x={290} y={y} w={140} h={110} title={name}>
      <OvTable x={310} y={y + 44} cols={[{ label: 'balance', w: 100 }]} rows={[[String(balance)]]} />
    </OvStore>
  )
}

export function WireTransferOverview() {
  return (
    <Overview
      label="Two transfers, each with three steps: check Alice's balance, withdraw from Alice, deposit into Bob. Alice's balance is 2 and Bob's is 0. What can go wrong when the two transfers overlap is the question this chapter answers."
      viewBox="0 0 720 300"
      minWidth={580}
      legend={[
        { tone: 't1', text: 'transfer 1' },
        { tone: 't2', text: 'transfer 2' },
        { tone: 'ink', text: 'reads the balance', dashed: true },
        { tone: 'bad', text: 'the bug' },
      ]}
      caption="Two transfers move money from Alice to Bob, and each one checks, withdraws, then deposits. Look at what happens when the two overlap."
    >
      <Transfer x={12} n={1} tone="t1" />
      <Transfer x={496} n={2} tone="t2" />

      <Account y={12} name="Alice" balance={2} />
      <Account y={180} name="Bob" balance={0} />

      {/* Transfer 1, from the right edge of each step. */}
      <OvArrow from={[212, 79]} to={[290, 58]} tone="t1" dashed />
      <OvArrow from={[212, 111]} to={[290, 98]} tone="t1" />
      <OvArrow from={[212, 143]} to={[290, 232]} tone="t1" />
      {/* Transfer 2, from the left edge of each step. */}
      <OvArrow from={[508, 79]} to={[430, 58]} tone="t2" dashed />
      <OvArrow from={[508, 111]} to={[430, 98]} tone="t2" />
      <OvArrow from={[508, 143]} to={[430, 232]} tone="t2" />

      <OvProblem x={360} y={136} text="what if they overlap?" anchor="middle" />
    </Overview>
  )
}
