'use client'

import { useState } from 'react'
import { ANIMATION_PROMPTS, findRange, resolveCode, REVISION_FIT, STOPS, VARIANTS, type Pane, type VariantId } from '../lib/agentic.ts'
import { CodeRef, Excerpt, FileLink, Loading, useAgentic } from './agentic-ui.tsx'
import { RaceAnimation, type Revision } from './RaceAnimation.tsx'
import { Lab, Segmented } from './ui.tsx'

// One requirement, followed through every artifact: context.md, design.md, the
// TLA+ spec, the contract (architecture.md and the build's mapping.json), and
// the code of each build. On a wide screen the artifact and the code sit side
// by side; on a phone, one pane at a time. A second mode shows the design's
// animation, revision by revision, with the prompt that made each one.

const PANES: { value: Exclude<Pane, 'code'>; label: string }[] = [
  { value: 'context', label: 'Context' },
  { value: 'design', label: 'Design' },
  { value: 'spec', label: 'TLA+ spec' },
  { value: 'contract', label: 'Contract' },
]

type Mode = 'walk' | 'revisions'

export function AgenticJourney() {
  const data = useAgentic()
  const [mode, setMode] = useState<Mode>('walk')
  const [stopId, setStopId] = useState(STOPS[0].id)
  const [left, setLeft] = useState<Exclude<Pane, 'code'>>('spec')
  const [showCode, setShowCode] = useState(false)
  const [build, setBuild] = useState<VariantId>('python-sqlite-json')
  const [rev, setRev] = useState<Revision>(1)
  const stop = STOPS.find((s) => s.id === stopId)!

  const leftAnchor = stop.at[left]
  const leftText = data?.files[leftAnchor.file]
  const leftRange = findRange(leftText, leftAnchor)
  const code = data ? resolveCode(data, build, stop.code[build]) : null
  const codeText = code ? data?.files[code.file] : undefined
  const mapped = stop.mappingAction ? data?.mappings[build]?.core?.[stop.mappingAction] : undefined

  return (
    <Lab className="ag-journey" title="One requirement, from the context to the code">
      <div className="ag-row">
        <Segmented
          label="Show"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'walk', label: 'Follow a requirement' },
            { value: 'revisions', label: 'Refine the animation' },
          ]}
        />
      </div>

      {mode === 'walk' ? (
        <>
          <div className="ag-stops" role="radiogroup" aria-label="Requirement">
            {STOPS.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={s.id === stopId} className="ag-stop" onClick={() => setStopId(s.id)}>
                {s.title}
              </button>
            ))}
          </div>
          <p className="ag-says">{stop.says}</p>
          <div className="ag-tabs" role="tablist" aria-label="Artifact">
            {PANES.map((p, i) => (
              <button
                key={p.value}
                type="button"
                role="tab"
                aria-selected={!showCode && left === p.value}
                className="ag-tab"
                onClick={() => {
                  setLeft(p.value)
                  setShowCode(false)
                }}
              >
                <span className="ag-tab-n">{i + 1}</span>
                {p.label}
              </button>
            ))}
            <button type="button" role="tab" aria-selected={showCode} className="ag-tab is-code-tab" onClick={() => setShowCode(true)}>
              <span className="ag-tab-n">5</span>
              Code
            </button>
            <span className="ag-wide-hint">Full screen shows the artifact and the code side by side.</span>
          </div>
          {!data ? (
            <Loading />
          ) : (
            <div className={`ag-panes ${showCode ? 'is-code' : ''}`}>
              <div className="ag-pane ag-pane-left">
                {leftText && leftRange ? <Excerpt file={leftAnchor.file} text={leftText} range={leftRange} /> : <p>Missing.</p>}
              </div>
              <div className="ag-pane ag-pane-code">
                <div className="ag-builds">
                  <Segmented
                    label="Build"
                    value={build}
                    onChange={setBuild}
                    options={VARIANTS.map((v) => ({ value: v.id, label: v.short }))}
                  />
                </div>
                {mapped && (
                  <p className="ag-mapped">
                    <span className="ag-mapped-k">mapping.json, core:</span> <code>{stop.mappingAction}</code> →{' '}
                    <CodeRef file={mapped.file} path={`variants/${build}/${mapped.file}`} line={mapped.line} name={mapped.function} />
                  </p>
                )}
                {code && codeText ? <Excerpt file={code.file} text={codeText} range={code.range} pad={0} /> : <p>Missing.</p>}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="ag-revs">
          <Segmented
            label="Revision"
            value={rev}
            onChange={setRev}
            options={[
              { value: 1, label: '1. First version' },
              { value: 2, label: '2. After prompt 1' },
              { value: 3, label: '3. After prompt 2' },
            ]}
          />
          <div className="ag-prompt">
            {rev === 1 ? (
              <p>
                <span className="ag-prompt-k">No prompt yet.</span> Built from the key behavior in{' '}
                <FileLink file="design.md">design.md</FileLink>, with the spec’s steps from the wire-transfer chapter.
              </p>
            ) : (
              <p>
                <span className="ag-prompt-k">Prompt {rev - 1}, as sent:</span> <q>{ANIMATION_PROMPTS[rev - 2]}</q>
              </p>
            )}
            <p className="ag-fit">
              Played to the end: {REVISION_FIT[rev - 1].desk} tall at 1280×720, {REVISION_FIT[rev - 1].phone} on a phone.
            </p>
          </div>
          <div className="ag-rev-stage" tabIndex={0} aria-label={`Revision ${rev} of the animation`}>
            <RaceAnimation key={rev} revision={rev} />
          </div>
        </div>
      )}
    </Lab>
  )
}
