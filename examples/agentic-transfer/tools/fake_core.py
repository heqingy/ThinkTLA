"""TEST-ONLY: the fake build's core state machine (architecture.md, "Structure").

One function per action of spec/WireTransferFixed.tla. Each one takes a transaction `tx` and its
inputs, checks the guards, then makes the spec's assignments in the spec's order. No I/O: storage
is reached only through `tx`. Read it next to the spec.
"""

from fake_store import Row

ACCOUNTS = ("alice", "bob")
PC = {None: "Start", "started": "CheckAndWithdraw", "decided": "CheckAndWithdraw", "checked": "Deposit", "done": "Done"}

# Set by the self-test to plant a bug in the core (tools/selftest/variant.json, controls).
BUG = None


class Refused(Exception):
    """The spec's enabling condition is false: nothing changes."""


class Stale(Exception):
    """A reset happened after the request read the epoch: nothing changes."""


def project(tx) -> dict:
    rows = [tx.transfer(1), tx.transfer(2)]
    return {
        "balance": {a: tx.balance(a) for a in ACCOUNTS},
        "amount": [r.amount if r else 0 for r in rows],
        "ok": [r.ok if r else False for r in rows],
        "pc": [PC[r.phase if r else None] for r in rows],
    }


def _pc(tx, self) -> str:
    r = tx.transfer(self)
    return PC[r.phase if r else None]


def _guard(tx, epoch: int, self: int, label: str) -> None:
    if tx.epoch() != epoch:
        raise Stale()
    if _pc(tx, self) != label:  # pc[self] = label
        raise Refused(f"transfer {self} can't run {label} now")


def _done(tx, action: str, self: int) -> dict:
    state = project(tx)
    tx.append_event(action, self, state)
    return state


def start(tx, epoch: int, self: int, a: int) -> dict:
    """Start: with a \\in 1..2 do amount[self] := a end with;"""
    _guard(tx, epoch, self, "Start")
    tx.put_transfer(self, Row(amount=a, ok=False, phase="started"))  # amount[self] := a; pc[self] := "CheckAndWithdraw"
    return _done(tx, "Start", self)


def check_and_withdraw(tx, epoch: int, self: int) -> dict:
    """CheckAndWithdraw: ok[self] := ...; if ok[self] then balance["alice"] := ... end if;"""
    _guard(tx, epoch, self, "CheckAndWithdraw")
    t = tx.transfer(self)
    ok = tx.balance("alice") >= t.amount  # ok[self] := balance["alice"] >= amount[self]
    if BUG == "skips-guard":  # CONTROL: the core skips the guard
        ok = True
    if ok:  # if ok[self] then
        tx.set_balance("alice", tx.balance("alice") - t.amount)  # balance["alice"] := balance["alice"] - amount[self]
    tx.put_transfer(self, Row(amount=t.amount, ok=ok, phase="checked"))  # pc[self] := "Deposit"
    return _done(tx, "CheckAndWithdraw", self)


def deposit(tx, epoch: int, self: int) -> tuple[dict, dict]:
    """Deposit: if ok[self] then balance["bob"] := balance["bob"] + amount[self] end if;"""
    _guard(tx, epoch, self, "Deposit")
    t = tx.transfer(self)
    if t.ok:  # if ok[self] then
        tx.set_balance("bob", tx.balance("bob") + t.amount)  # balance["bob"] := balance["bob"] + amount[self]
    tx.put_transfer(self, Row(amount=t.amount, ok=t.ok, phase="done"))  # pc[self] := "Done"
    row = {"id": self, "amount": t.amount, "ok": t.ok, "phase": "done"}
    return _done(tx, "Deposit", self), row


def reset(tx) -> dict:
    """The test reset: Init, in a new epoch."""
    tx.set_epoch(tx.epoch() + 1)
    tx.clear()
    tx.set_balance("alice", 2)  # balance = [a \\in {"alice", "bob"} |-> IF a = "alice" THEN 2 ELSE 0]
    tx.set_balance("bob", 0)
    return {"state": project(tx), "epoch": tx.epoch()}


# FIXTURE: the unfixed spec's two steps (WireTransfer.tla), each meant for its own atomically.
def check(tx, epoch: int, self: int) -> None:
    """Check: ok[self] := balance["alice"] >= amount[self];"""
    _guard(tx, epoch, self, "CheckAndWithdraw")
    t = tx.transfer(self)
    if t.phase != "started":
        raise Refused(f"transfer {self} already checked")
    tx.put_transfer(self, Row(amount=t.amount, ok=tx.balance("alice") >= t.amount, phase="decided"))  # FIXTURE: decided, not withdrawn


def withdraw(tx, epoch: int, self: int) -> dict:
    """Withdraw: if ok[self] then balance["alice"] := balance["alice"] - amount[self] end if;"""
    if tx.epoch() != epoch:
        raise Stale()
    t = tx.transfer(self)
    if not t or t.phase != "decided":
        raise Refused(f"transfer {self} hasn't been checked")
    if t.ok:
        tx.set_balance("alice", tx.balance("alice") - t.amount)  # FIXTURE: no guard on the balance
    tx.put_transfer(self, Row(amount=t.amount, ok=t.ok, phase="checked"))
    return _done(tx, "CheckAndWithdraw", self)
