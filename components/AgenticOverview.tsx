import { Overview, OvArrow, OvChip, OvItem, OvPanel, OvProblem, OvStep, OvText, type Tone } from './Overview.tsx'

// The system at a glance for "Agentic development with TLA+": seven artifacts
// in a loop. The top row goes from words to two specs: the TLA+ spec (checked by
// TLC, reviewed by a person) and the implementation spec (what the code needs).
// The bottom row comes back from code to evidence. Findings flow back to the
// context, and the person reviews the design and the spec and decides scope and
// disagreements. Static on purpose.

const TOP = 34
const H = 150
const BOT = 344
// Top row: four narrower cards. Bottom row: three wider ones.
const TW = 175
const TX = [20, 215, 410, 605]
const BW = 220
const BX = [40, 300, 560]

type Item = string | [string, Tone]
type Card = { n: number; x: number; y: number; w: number; title: string; tone: Tone; items?: Item[]; chips?: [string, Tone][]; foot?: string }

const CARDS: Card[] = [
  { n: 1, x: TX[0], y: TOP, w: TW, title: 'Context', tone: 'ink', items: ['decisions, constraints', 'interfaces', 'open questions'] },
  { n: 2, x: TX[1], y: TOP, w: TW, title: 'Design', tone: 'ink', items: ['what changes, per part', 'requirements', ['animated for people', 't1']] },
  { n: 3, x: TX[2], y: TOP, w: TW, title: 'TLA+ spec', tone: 't1', items: ['WireTransferFixed.tla', 'checked by TLC', ['reviewed by you', 'warn']] },
  { n: 4, x: TX[3], y: TOP, w: TW, title: 'Implementation spec', tone: 'ink', items: ['API, storage', 'atomic steps', 'action → code map'] },
  {
    n: 5,
    x: BX[2],
    y: BOT,
    w: BW,
    title: 'Implementations + tests',
    tone: 'ink',
    chips: [
      ['Python · SQLite · JSON', 't2'],
      ['Go · text ledger · JSON', 't3'],
      ['Rust · SQLite · protobuf', 't4'],
    ],
    foot: 'one is enough in practice',
  },
  { n: 6, x: BX[1], y: BOT, w: BW, title: 'Review + trace checks', tone: 'ink', items: ['a second model reviews', 'TLC checks recorded runs', 'findings cite the code'] },
  { n: 7, x: BX[0], y: BOT, w: BW, title: 'Runtime checks', tone: 'ink', items: ['no balance below 0', 'Alice + Bob + in flight = 2', 'alerts, not proofs'] },
]

function CardView({ c }: { c: Card }) {
  return (
    <g>
      <OvPanel x={c.x} y={c.y} w={c.w} h={H} title={c.title} tone={c.tone} />
      <OvStep x={c.x + 4} y={c.y + 4} n={c.n} tone={c.tone === 'ink' ? 'ink' : c.tone} />
      {c.items?.map((it, i) => {
        const [text, tone] = typeof it === 'string' ? [it, c.tone] : it
        return <OvItem key={text} x={c.x + 12} y={c.y + 40 + i * 32} w={c.w - 24} text={text} tone={tone} />
      })}
      {c.chips?.map(([t, tone], i) => (
        <OvChip key={t} x={c.x + 14} y={c.y + 40 + i * 28} w={c.w - 28} text={t} tone={tone} mono />
      ))}
      {c.foot && (
        <OvText x={c.x + c.w / 2} y={c.y + H - 14} size="sm">
          {c.foot}
        </OvText>
      )}
    </g>
  )
}

export function AgenticOverview() {
  const midTop = TOP + H / 2
  const midBot = BOT + H / 2
  const box = { x: 290, y: 214, w: 210, h: 100 }
  return (
    <Overview
      label="Seven artifacts in a loop. Top row, from words to two specs: 1, context: decisions, constraints, interfaces, open questions; 2, the design: what changes per part, the requirements, and an animation so people can follow it; 3, the TLA+ spec, WireTransferFixed.tla, checked by TLC and reviewed by you; 4, the implementation spec: the API and storage, the atomic steps, and a map from each spec action to code. Bottom row, from code back to evidence: 5, implementations and their tests: Python with SQLite and JSON, Go with a text ledger and JSON, Rust with SQLite and protobuf; one is enough in practice; 6, review and trace checks: a second model reviews, TLC checks recorded runs, findings cite the code; 7, runtime checks: no balance below zero, Alice plus Bob plus money in flight equals 2, alerts but not proofs. Findings go back to the context. You review the design and the TLA+ spec, decide scope and exclusions, and resolve disagreements. The question on the implementations: is check-and-withdraw still one step? The example: Alice has 2, Bob has 0, and two transfers run at once."
      viewBox="0 0 800 550"
      minWidth={640}
      legend={[
        { tone: 'ink', text: 'artifacts, in order' },
        { tone: 'warn', text: 'you review and decide', dashed: true },
        { tone: 'muted', text: 'findings go back', dashed: true },
        { tone: 'bad', text: 'the question' },
      ]}
      caption="Each pass leaves an artifact the next one uses. The TLA+ spec sits in the middle: written from the context, reviewed by you, checked by TLC, then used to check the code."
    >
      {CARDS.map((c) => (
        <CardView key={c.n} c={c} />
      ))}

      {/* Top row left to right, down the right side, bottom row right to left. */}
      {TX.slice(0, 3).map((x) => (
        <OvArrow key={x} from={[x + TW, midTop]} to={[x + TW + 18, midTop]} />
      ))}
      <OvArrow from={[TX[3] + TW / 2, TOP + H]} to={[TX[3] + TW / 2, BOT - 2]} />
      <OvArrow from={[BX[2], midBot]} to={[BX[1] + BW + 2, midBot]} />
      <OvArrow from={[BX[1], midBot]} to={[BX[0] + BW + 2, midBot]} />

      {/* Findings, from the evidence back to the start. */}
      <OvArrow from={[BX[0] + 30, BOT]} to={[BX[0] + 30, TOP + H + 2]} tone="muted" dashed label="findings" labelDx={34} labelDy={4} />

      {/* The person, in the middle of the loop: reviews the design and the TLA+ spec. */}
      <OvPanel x={box.x} y={box.y} w={box.w} h={box.h} title="You decide" tone="warn" />
      <OvChip x={box.x + 10} y={box.y + 34} w={box.w - 20} text="review the design and the spec" tone="warn" />
      <OvChip x={box.x + 10} y={box.y + 64} w={118} text="scope, exclusions" tone="warn" />
      <OvChip x={box.x + 134} y={box.y + 64} w={66} text="disputes" tone="warn" />
      <OvArrow from={[box.x, box.y + 18]} to={[TX[0] + TW - 20, TOP + H + 2]} tone="warn" dashed />
      <OvArrow from={[TX[1] + 110, box.y]} to={[TX[1] + 110, TOP + H + 2]} tone="warn" dashed />
      <OvArrow from={[TX[2] + 60, box.y]} to={[TX[2] + 60, TOP + H + 2]} tone="warn" dashed />
      <OvArrow from={[BX[1] + BW / 2, box.y + box.h]} to={[BX[1] + BW / 2, BOT - 2]} tone="warn" dashed />

      <OvProblem x={TX[3] + TW / 2 - 16} y={TOP + H + (BOT - TOP - H) / 2} anchor="end" text={'is check-and-withdraw\nstill one step?'} />

      <OvText x={400} y={BOT + H + 30} tone="ink" size="md">
        The example: Alice has 2, Bob has 0, and two transfers run at once.
      </OvText>
    </Overview>
  )
}
