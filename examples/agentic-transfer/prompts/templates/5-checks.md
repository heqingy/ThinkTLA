# Template: generated checks

Adapt the example's `tools/` to <the spec>, so every check comes from the spec, not from anyone's
reading of it. Don't change the contract to make a check pass; if they disagree, stop and report it.

- **Test vectors:** like `tools/gen_vectors.py`, run TLC with `-dump dot,actionlabels` on the
  bounded model and generate every allowed step (state, action, next state), every step the spec
  refuses in each state, and the failure paths.
- **Unit tests:** the core runs every vector, on every store.
- **Steps and overlaps:** like `tools/gen_conformance.py` and `tools/scenarios.py`, drive each step
  through the service's test interface, and use the gates to force each risky overlap.
- **Trace and runtime checks:** a trace module like `spec/AgentTransferTrace.tla` that accepts a
  recorded run only if the spec allows it, and runtime checks of the invariants.
- **Seeded bugs:** one deliberate bug for each check, caught by that check, so every check is shown
  able to fail.

Done means one command, like `tools/check.py`, runs them all and prints a summary line.
