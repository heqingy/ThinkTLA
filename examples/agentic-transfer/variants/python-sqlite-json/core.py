"""The core state machine: spec/WireTransferFixed.tla, one function per action.

Each action takes a transaction `tx` (store.py) and the request's epoch. In order: the epoch guard,
the spec's enabling condition pc[self] = <label>, the spec's assignments (each comment quotes its
spec line), then the event and the returned state. Storage is reached only through `tx`: no SQL,
files, HTTP, clocks or threads here. Read it next to the spec.
"""

from store import Row

ACCOUNTS = ("alice", "bob")
# pc[t] from the stored phase. "decided" exists only in the fixture: the unfixed spec's Check.
PC = {None: "Start", "started": "CheckAndWithdraw", "decided": "CheckAndWithdraw", "checked": "Deposit", "done": "Done"}


class Refused(Exception):
    """The spec's enabling condition is false: the action isn't allowed now, and nothing changes."""


class Stale(Exception):
    """A reset happened after the request read the epoch: nothing changes."""


def project(tx) -> dict:
    """The stored state as the spec's four variables (architecture.md, section 3)."""
    rows = [tx.transfer(1), tx.transfer(2)]
    return {
        "balance": {a: tx.balance(a) for a in ACCOUNTS},
        "amount": [r.amount if r else 0 for r in rows],
        "ok": [r.ok if r else False for r in rows],
        "pc": [PC[r.phase if r else None] for r in rows],
    }


def guard(tx, epoch: int, self: int, label: str) -> None:
    """The epoch guard, then the spec's enabling condition for the action labeled `label`."""
    if tx.epoch() != epoch:
        raise Stale()
    row = tx.transfer(self)
    if PC[row.phase if row else None] != label:  # pc[self] = label
        raise Refused(f"transfer {self}: pc is not {label}")


def done(tx, action: str, self: int) -> dict:
    """state := project(tx); record the action's event with it; the action answers with it."""
    state = project(tx)
    tx.append_event(action, self, state)
    return state


def start(tx, epoch: int, self: int, a: int) -> dict:
    """Start: with a \\in 1..2 do amount[self] := a; end with;"""
    guard(tx, epoch, self, "Start")
    tx.put_transfer(self, Row(amount=a, ok=False, phase="started"))  # amount[self] := a;   pc := "CheckAndWithdraw"
    return done(tx, "Start", self)


def check_and_withdraw(tx, epoch: int, self: int) -> dict:
    """CheckAndWithdraw: the check and the withdrawal in one step."""
    guard(tx, epoch, self, "CheckAndWithdraw")
    t = tx.transfer(self)
    ok = tx.balance("alice") >= t.amount  # ok[self] := balance["alice"] >= amount[self];
    if ok:  # if ok[self] then
        tx.set_balance("alice", tx.balance("alice") - t.amount)  # balance["alice"] := balance["alice"] - amount[self];
    tx.put_transfer(self, Row(amount=t.amount, ok=ok, phase="checked"))  # end if;   (pc[self] := "Deposit")
    return done(tx, "CheckAndWithdraw", self)


def deposit(tx, epoch: int, self: int) -> tuple[dict, dict]:
    """Deposit: if ok, give the amount to Bob. Returns the state and the transfer's row."""
    guard(tx, epoch, self, "Deposit")
    t = tx.transfer(self)
    if t.ok:  # if ok[self] then
        tx.set_balance("bob", tx.balance("bob") + t.amount)  # balance["bob"] := balance["bob"] + amount[self];
    tx.put_transfer(self, Row(amount=t.amount, ok=t.ok, phase="done"))  # end if;   (pc[self] := "Done")
    row = {"id": self, "amount": t.amount, "ok": t.ok, "phase": "done"}
    return done(tx, "Deposit", self), row


def reset(tx) -> dict:
    """The test reset: Init, in a new epoch. Both are read here, inside the step."""
    tx.set_epoch(tx.epoch() + 1)
    tx.clear()  # amount = [t \\in 1..2 |-> 0], ok = [t \\in 1..2 |-> FALSE], and every pc = "Start"
    tx.set_balance("alice", 2)  # balance = [a \\in {"alice", "bob"} |-> IF a = "alice" THEN 2 ELSE 0]
    tx.set_balance("bob", 0)
    return {"state": project(tx), "epoch": tx.epoch()}


# FIXTURE: --fixture read-then-debit. The unfixed spec's Check and Withdraw (spec/WireTransfer.tla),
# each run in its own atomic step by server.py, with the withdraw-decision gate between them.
def check(tx, epoch: int, self: int) -> None:
    """Check: ok[self] := balance["alice"] >= amount[self];"""
    guard(tx, epoch, self, "CheckAndWithdraw")
    t = tx.transfer(self)
    if t.phase != "started":  # Check runs once; "decided" also projects as pc "CheckAndWithdraw"
        raise Refused(f"transfer {self}: already checked")
    ok = tx.balance("alice") >= t.amount  # ok[self] := balance["alice"] >= amount[self];
    tx.put_transfer(self, Row(amount=t.amount, ok=ok, phase="decided"))  # FIXTURE: decided, nothing withdrawn yet


def withdraw(tx, epoch: int, self: int) -> dict:
    """Withdraw: if ok[self] then balance["alice"] := balance["alice"] - amount[self]; end if;"""
    if tx.epoch() != epoch:
        raise Stale()
    t = tx.transfer(self)
    if not t or t.phase != "decided":  # pc[self] = "Withdraw"
        raise Refused(f"transfer {self}: not checked yet")
    if t.ok:  # if ok[self] then
        tx.set_balance("alice", tx.balance("alice") - t.amount)  # FIXTURE: the debit trusts the earlier check; no guard
    tx.put_transfer(self, Row(amount=t.amount, ok=t.ok, phase="checked"))  # end if;   (pc[self] := "Deposit")
    return done(tx, "CheckAndWithdraw", self)  # FIXTURE: the two steps report as one CheckAndWithdraw event
