"""TEST-ONLY reference server. Not one of the builds.

It follows architecture.md with the required structure: the core (fake_core.py), the interfaces and
a MemoryStore (fake_store.py), and here the service layer, the HTTP transport, and the test hooks.
The tools are checked end to end on it before any real build exists:
`uv run --python 3.12 tools/check.py selftest`. Single process only: its store is in memory.

`--fixture read-then-debit` is the same deliberate bug as the Python build's fixture: the core's
check and withdraw run as two atomic steps. `--control NAME` adds one deliberate bug that a specific
check must catch (see CONTROLS and tools/selftest/variant.json). No build has them.
"""

import argparse
import json
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import fake_core as core
from fake_store import MemoryStore

CONTROLS = {
    "events-missing": "GET /_test/events returns no events",
    "events-prefix": "GET /_test/events leaves out the last event",
    "events-duplicate-seq": "the second event repeats the first event's seq",
    "refused-step-event": "a refused step still records an event",
    "invariants-down": "GET /invariants always fails",
    "invariants-schema": "GET /invariants returns the wrong fields",
    "wrong-response": "POST /transfers answers phase 'started'",
    "no-gate": "the service never calls the gates",
    "gate-in-lock": "the withdraw-decision gate is inside the atomic step",
    "ignore-epoch": "actions don't check the request's epoch",
    "late-response": "responses are read again after the action committed",
    "text-errors": "errors are plain text, not JSON",
    "boolean-response": "POST /transfers answers true for an id or amount of 1",
    "integer-ok-state": "states write ok as 0 and 1 instead of false and true",
    "gate-in-transaction": "the after-commit gate is inside the atomic step",
    "json-template-errors": "framework errors are pasted into a JSON template without escaping",
    "core-skips-guard": "the core's CheckAndWithdraw skips the balance guard",
}


class BadRequest(Exception):
    pass


