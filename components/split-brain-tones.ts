import type { Tone } from './Overview.tsx'

// Colors shared by the split-brain chapter's opening diagram and its
// step-by-step timeline: the task's status, and the driver and worker.

export const TASK_TONE = { none: 'muted', requested: 'warn', done: 'good' } as const satisfies Record<string, Tone>
export const DRIVER_TONE: Tone = 't4'
export const WORKER_TONE: Tone = 'ink'
