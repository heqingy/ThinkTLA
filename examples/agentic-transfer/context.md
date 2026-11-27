# Context: moving money between two accounts

The durable notes behind this example. When a review exposes a new decision, it lands here first,
then in the design.

## Objective

A service moves money from Alice to Bob. It must never let an account go negative, and money that
leaves Alice must reach Bob. The same behavior is built three ways, each by a separate agent, so we
can see how one spec maps to different code.

## Sources

- The wire transfer chapter of this tutorial: the race and its fix, checked by TLC.
- `spec/WireTransferFixed.tla`: the checked design. It is the source of truth for behavior.

## Constraints

- **Bounded on purpose:** two transfers (ids 1 and 2), amounts 1 or 2, Alice starts with 2, Bob
  with 0. That is what TLC checked, so it's what the builds implement and the tools test.
- **Three steps per transfer,** as in the spec: Start, CheckAndWithdraw, Deposit. Each is one
  storage operation.
- **Every build runs on one machine,** on a local POSIX filesystem.

## Decisions

| Decision | Why | Alternative we didn't take |
| --- | --- | --- |
| Check and withdraw are one step | The spec shows that two steps overdraw | Check first, then withdraw: TLC finds the overdraft |
| Deposit stays a separate step | Money in flight is part of the design, and the invariant counts it | One step for everything: simpler, but hides in-flight money |
| Three builds: Python + SQLite + JSON, Go + text ledger + JSON, Rust + SQLite + protobuf | Each language, storage, and encoding appears once | All twelve combinations: too many to read |
| One shared contract (architecture.md) and one checker (tools/check.py) | Three agents who never talk must produce builds that are tested the same way | A test suite per build: they would drift |
| Deliberate bugs ("fixtures") behind flags | To see each check fail on a real mistake | Describe the bugs in prose: nobody sees a check catch them |

## Out of scope

Crashes and recovery, retries, authentication, more than two transfers, more than one machine, and
everything a real bank needs. The spec says nothing about them, so the checks don't either.

## Open questions

- If a process crashes between CheckAndWithdraw and Deposit, the money stays in flight forever.
  The stuck-transition chapter of the tutorial is about that problem; this example leaves it out.
