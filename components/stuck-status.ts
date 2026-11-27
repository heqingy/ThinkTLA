import type { Tone } from './Overview.tsx'

// One color per pool status, shared by the chapter's opening diagram and its
// state-machine widget. Stopped and Running are stable; every other status is
// transitional and gets the in-progress mark.

export const STATUS_TONE: Record<string, Tone> = {
  Stopped: 'muted',
  Running: 'good',
  Starting: 't4',
  Resizing: 'warn',
  Restarting: 't2',
  Stopping: 't3',
  Terminating: 't3',
}

export const isTransitional = (status: string) => status !== 'Stopped' && status !== 'Running'

/** The status a node title starts with: "Starting, error caught" and "⟨Starting, start⟩" are both Starting. */
export const statusOf = (title: string) => title.replace(/^⟨/, '').split(/[,⟩]/)[0].trim()
