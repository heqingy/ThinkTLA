import { functionRange } from './function-body.ts'

// How a file reference on a page talks to the page's file viewers, by window events:
//
//   spec-files:open      the folder viewer (SpecFiles) selects the file and scrolls to itself
//   spec-files:preview   the page's FilePreviewHost shows the file in a dialog, where the reader is
//
// A reference that asks for a preview on a page without a host falls back to open.

export const OPEN_EVENT = 'spec-files:open'
export const PREVIEW_EVENT = 'spec-files:preview'

export type FileRef = {
  /** The file set: a chapter's specs, or an example folder. */
  set: string
  /** The file's name in the set, or its path in the folder. */
  file: string
  /** Mark this line, and scroll to it. */
  line?: number
  /** Mark through this line. */
  end?: number
  /** `line` starts a function: mark its body. */
  block?: boolean
}

let hosts = 0

/** A FilePreviewHost registers while it's mounted. Returns the unregister function. */
export function addPreviewHost(): () => void {
  hosts++
  return () => {
    hosts--
  }
}

const target = (t?: EventTarget) => t ?? (globalThis as unknown as { window?: EventTarget }).window

export function openFile(ref: FileRef, on?: EventTarget) {
  target(on)?.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: ref }))
}

/** Show the file in the page's preview dialog, or in its folder viewer if the page has no dialog. */
export function previewFile(ref: FileRef, on?: EventTarget) {
  if (hosts > 0) target(on)?.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: ref }))
  else openFile(ref, on)
}

/** The 1-based lines a reference marks in a file's text, or null if it names no line. */
export function markedRange(text: string, ref: Pick<FileRef, 'line' | 'end' | 'block'>): [number, number] | null {
  const n = text.replace(/\n$/, '').split('\n').length
  if (!ref.line || ref.line < 1 || ref.line > n) return null
  if (ref.end && ref.end >= ref.line) return [ref.line, Math.min(ref.end, n)]
  if (ref.block) return functionRange(text, ref.line)
  return [ref.line, ref.line]
}
