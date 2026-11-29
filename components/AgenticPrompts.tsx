'use client'

import { useState } from 'react'
import { FINDINGS, REVIEW_FINDING, reviewSection, TOOLS_FINDING, VARIANTS, type VariantId } from '../lib/agentic.ts'
import { FileLink, Loading, useAgentic } from './agentic-ui.tsx'
import { Code } from './Code.tsx'
import { Button, Lab, Segmented } from './ui.tsx'

// The prompts: the reusable templates, and where one exists, the
// prompt exactly as it was sent. Also the review findings, each with the
// action, the code location, the reproducer, and the decision.

type Stage = 'context' | 'design' | 'animation' | 'contract' | 'implementation' | 'checks' | 'review'
type Round = 'first' | 'fix' | 'fix2' | 'core' | 'corefix' | 'corefix2'

const ROUNDS: { value: Round; label: string; suffix: string }[] = [
  { value: 'first', label: 'First build', suffix: '' },
  { value: 'fix', label: 'After review', suffix: '-fix' },
  { value: 'fix2', label: 'After review round 2', suffix: '-fix2' },
  { value: 'core', label: 'Core refactor', suffix: '-core' },
  { value: 'corefix', label: 'After the core review', suffix: '-core-fix' },
  { value: 'corefix2', label: 'After the core review, round 2', suffix: '-core-fix2' },
]

const STAGES: { value: Stage; label: string; template: string }[] = [
  { value: 'context', label: 'Context', template: 'prompts/templates/1-context.md' },
  { value: 'design', label: 'Design', template: 'prompts/templates/2-design.md' },
  { value: 'animation', label: 'Animation', template: 'prompts/templates/2-animation.md' },
  { value: 'contract', label: 'Contract', template: 'prompts/templates/3-contract.md' },
  { value: 'implementation', label: 'Build', template: 'prompts/templates/4-implementation.md' },
  { value: 'checks', label: 'Checks', template: 'prompts/templates/5-checks.md' },
  { value: 'review', label: 'Review', template: 'prompts/templates/6-review.md' },
]

export function AgenticPrompts() {
  const data = useAgentic()
  const [stage, setStage] = useState<Stage>('implementation')
  const [view, setView] = useState<'template' | 'sent'>('template')
  const [build, setBuild] = useState<VariantId>('python-sqlite-json')
  const [round, setRound] = useState<Round>('first')
  const [copied, setCopied] = useState(false)
  const st = STAGES.find((s) => s.value === stage)!
  // The rounds this build has a prompt for.
  const rounds = ROUNDS.filter((r) => !data || data.files[`prompts/as-sent/${build}${r.suffix}.md`])
  const shownRound = rounds.some((r) => r.value === round) ? round : 'first'
  const sentFile =
    stage === 'implementation'
      ? `prompts/as-sent/${build}${ROUNDS.find((r) => r.value === shownRound)!.suffix}.md`
      : stage === 'animation'
        ? 'prompts/as-sent/animation-revisions.md'
        : null
  const sentText = sentFile ? data?.files[sentFile] : undefined
  const text = view === 'template' ? data?.files[st.template] : sentText
  const file = view === 'template' ? st.template : sentFile

  const copy = async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Lab className="ag-prompts" title="The prompts: the templates, and the ones actually sent">
      <div className="ag-row">
        <Segmented label="Prompt for" value={stage} onChange={setStage} options={STAGES.map((s) => ({ value: s.value, label: s.label }))} />
        <Segmented
          label="Version"
          value={view}
          onChange={setView}
          options={[
            { value: 'template', label: 'Template' },
            { value: 'sent', label: 'As sent' },
          ]}
        />
      </div>
      {view === 'sent' && stage === 'implementation' && (
        <div className="ag-row">
          <Segmented label="Build" value={build} onChange={setBuild} options={VARIANTS.map((v) => ({ value: v.id, label: `${v.short} → ${v.model}` }))} />
          <Segmented label="Round" value={shownRound} onChange={setRound} options={rounds.map((r) => ({ value: r.value, label: r.label }))} />
        </div>
      )}
      {!data ? (
        <Loading />
      ) : text ? (
        <>
          <div className="ag-prompt-bar">
            {file ? <FileLink file={file} /> : <span className="ag-loc">the chapter’s animation, in order</span>}
            <Button onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <div className="ag-prompt-text" tabIndex={0}>
            <Code code={text} lang="markdown" />
          </div>
        </>
      ) : (
        <p className="ag-none">
          {stage === 'review' ? (
            <>
              No as-sent prompt is saved for the review. It ran in rounds, and each round’s findings are in{' '}
              <FileLink file="reviews/tools.md" folder>reviews/</FileLink>.
            </>
          ) : (
            <>No as-sent prompt for the {stage}. It was written as part of the example’s foundation, not from one prompt. Use the template.</>
          )}
        </p>
      )}
    </Lab>
  )
}

