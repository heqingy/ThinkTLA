// The spec files, when the build embeds them. The single-file build replaces
// __SPECS__ with every file in public/specs (single/vite.config.ts), so the page
// needs no network. On the Next.js site __SPECS__ isn't defined, and the files
// are fetched from /specs/ instead.

declare const __SPECS__: Record<string, string> | undefined

export const EMBEDDED_SPECS: Record<string, string> | null = typeof __SPECS__ !== 'undefined' ? __SPECS__ : null
