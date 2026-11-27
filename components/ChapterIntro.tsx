import type { ReactNode } from 'react'

// The question an advanced chapter answers, with a line or two of context. It sits under the H1,
// above the chapter's opening diagram.
//
//   <ChapterQuestion q="How do you model a network in TLA+?">
//     Messages get lost and reordered…
//   </ChapterQuestion>

export function ChapterQuestion({ q, children }: { q: ReactNode; children: ReactNode }) {
  return (
    <div className="chq">
      <p className="chq-label">The question</p>
      <p className="chq-q">{q}</p>
      <div className="chq-ctx">{children}</div>
    </div>
  )
}

/** The "hand this page to your agent" tip in each "Run it in real TLC" section. */
export function AgentTip({ what = 'page' }: { what?: string }) {
  return (
    <p className="agent-tip">
      <strong>Short on time?</strong> Give this {what} to your LLM coding agent and ask it to set
      everything up and run it for you. Every command, and every result TLC should print, is on the
      page, so the agent can check its runs against them.
    </p>
  )
}
