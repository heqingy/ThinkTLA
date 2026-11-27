"""python-sqlite-json: the service layer, the HTTP transport and the test hooks, over core.py and store.py.

    python server.py --port N --data DIR [--test-hooks] [--gate-url URL] [--fixture read-then-debit]

For each request the service reads the epoch once (Store.read), then runs every spec action as one
Store.atomically(<core action>) with the gates around it: withdraw-decision just before
CheckAndWithdraw's atomic step, after-commit right after each committed step. Every response is
built from what the core returned from inside its step; storage is never read again for it.
"""

import argparse
import json
import sys
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True  # keep this folder clean: it ships as a zip (as tools/check.py does)
import core  # noqa: E402
from store import SqliteStore, Store  # noqa: E402

ACTIONS = ("Start", "CheckAndWithdraw", "Deposit")


class NotFound(Exception):
    """No such route: 404."""


class Service:
    """Each request: read the epoch, then per action the gates around one Store.atomically."""

    def __init__(self, store: Store, gate_url: str | None, fixture: str | None):
        self.store, self.gate_url, self.fixture = store, gate_url, fixture

    def gate(self, name: str, action: str, tid: int) -> None:
        """A gate (architecture.md, section 5): tell the test tool where we are; it says when to go on."""
        if not self.gate_url:
            return
        body = json.dumps({"gate": name, "action": action, "id": tid}).encode()
        headers = {"Content-Type": "application/json"}
        urllib.request.urlopen(urllib.request.Request(self.gate_url + "/arrive", body, headers), timeout=10).read()

    def atomic_step(self, action: str, tid: int, fn):
        """One Store.atomically, then the after-commit gate; the answer is what the core returned inside."""
        result = self.store.atomically(fn)
        self.gate("after-commit", action, tid)
        return result

    def epoch(self) -> int:
        """Read once per request; every action of the request checks it inside its step."""
        return self.store.read(lambda tx: tx.epoch())

    def start(self, epoch: int, tid: int, amount: int) -> dict:
        return self.atomic_step("Start", tid, lambda tx: core.start(tx, epoch, tid, amount))

    def check_and_withdraw(self, epoch: int, tid: int) -> dict:
        if self.fixture == "read-then-debit":  # FIXTURE: the unfixed spec's Check and Withdraw as two atomic steps
            self.store.atomically(lambda tx: core.check(tx, epoch, tid))  # FIXTURE: Check commits the decision
            self.gate("withdraw-decision", "CheckAndWithdraw", tid)  # FIXTURE: the gate, between the read and the write
            return self.atomic_step("CheckAndWithdraw", tid, lambda tx: core.withdraw(tx, epoch, tid))  # FIXTURE
        self.gate("withdraw-decision", "CheckAndWithdraw", tid)  # just before the atomic step, never inside it
        return self.atomic_step("CheckAndWithdraw", tid, lambda tx: core.check_and_withdraw(tx, epoch, tid))

    def deposit(self, epoch: int, tid: int) -> tuple[dict, dict]:
        return self.atomic_step("Deposit", tid, lambda tx: core.deposit(tx, epoch, tid))

    def transfer(self, tid: int, amount: int) -> dict:
        """POST /transfers: the epoch once, then the three actions; the answer is Deposit's row."""
        epoch = self.epoch()
        self.start(epoch, tid, amount)
        self.check_and_withdraw(epoch, tid)
        return self.deposit(epoch, tid)[1]

    def step(self, tid: int, action: str, amount: int | None) -> dict:
        """POST /_test/step: the epoch, then exactly one action, through the functions transfer() uses."""
        epoch = self.epoch()
        if action == "Start":
            return self.start(epoch, tid, amount)
        if action == "CheckAndWithdraw":
            return self.check_and_withdraw(epoch, tid)
        return self.deposit(epoch, tid)[0]

    def reset(self) -> dict:
        return self.atomic_step("Reset", 0, core.reset)

    # Reads: each one is a single Store.read, so each answer is one consistent snapshot.
    def balances(self) -> dict:
        return self.store.read(lambda tx: {a: tx.balance(a) for a in core.ACCOUNTS})

    def invariants(self) -> dict:
        def compute(tx) -> dict:
            rows = {i: tx.transfer(i) for i in (1, 2) if tx.transfer(i)}
            alice, bob = tx.balance("alice"), tx.balance("bob")
            flight = sum(r.amount for r in rows.values() if r.phase == "checked" and r.ok)
            return {
                "no_overdrafts": alice >= 0 and bob >= 0,
                "conserved_with_in_flight": alice + bob + flight == 2,
                "alice": alice, "bob": bob, "in_flight": flight,
                "pending": sorted(i for i, r in rows.items() if r.phase != "done"),
            }

        return self.store.read(compute)

    def state(self) -> dict:
        return self.store.read(lambda tx: {"state": core.project(tx), "epoch": tx.epoch()})

    def events(self) -> list:
        return self.store.read(lambda tx: tx.events())