/** The findings: the independent review's, read from its file, then the build agents' own. */
export function AgenticFindings() {
  const data = useAgentic()
  if (!data) return <Loading />
  const g = reviewSection(data.files[REVIEW_FINDING.file], REVIEW_FINDING.marker)
  const t = reviewSection(data.files[TOOLS_FINDING.file], TOOLS_FINDING.marker)
  const lineOf = (file: string, find?: string) => {
    if (!find) return undefined
    const i = (data.files[file] ?? '').split('\n').findIndex((l) => l.includes(find))
    return i < 0 ? undefined : i + 1
  }
  return (
    <div className="ag-findings">
      {g ? (
        <article className="ag-finding is-main">
          <h4>
            <span className="ag-sev">{g.severity}</span> {cap(g.title)}
          </h4>
          <dl>
            <dt>Found by</dt>
            <dd>{REVIEW_FINDING.by}, under real concurrency, with no gate</dd>
            <dt>Action</dt>
            <dd>{inline(g.action ?? '')}</dd>
            <dt>Where</dt>
            <dd>
              {inline(g.locations ?? '')}, at review time (
              <FileLink file={REVIEW_FINDING.file} line={g.line}>
                the review
              </FileLink>
              )
            </dd>
            <dt>Reproducer</dt>
            <dd>
              <code className="ag-cmd">{g.commands[0]}</code>
              {g.observed && (
                <>
                  <span className="ag-obs-k">One response it got:</span>
                  <code className="ag-cmd">{g.observed}</code>
                </>
              )}
            </dd>
            <dt>Decision</dt>
            <dd>
              {REVIEW_FINDING.decision}
              {g.resolved && (
                <>
                  {' '}
                  <FileLink file={REVIEW_FINDING.file} line={g.resolved.line}>
                    Round 2 of the review
                  </FileLink>{' '}
                  checked the fix and marked it resolved.
                </>
              )}
            </dd>
          </dl>
        </article>
      ) : (
        <article className="ag-finding is-slot">
          <h4>The independent review</h4>
          <p>
            Its findings land in <FileLink file="reviews/README.md" folder>reviews/</FileLink>.
          </p>
        </article>
      )}
      {t && (
        <p className="ag-also">
          The reviewer checks the checks too. Its blocker for the tools:{' '}
          <FileLink file={TOOLS_FINDING.file} line={t.line}>
            {t.title}
          </FileLink>
          . A run with no events, or only the first few, looked like a passing run. Now a run must have all six events, in order,
          ending in the state the build reports.
        </p>
      )}
      {FINDINGS.map((f) => (
        <article key={f.title} className="ag-finding">
          <h4>{f.title}</h4>
          <dl>
            <dt>Found by</dt>
            <dd>{f.by}</dd>
            <dt>Action</dt>
            <dd>{f.action}</dd>
            <dt>Where</dt>
            <dd>
              <FileLink file={f.where.file} line={lineOf(f.where.file, f.where.find)}>
                {f.where.label}
              </FileLink>
            </dd>
            <dt>Reproducer</dt>
            <dd>{inline(f.reproducer)}</dd>
            <dt>Decision</dt>
            <dd>{f.decision}</dd>
          </dl>
        </article>
      ))}
    </div>
  )
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function inline(text: string) {
  return text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))
}
