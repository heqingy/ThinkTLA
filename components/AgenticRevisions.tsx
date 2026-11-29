'use client'

import { useState } from 'react'
import { ANIMATION_PROMPTS, REVISION_FIT } from '../lib/agentic.ts'
import { FileLink } from './agentic-ui.tsx'
import { RaceAnimation, type Revision } from './RaceAnimation.tsx'
import { Lab, Segmented } from './ui.tsx'

// Stage 2 in practice: the design's animation, revision by revision, with the
// prompt that made each one, as sent. All three revisions live in RaceAnimation
// behind its `revision` prop, so each before and after is the real component.

export function AgenticRevisions() {
  const [rev, setRev] = useState<Revision>(1)
  return (
    <Lab className="ag-revisions" title="Stage 2: the design's animation, one prompt at a time">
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
    </Lab>
  )
}
