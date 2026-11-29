// In order of conceptual load: one hidden piece of state, then competing fixes, several consistency
// guarantees, a network with expiry and strong fairness, and the capstone. The challenge is optional.
export default {
  index: 'Choose an example',
  'stuck-transition': 'Stuck in a transition',
  'split-brain-restart': 'Two controllers, one restart',
  'cdc-cache': 'A cache fed by CDC',
  'lossy-network': 'Retries over a lossy network',
  'orphan-cleanup': 'Cleaning up orphaned machines',
  'blue-eyed-islanders': 'Challenge: the blue-eyed islanders',
}