class Service:
    """Each request: read the epoch, then per action the gates around one Store.atomically."""

    def __init__(self, store, fixture: str | None, control: str | None, gate_url: str | None):
        self.store = store
        self.fixture = fixture
        self.control = control
        self.gate_url = gate_url
        if control == "core-skips-guard":
            core.BUG = "skips-guard"

    def gate(self, name: str, action: str, tid: int) -> None:
        if not self.gate_url or self.control == "no-gate":
            return
        body = json.dumps({"gate": name, "action": action, "id": tid}).encode()
        req = urllib.request.Request(self.gate_url + "/arrive", data=body, method="POST")
        req.add_header("Content-Type", "application/json")
        urllib.request.urlopen(req, timeout=10).read()

    def epoch(self) -> int:
        return self.store.read(lambda tx: tx.epoch())

    def _atomically(self, action: str, tid: int, fn):
        """One atomic step, then the after-commit gate."""
        if self.control == "gate-in-transaction":  # CONTROL: the after-commit gate inside the step

            def inside(tx):
                result = fn(tx)
                self.gate("after-commit", action, tid)
                return result

            return self.store.atomically(inside)
        result = self.store.atomically(fn)
        self.gate("after-commit", action, tid)
        return result

    def _epoch_for(self, tx, epoch: int) -> int:
        return tx.epoch() if self.control == "ignore-epoch" else epoch  # CONTROL: no stale check

    def _late(self, state: dict) -> dict:
        if self.control == "late-response":  # CONTROL: read storage again for the response
            return self.store.read(core.project)
        return state

    def start(self, epoch: int, tid: int, amount: int) -> dict:
        state = self._atomically("Start", tid, lambda tx: core.start(tx, self._epoch_for(tx, epoch), tid, amount))
        return self._late(state)

    def check_and_withdraw(self, epoch: int, tid: int) -> dict:
        if self.fixture == "read-then-debit":  # FIXTURE: Check and Withdraw as two atomic steps
            self.store.atomically(lambda tx: core.check(tx, self._epoch_for(tx, epoch), tid))
            self.gate("withdraw-decision", "CheckAndWithdraw", tid)
            state = self._atomically("CheckAndWithdraw", tid, lambda tx: core.withdraw(tx, self._epoch_for(tx, epoch), tid))
            return self._late(state)
        if self.control == "gate-in-lock":  # CONTROL: the withdraw-decision gate inside the step

            def fn(tx):
                self.gate("withdraw-decision", "CheckAndWithdraw", tid)
                return core.check_and_withdraw(tx, self._epoch_for(tx, epoch), tid)

        else:
            self.gate("withdraw-decision", "CheckAndWithdraw", tid)  # before the atomic step

            def fn(tx):
                return core.check_and_withdraw(tx, self._epoch_for(tx, epoch), tid)

        return self._late(self._atomically("CheckAndWithdraw", tid, fn))

    def deposit(self, epoch: int, tid: int) -> tuple[dict, dict]:
        state, row = self._atomically("Deposit", tid, lambda tx: core.deposit(tx, self._epoch_for(tx, epoch), tid))
        if self.control == "late-response":  # CONTROL: the row read again after the commit

            def again(tx):
                t = tx.transfer(tid)
                return {"id": tid, "amount": t.amount if t else 0, "ok": t.ok if t else False, "phase": t.phase if t else ""}

            row = self.store.read(again)
        return self._late(state), row

    def transfer(self, tid: int, amount: int) -> dict:
        epoch = self.epoch()
        self.start(epoch, tid, amount)
        self.check_and_withdraw(epoch, tid)
        _, row = self.deposit(epoch, tid)
        if self.control == "wrong-response":  # CONTROL: a wrong field in the answer
            row = {**row, "phase": "started"}
        if self.control == "boolean-response":  # CONTROL: true where the integer 1 belongs
            row = {**row, "id": True if row["id"] == 1 else row["id"], "amount": True if row["amount"] == 1 else row["amount"]}
        return row

    def reset(self) -> dict:
        result = self._atomically("Reset", 0, core.reset)
        if self.control == "late-response":  # CONTROL: read again after the commit
            return self.store.read(lambda tx: {"state": core.project(tx), "epoch": tx.epoch()})
        return result

    def record_refusal(self, action: str, tid) -> None:
        """CONTROL refused-step-event: a refused step still leaves an event."""
        self.store.atomically(lambda tx: tx.append_event(action, tid, core.project(tx)))

    def invariants(self) -> dict:
        def read(tx):
            rows = {i: tx.transfer(i) for i in (1, 2) if tx.transfer(i)}
            a, b = tx.balance("alice"), tx.balance("bob")
            flight = sum(r.amount for r in rows.values() if r.phase == "checked" and r.ok)
            return {
                "no_overdrafts": a >= 0 and b >= 0,
                "conserved_with_in_flight": a + b + flight == 2,
                "alice": a,
                "bob": b,
                "in_flight": flight,
                "pending": sorted(i for i, r in rows.items() if r.phase != "done"),
            }

        return self.store.read(read)

    def view(self, state: dict) -> dict:
        """A state on its way out."""
        if self.control == "integer-ok-state":  # CONTROL: 0 and 1 for false and true
            return {**state, "ok": [int(x) for x in state["ok"]]}
        return state

    def events(self) -> list:
        events = [{**e, "state": self.view(e["state"])} for e in self.store.read(lambda tx: tx.events())]
        if self.control == "events-missing":
            return []
        if self.control == "events-prefix":
            return events[:-1]
        if self.control == "events-duplicate-seq" and len(events) > 1:
            events[1]["seq"] = events[0]["seq"]
        return events


