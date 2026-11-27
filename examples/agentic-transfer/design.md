# Design: a transfer service checked against its spec

Read this without the conversation behind it. Details live in `architecture.md`; the reasons live
in `context.md`.

## What changes

```text
  context.md ─► design.md ─► spec/WireTransferFixed.tla ─► architecture.md + mapping.json
  (decisions)    (this)       (behavior, checked by TLC)     (the contract every build follows)
                                                                     │
          ┌──────────────────────────────────────────────────────────┤
          ▼                          ▼                               ▼
  python-sqlite-json          go-ledger-json                 rust-sqlite-protobuf
          │                          │                               │
          └────────── tools/check.py: conformance, races, TLC trace check, runtime checks
```

## The key behavior

A transfer takes three steps, and each step is one spec action:

1. **Start:** record the transfer and its amount.
2. **CheckAndWithdraw:** if Alice has enough, take the amount from her. The check and the
   withdrawal happen in one step, so no other transfer can act between them.
3. **Deposit:** give the amount to Bob, if step 2 took it.

Between steps 2 and 3 the money is **in flight**: Alice has been debited and Bob not yet credited.
That is expected. The invariant counts it: `Alice + Bob + InFlight = 2`.

Two transfers that each want 2 can overlap. The spec allows exactly one of them to succeed. A build
that reads the balance in one step and withdraws in another lets both succeed, and Alice ends at -2.

## Requirements

- Never let a balance go below zero (`NoOverdrafts`).
- Never create or lose money: `Alice + Bob + InFlight = 2` (`MoneyConservedWithInFlight`).
- Every transfer finishes its three steps.

## Exclusions

Crashes, retries, authentication, and more than one machine. See `context.md`.

## How we'll know

`tools/check.py` drives each build through every edge of the spec's state graph, forces the risky
overlap, checks each recorded run with TLC, and watches the invariants while it runs.
