import { Overview, OvArrow, OvChip, OvItem, OvPanel, OvStep, OvText, type Tone } from './Overview.tsx'

// The workflow at a glance: seven stages, each with the artifact it leaves and
// the gate that decides whether the next stage may use it. People decide at
// the gates; findings go back to the context and the contract. Static on
// purpose; the toy example's version, with real files, is AgenticToyFlow.

type Item = string | [string, Tone]
type Card = { n: number; x: number; y: number; w: number; title: string; tone: Tone; items: Item[]; gate: string }

const TOP = 40
const H = 170
const BOT = 380
const TW = 180
const TX = [20, 220, 420, 620]
const BW = 230
const BX = [40, 295, 550]

const CARDS: Card[] = [
  { n: 1, x: TX[0], y: TOP, w: TW, title: 'Context', tone: 'ink', items: ['decisions, constraints', 'interfaces, sources', 'open questions'], gate: 'gate: nothing missing' },
  { n: 2, x: TX[1], y: TOP, w: TW, title: 'Design', tone: 'ink', items: ['what changes, per part', 'scope and exclusions', 'animated for people'], gate: 'gate: people review' },
  { n: 3, x: TX[2], y: TOP, w: TW, title: 'Contract', tone: 't1', items: [['behavior spec (TLA+)', 't1'], 'implementation spec', ['model-checked', 't1']], gate: 'gate: TLC, owner approves' },
  { n: 4, x: TX[3], y: TOP, w: TW, title: 'Build', tone: 'ink', items: ['core state machine', 'adapters for I/O', 'action → code map'], gate: 'gate: structure check' },
  { n: 5, x: BX[2], y: BOT, w: BW, title: 'Generated checks', tone: 'ink', items: ['step and refusal tests', 'forced overlaps', 'trace and runtime checks'], gate: 'gate: all pass, seeded bugs caught' },
  { n: 6, x: BX[1], y: BOT, w: BW, title: 'Independent review', tone: 'ink', items: ['a different model', 'each finding has a repro', 'rounds until converged'], gate: 'gate: no open finding' },
  { n: 7, x: BX[0], y: BOT, w: BW, title: 'PR and evidence', tone: 'ink', items: ['one reviewable PR', 'the evidence report', ['rollout stays with people', 'warn']], gate: 'gate: a person approves' },
]

function CardView({ c }: { c: Card }) {
  return (
    <g>
      <OvPanel x={c.x} y={c.y} w={c.w} h={H} title={c.title} tone={c.tone} />
      <OvStep x={c.x + 4} y={c.y + 4} n={c.n} tone={c.tone} />
      {c.items.map((it, i) => {
        const [text, tone] = typeof it === 'string' ? [it, c.tone] : it
        return <OvItem key={text} x={c.x + 12} y={c.y + 40 + i * 32} w={c.w - 24} text={text} tone={tone} />
      })}
      <OvText x={c.x + c.w / 2} y={c.y + H - 14} size="sm" tone="warn">
        {c.gate}
      </OvText>
    </g>
  )
}

export function AgenticWorkflow() {
  const midTop = TOP + H / 2
  const midBot = BOT + H / 2
  const box = { x: 300, y: 245, w: 220, h: 100 }
  return (
    <Overview
      label="The workflow in seven stages, each with its artifact and its gate. Top row: 1, context: decisions, constraints, interfaces, sources and open questions; the gate is that nothing essential is missing. 2, design: what changes per part, scope and exclusions, and an animation for people; people review it. 3, the contract: a behavior spec in TLA+ that a model checker checks, and an implementation spec; TLC passes and the owner approves both. 4, build: a core state machine, adapters for I/O, and a map from each spec action to code; the structure check passes. Bottom row: 5, generated checks: step and refusal tests, forced overlaps, trace and runtime checks; all pass and every seeded bug is caught. 6, independent review by a different model, where each finding has a reproducer, in rounds until it converges; no finding is open. 7, one reviewable PR with its evidence report; a person approves, and rollout stays with people. In the middle, people decide the design, the contract, disputes, and the PR. Findings and corrections go back to the context and the contract."
      viewBox="0 0 820 615"
      minWidth={660}
      legend={[
        { tone: 'ink', text: 'stages, in order' },
        { tone: 't1', text: 'the contract' },
        { tone: 'warn', text: 'people decide', dashed: true },
        { tone: 'muted', text: 'findings go back', dashed: true },
      ]}
      caption="Each stage leaves an artifact the next one reads, and a gate decides whether it may. Under each card is its gate."
    >
      {CARDS.map((c) => (
        <CardView key={c.n} c={c} />
      ))}

      {TX.slice(0, 3).map((x) => (
        <OvArrow key={x} from={[x + TW, midTop]} to={[x + TW + 18, midTop]} />
      ))}
      <OvArrow from={[TX[3] + TW / 2, TOP + H]} to={[TX[3] + TW / 2, BOT - 2]} />
      <OvArrow from={[BX[2], midBot]} to={[BX[1] + BW + 2, midBot]} />
      <OvArrow from={[BX[1], midBot]} to={[BX[0] + BW + 2, midBot]} />

      <OvArrow from={[BX[0] + 24, BOT]} to={[BX[0] + 24, TOP + H + 2]} tone="muted" dashed label="findings" labelDx={34} labelDy={4} />

      <OvPanel x={box.x} y={box.y} w={box.w} h={box.h} title="People decide" tone="warn" />
      <OvChip x={box.x + 10} y={box.y + 34} w={97} text="the design" tone="warn" />
      <OvChip x={box.x + 113} y={box.y + 34} w={97} text="the contract" tone="warn" />
      <OvChip x={box.x + 10} y={box.y + 64} w={97} text="disputes" tone="warn" />
      <OvChip x={box.x + 113} y={box.y + 64} w={97} text="the PR" tone="warn" />
      <OvArrow from={[box.x + 40, box.y]} to={[box.x + 40, TOP + H + 2]} tone="warn" dashed />
      <OvArrow from={[box.x + 170, box.y]} to={[box.x + 170, TOP + H + 2]} tone="warn" dashed />
      <OvArrow from={[box.x + 130, box.y + box.h]} to={[box.x + 130, BOT - 2]} tone="warn" dashed />
      <OvArrow from={[box.x, box.y + box.h - 14]} to={[BX[0] + BW - 30, BOT - 2]} tone="warn" dashed />

      <OvChip x={40} y={BOT + H + 22} w={740} h={24} text="Every prompt, finding and correction is kept with the evidence" tone="muted" />
    </Overview>
  )
}
