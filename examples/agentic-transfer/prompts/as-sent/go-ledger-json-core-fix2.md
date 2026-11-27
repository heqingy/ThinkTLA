# As sent: go-ledger-json, after the reviewer's second look at CR1–CR5

Sent on 2026-11-24 to Claude Sonnet 5.5, the same agent that wrote the build. The text below the
line is the whole prompt.

---

The reviewer confirmed CR1, CR3, CR4 and CR5 are fixed. CR2 is still open: see the "Round 2"
section of reviews/core-refactor.md. Your commit validation covers transfer and balance writes but
not event writes. It keeps only the last event's action and id, ignores its state, and the reset
branch ignores events. The reviewer found three write sets that are accepted and silently changed:
reset followed by an appended Start event; Start with its event appended twice; and an event whose
state says Alice is 123.

Collect the pending events in the transaction (clear them on `Clear`), and validate their count and
state against the candidate line: zero events for a reset, and exactly one event for an action,
whose action, id and state match the line's fold. Add the reviewer's three cases to
`TestLedgerRejectsUnrepresentableWrites`, and check that they fail before your fix. Work only
inside variants/go-ledger-json/, keep mapping.json accurate, and don't change the contract or the
tools.

Done means `uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar`
exits 0. Report the fix (file:line) and the three new test cases.