def make_handler(svc: Service, test_hooks: bool):
    class Handler(BaseHTTPRequestHandler):
        def _send(self, status: int, obj):
            data = json.dumps(obj).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _error(self, status: int, message: str):
            if svc.control == "text-errors":  # CONTROL: a plain-text error
                self._raw(status, "text/plain", message.encode())
                return
            self._send(status, {"error": message})

        def _raw(self, status: int, ctype: str, data: bytes):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def send_error(self, code, message=None, explain=None):
            """Errors the framework writes itself (unsupported method, bad request line): the
            message goes through json.dumps, never into a JSON template, so a quote can't break it."""
            self.close_connection = True
            text = message or self.responses.get(code, ("error",))[0]
            if svc.control == "json-template-errors":  # CONTROL: a JSON template, not json.dumps
                self._raw(code, "application/json", ('{"error": "%d %s"}' % (code, text)).encode())
                return
            self._error(code, f"{code} {text}")

        def _body(self) -> dict:
            n = int(self.headers.get("Content-Length") or 0)
            try:
                body = json.loads(self.rfile.read(n) or b"{}")
            except json.JSONDecodeError:
                raise BadRequest("the body isn't JSON")
            if not isinstance(body, dict):
                raise BadRequest("the body isn't a JSON object")
            return body

        def do_GET(self):
            if self.path == "/balances":
                return self._send(200, svc.store.read(lambda tx: {a: tx.balance(a) for a in core.ACCOUNTS}))
            if self.path == "/invariants":
                if svc.control == "invariants-down":  # CONTROL
                    return self._error(500, "monitor unavailable")
                if svc.control == "invariants-schema":  # CONTROL
                    return self._send(200, {"ok": True})
                return self._send(200, svc.invariants())
            if test_hooks and self.path == "/_test/state":
                state, epoch = svc.store.read(lambda tx: (core.project(tx), tx.epoch()))
                return self._send(200, {"state": svc.view(state), "epoch": epoch})
            if test_hooks and self.path == "/_test/events":
                return self._send(200, {"events": svc.events()})
            self._error(404, "not found")

        def do_POST(self):
            b = {}
            try:
                if self.path == "/transfers":
                    b = self._body()
                    tid, amount = b.get("id"), b.get("amount")
                    if tid not in (1, 2) or amount not in (1, 2):
                        raise BadRequest("id and amount must be 1 or 2")
                    return self._send(200, svc.transfer(tid, amount))
                if test_hooks and self.path == "/_test/reset":
                    r = svc.reset()
                    return self._send(200, {"state": svc.view(r["state"]), "epoch": r["epoch"]})
                if test_hooks and self.path == "/_test/step":
                    b = self._body()
                    tid, action = b.get("id"), b.get("action")
                    if tid not in (1, 2) or action not in ("Start", "CheckAndWithdraw", "Deposit"):
                        raise BadRequest("id must be 1 or 2, and action Start, CheckAndWithdraw or Deposit")
                    if action == "Start" and b.get("amount") not in (1, 2):
                        raise BadRequest("amount must be 1 or 2")
                    epoch = svc.epoch()
                    if action == "Start":
                        state = svc.start(epoch, tid, b["amount"])
                    elif action == "CheckAndWithdraw":
                        state = svc.check_and_withdraw(epoch, tid)
                    else:
                        state, _ = svc.deposit(epoch, tid)
                    return self._send(200, {"state": svc.view(state)})
            except BadRequest as e:
                return self._error(400, str(e))
            except core.Stale:
                return self._error(409, "stale")
            except core.Refused as e:
                if svc.control == "refused-step-event":  # CONTROL: a refused step leaves an event
                    svc.record_refusal(b.get("action") or "Start", b.get("id"))
                return self._error(409, str(e))
            self._error(404, "not found")

        def log_message(self, *args):
            pass

    return Handler


def main():
    p = argparse.ArgumentParser(description="TEST-ONLY reference server for tools/check.py selftest")
    p.add_argument("--port", type=int, required=True)
    p.add_argument("--data", required=True, help="ignored: this server keeps its state in memory")
    p.add_argument("--test-hooks", action="store_true")
    p.add_argument("--gate-url")
    p.add_argument("--fixture", choices=["read-then-debit"])
    p.add_argument("--control", choices=sorted(CONTROLS))
    a = p.parse_args()
    svc = Service(MemoryStore(), a.fixture, a.control, a.gate_url if a.test_hooks else None)
    server = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(svc, a.test_hooks))
    server.daemon_threads = True
    server.serve_forever()


if __name__ == "__main__":
    main()