def one_or_two(value, name: str) -> int:
    """The bounded model's ids and amounts are 1 or 2; anything else is a 400."""
    if type(value) is not int or value not in (1, 2):
        raise ValueError(f"{name} must be 1 or 2")
    return value


def make_handler(svc: Service, test_hooks: bool):
    """The HTTP transport: JSON in, JSON out, and every error a JSON {"error": ...}."""

    class Handler(BaseHTTPRequestHandler):
        def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
            """http.server's own errors (a bad request line, an unknown method) as real JSON, with the
            standard library's body rules: no body for 1xx, 204, 205 and 304, and none for HEAD."""
            message = message if message is not None else self.responses.get(code, ("???",))[0]
            self.send_response(code, message)
            self.send_header("Connection", "close")
            body = b"" if code < 200 or code in (204, 205, 304) else json.dumps({"error": f"{code} {message}"}).encode()
            if body:
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD" and body:
                self.wfile.write(body)

        def send(self, status: int, obj) -> None:
            data = json.dumps(obj).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def body(self) -> dict:
            b = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            if not isinstance(b, dict):
                raise ValueError("the body must be a JSON object")
            return b

        def route(self):
            """The 200 response for this request; anything else is raised and answered as a JSON error."""
            where = (self.command, self.path)
            if where == ("GET", "/balances"):
                return svc.balances()
            if where == ("GET", "/invariants"):
                return svc.invariants()
            if where == ("POST", "/transfers"):
                b = self.body()
                return svc.transfer(one_or_two(b.get("id"), "id"), one_or_two(b.get("amount"), "amount"))
            if test_hooks and where == ("POST", "/_test/reset"):  # the test hooks (architecture.md, section 4)
                return svc.reset()
            if test_hooks and where == ("POST", "/_test/step"):
                b = self.body()
                tid, action = one_or_two(b.get("id"), "id"), b.get("action")
                if action not in ACTIONS:
                    raise ValueError(f"unknown action {action!r}")
                amount = one_or_two(b.get("amount"), "amount") if action == "Start" else None
                return {"state": svc.step(tid, action, amount)}
            if test_hooks and where == ("GET", "/_test/state"):
                return svc.state()
            if test_hooks and where == ("GET", "/_test/events"):
                return {"events": svc.events()}
            raise NotFound()

        def handle_one(self) -> None:
            try:
                self.send(200, self.route())
            except NotFound:
                self.send(404, {"error": "not found"})
            except ValueError as e:  # bad JSON, or an id, amount or action outside the bounded model
                self.send(400, {"error": str(e)})
            except core.Stale:
                self.send(409, {"error": "stale"})
            except core.Refused as e:
                self.send(409, {"error": str(e)})
            except Exception as e:  # a storage error, such as the busy timeout
                self.send(500, {"error": f"{type(e).__name__}: {e}"})

        do_GET = do_POST = handle_one

        def log_message(self, *args):
            pass

    return Handler


def main():
    p = argparse.ArgumentParser(description="wire transfers: Python, SQLite, JSON (see architecture.md)")
    p.add_argument("--port", type=int, required=True)
    p.add_argument("--data", required=True, help="directory for transfer.db")
    p.add_argument("--test-hooks", action="store_true", help="serve /_test/* too")
    p.add_argument("--gate-url", help="test coordinator for the gates (with --test-hooks)")
    p.add_argument("--fixture", choices=["read-then-debit"], help="enable a deliberate bug (never by default)")
    a = p.parse_args()
    svc = Service(SqliteStore(Path(a.data)), a.gate_url if a.test_hooks else None, a.fixture)
    server = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(svc, a.test_hooks))
    server.daemon_threads = True
    server.serve_forever()


if __name__ == "__main__":
    main()
