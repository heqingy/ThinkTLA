// The sidebar. Separators are group labels, not pages; a separator without a title is a divider
// that ends the group above it.
export default {
  index: 'Start here',
  '--foundations': { type: 'separator', title: 'Foundations' },
  what: 'See model checking work',
  counter: 'Shared counter',
  'wire-transfer': 'Wire transfer',
  '--agents': { type: 'separator', title: 'Use specs with AI agents' },
  why: 'Why precise specs matter',
  agentic: 'Build with AI agents',
  '--deep': { type: 'separator', title: 'Deep dives' },
  advanced: 'Case studies',
  '--resources': { type: 'separator', title: 'Resources' },
  'run-tlc': 'Run TLC locally',
  next: 'Further reading',
  '--about': { type: 'separator' },
  acknowledgements: 'About and acknowledgements',
}
