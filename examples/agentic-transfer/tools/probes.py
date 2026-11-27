"""Targeted probes for the contract's three rules (architecture.md): the epoch, responses from
inside the action, and JSON errors. Each one forces one schedule with the gates, so it fails the
same way every run.

- api: invalid requests (400), a duplicate id (409, not "stale"), an unknown test path (404), an
  unsupported method whose name contains a quote, the Content-Type and fields of a success, and JSON
  error bodies. For SQLite builds, also a storage error: the probe locks the database itself, and
  the test interface must answer with a JSON error.
- stale-epoch: a transfer is held at withdraw-decision; another request resets and starts the same
  id with a different amount. The old request must answer 409 "stale" and change nothing.
- step-response, transfer-response, reset-response: an action is held at after-commit while
  another request changes storage. The competing request must succeed and commit while the first
  is still held (otherwise the overlap never happened), and the held response must still describe
  its own action.

All comparisons are exact about JSON types: `true` is not `1`.
"""

import json
import socket
import sqlite3
import threading
from pathlib import Path

from client import HttpError, check_response, decode, error_object, media_type, same

INIT = {"balance": {"alice": 2, "bob": 0}, "amount": [0, 0], "ok": [False, False], "pc": ["Start", "Start"]}


def state(alice, bob, amount, ok, pc) -> dict:
    return {"balance": {"alice": alice, "bob": bob}, "amount": amount, "ok": ok, "pc": pc}


def _background(fn):
    """Run fn in a thread; return (thread, box) where box gets {"value"} or {"error"}."""
    box = {}

    def run():
        try:
            box["value"] = fn()
        except HttpError as e:
            box["error"] = e
        except Exception as e:
            box["error"] = e

    t = threading.Thread(target=run, daemon=True)
    t.start()
    return t, box


def _describe(box) -> str:
    if "value" in box:
        return f"200 {box['value']}"
    e = box.get("error")
    if isinstance(e, HttpError):
        return f"{e.status} {e.body[:160]!r}"
    return f"no answer ({type(e).__name__}: {e})" if e else "no answer"


def _result(name: str, problems: list[str], observed: dict) -> dict:
    return {"name": name, "passed": not problems, "problems": problems, "observed": observed}


# ---------- the production API and its errors ----------


def api(clients: list, storage: str, data_dir: Path) -> dict:
    c = clients[0]
    problems, observed = [], {}
    c.reset()

    def expect_error(label, method, path, body, ctype, status):
        got, rtype, data = c.raw(method, path, body, ctype)
        observed[label] = {"status": got, "content_type": rtype, "body": data[:160].decode(errors="replace")}
        if got != status:
            problems.append(f"{label}: answered {got}, expected {status}")
        err = error_object(rtype, data)
        if err is None:
            problems.append(f"{label}: error isn't JSON {{\"error\": ...}} (Content-Type {rtype!r})")
        elif err["error"] == "stale":
            problems.append(f"{label}: answered \"stale\" with no reset in between")

    ptype = c.production_type()
    expect_error("invalid id", "POST", "/transfers", c.transfer_body(3, 1), ptype, 400)
    expect_error("invalid amount", "POST", "/transfers", c.transfer_body(1, 5), ptype, 400)

    status, rtype, data = c.raw("POST", "/transfers", c.transfer_body(1, 1), ptype)
    observed["valid transfer"] = {"status": status, "content_type": rtype}
    if status != 200:
        problems.append(f"valid transfer: answered {status}")
    elif media_type(rtype) != ptype:
        problems.append(f"valid transfer: Content-Type {rtype!r}, expected {ptype}")
    else:
        try:
            answer = decode("TransferResult", data) if c.encoding == "protobuf" else json.loads(data)
        except Exception as e:
            answer = f"undecodable ({type(e).__name__})"
        observed["valid transfer"]["answer"] = answer
        problems += [f"valid transfer: {p}" for p in check_response(answer, 1, 1)]

    expect_error("duplicate id", "POST", "/transfers", c.transfer_body(1, 1), ptype, 409)
    expect_error("unknown test path", "GET", "/_test/no-such-path", None, None, 404)
    expect_error("step with a bad action", "POST", "/_test/step", b'{"id": 1, "action": "Fly"}', "application/json", 400)
    for method in ("OPTIONS", "M'ETH"):
        observed[f"method {method}"] = _raw_method(c, method, problems)

    final = c.state()
    want = state(1, 1, [1, 0], [True, False], ["Done", "Start"])
    if not same(final, want):
        problems.append(f"after these requests the state is {final}, expected {want}: a refused request changed something")
    n = len(c.events())
    if n != 3:
        problems.append(f"{n} events after one transfer and five refused requests; expected 3")

    if storage == "sqlite":
        observed["storage error"] = _storage_error(c, data_dir, problems)
    return _result("api", problems, observed)


def _raw_method(c, method: str, problems: list[str]) -> dict:
    """An unsupported method, sent by hand: HTTP clients won't send a method with a quote in it.
    The framework usually writes this error itself, and its message repeats the method name, so a
    build that pastes the message into a JSON template sends broken JSON."""
    host, port = c.base.split("//", 1)[1].rsplit(":", 1)
    request = f"{method} / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n".encode()
    response = b""
    try:
        with socket.create_connection((host, int(port)), timeout=10) as conn:
            conn.sendall(request)
            while chunk := conn.recv(4096):
                response += chunk
    except OSError as e:
        problems.append(f"method {method}: no answer ({type(e).__name__})")
        return {}
    head, _, body = response.partition(b"\r\n\r\n")
    lines = head.decode(errors="replace").split("\r\n")
    try:
        status = int(lines[0].split()[1])
    except (IndexError, ValueError):
        status = 0
    ctype = next((ln.split(":", 1)[1].strip() for ln in lines[1:] if ln.lower().startswith("content-type:")), "")
    if "chunked" in head.decode(errors="replace").lower():
        body = _unchunk(body)
    seen = {"status": lines[0], "content_type": ctype, "body": body[:160].decode(errors="replace")}
    if status < 400:
        problems.append(f"method {method}: answered {lines[0]!r}, expected an error status")
    if error_object(ctype, body) is None:
        problems.append(f"method {method}: error isn't valid JSON {{\"error\": ...}} (Content-Type {ctype!r}, body {seen['body']!r})")
    return seen


def _unchunk(body: bytes) -> bytes:
    out = b""
    while body:
        size, _, rest = body.partition(b"\r\n")
        try:
            n = int(size.split(b";")[0], 16)
        except ValueError:
            return out + body
        if n == 0:
            break
        out, body = out + rest[:n], rest[n + 2 :]
    return out


def _storage_error(c, data_dir: Path, problems: list[str]) -> dict:
    """Hold an exclusive lock on the database so the build's read hits its busy timeout."""
    db = data_dir / "transfer.db"
    if not db.is_file():
        problems.append(f"storage error: no {db.name} in the data folder")
        return {}
    conn = sqlite3.connect(db, timeout=2, isolation_level=None)
    try:
        try:
            conn.execute("BEGIN EXCLUSIVE")
        except sqlite3.OperationalError as e:
            problems.append(f"storage error: the probe couldn't lock the database ({e})")
            return {}
        saved, c.timeout = c.timeout, 30.0
        try:
            status, rtype, data = c.raw("GET", "/_test/state")
        except Exception as e:
            problems.append(f"storage error: no answer while the database was locked ({type(e).__name__})")
            return {"answer": "none"}
        finally:
            c.timeout = saved
    finally:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        conn.close()
    seen = {"status": status, "content_type": rtype, "body": data[:160].decode(errors="replace")}
    if status == 200:
        seen["note"] = "not forced: the build's reads don't wait for the lock (for example, WAL mode)"
    elif status < 500 or error_object(rtype, data) is None:
        problems.append(f"storage error: answered {status} with Content-Type {rtype!r}, expected a JSON error with status 500 or more")
    return seen


# ---------- the epoch ----------


def stale_epoch(clients: list, gate) -> dict:
    old, new = clients[0], clients[-1]
    problems, observed = [], {}
    try:
        first = old.reset_full()
        gate.hold("withdraw-decision", match={"id": 1}, timeout=8.0)
        t, box = _background(lambda: old.transfer(1, 1))
        if not gate.wait_for(1, 5.0):
            gate.release()
            t.join(10)
            return _result("stale-epoch", ["transfer 1 never reached withdraw-decision, so the schedule couldn't be forced"], {"old request": _describe(box)})
        second = new.reset_full()
        step = new.step(1, "Start", 2)
        gate.release()
        t.join(15)
    finally:
        gate.disarm()
    observed.update(
        {
            "old request": "POST /transfers {id 1, amount 1}, held before its withdrawal",
            "epochs": [first.get("epoch"), second.get("epoch")],
            "new run": f"reset, then Start(1, amount 2): {step[0]}",
            "old request answered": _describe(box),
        }
    )
    e0, e1 = first.get("epoch"), second.get("epoch")
    if type(e0) is not int or type(e1) is not int or e1 != e0 + 1:
        problems.append(f"reset should add 1 to the epoch: got {e0} then {e1}")
    err = box.get("error")
    if not (isinstance(err, HttpError) and err.status == 409 and (err.error_json() or {}).get("error") == "stale"):
        problems.append(f"the old request answered {_describe(box)}; expected 409 {{\"error\": \"stale\"}}")
    want = state(2, 0, [2, 0], [False, False], ["CheckAndWithdraw", "Start"])
    final = new.state_full()
    observed["state after"] = final.get("state")
    if not same(final.get("state"), want):
        problems.append(f"the old request changed the new run: state {final.get('state')}, expected {want}")
    if final.get("epoch") != e1:
        problems.append(f"/_test/state reports epoch {final.get('epoch')}, reset said {e1}")
    events = new.events()
    if len(events) != 1 or not same([events[0].get("action"), events[0].get("id"), events[0].get("state")], ["Start", 1, want]):
        problems.append(f"the new run should have one event, Start(1); it has {[(e.get('action'), e.get('id')) for e in events]}")
    return _result("stale-epoch", problems, observed)


# ---------- responses from inside the action ----------

NOT_REACHED = "the held action never reached the after-commit gate (architecture.md, section 5), so the schedule couldn't be forced"


def _held(gate, match: dict, act, interfere, timeout: float = 3.0):
    """Hold `act` at after-commit and run `interfere` while it is held.

    `interfere` returns (problems, observed). Before releasing, this also checks that the gate
    didn't time out and that `act` is still waiting: otherwise the competing request didn't really
    run in between (a gate inside the transaction makes it wait for the lock instead).
    Returns (reached, box, problems, observed).
    """
    gate.hold("after-commit", match=match, timeout=6.0)
    problems, observed = [], {}
    try:
        t, box = _background(act)
        reached = gate.wait_for(1, timeout)
        if reached:
            try:
                p, o = interfere()
            except Exception as e:
                p, o = [f"the competing request failed: {type(e).__name__}: {e}"[:200]], {}
            problems += p
            observed.update(o)
            if gate.timeouts:
                problems.append("the after-commit gate timed out while the competing request ran: is the gate inside the transaction or lock?")
            if box or not t.is_alive():
                problems.append("the held call finished before the competing request did, so the overlap didn't happen")
        gate.release()
        t.join(15)
    finally:
        gate.disarm()
    return reached, box, problems, observed


def _expect_step(client, tid, action, amount, want, label):
    """A competing step: it must answer 200 with `want`, and storage must hold `want` afterwards."""
    status, data = client.step(tid, action, amount)
    problems = []
    if status != 200 or not same(data.get("state"), want):
        problems.append(f"the competing {label} answered {status} {data}; expected 200 with {want}"[:300])
    now = client.state()
    if not same(now, want):
        problems.append(f"after the competing {label}, storage holds {now}; expected {want}")
    return problems, {"meanwhile": f"{label}: {status}", "committed meanwhile": now}


def step_response(clients: list, gate) -> dict:
    a, b = clients[0], clients[-1]
    a.reset()
    mine = state(2, 0, [2, 0], [False, False], ["CheckAndWithdraw", "Start"])
    both = state(2, 0, [2, 1], [False, False], ["CheckAndWithdraw", "CheckAndWithdraw"])
    reached, box, problems, observed = _held(
        gate, {"action": "Start", "id": 1}, lambda: a.step(1, "Start", 2),
        lambda: _expect_step(b, 2, "Start", 1, both, "Start(2, amount 1)"),
    )
    observed = {"held": "Start(1, amount 2), after its commit", **observed}
    if not reached:
        return _result("step-response", [NOT_REACHED], observed)
    got = box.get("value")
    observed["answered"] = got if got else _describe(box)
    if not got or got[0] != 200 or not same(got[1].get("state"), mine):
        problems.append(f"Start(1) answered {observed['answered']}; its own post-state is {mine}")
    events = a.events()
    if not events or not same(events[0].get("state"), mine):
        problems.append("the first event isn't Start(1)'s post-state")
    return _result("step-response", problems, observed)


def transfer_response(clients: list, gate) -> dict:
    a, b = clients[0], clients[-1]
    a.reset()

    def interfere():
        r = b.reset_full()
        problems = []
        if not same(r.get("state"), INIT) or type(r.get("epoch")) is not int:
            problems.append(f"the competing reset answered {r}; expected Init and an integer epoch")
        now = b.state_full()
        if not same(now.get("state"), INIT) or now.get("epoch") != r.get("epoch"):
            problems.append(f"after the competing reset, storage holds {now}; expected Init at epoch {r.get('epoch')}")
        return problems, {"meanwhile": "a reset: 200", "committed meanwhile": now.get("state")}

    reached, box, problems, observed = _held(gate, {"action": "Deposit", "id": 1}, lambda: a.transfer(1, 2), interfere)
    observed = {"held": "POST /transfers {id 1, amount 2}, after Deposit committed", **observed}
    if not reached:
        return _result("transfer-response", [NOT_REACHED], observed)
    observed["answered"] = _describe(box)
    got = box.get("value")
    if got is None or check_response(got, 1, 2) or got.get("ok") is not True:
        problems.append(f"answered {_describe(box)}; Deposit committed {{'id': 1, 'amount': 2, 'ok': True, 'phase': 'done'}}")
    return _result("transfer-response", problems, observed)


def reset_response(clients: list, gate) -> dict:
    a, b = clients[0], clients[-1]
    a.reset()
    after = state(2, 0, [1, 0], [False, False], ["CheckAndWithdraw", "Start"])
    reached, box, problems, observed = _held(
        gate, {"action": "Reset"}, lambda: a.reset_full(),
        lambda: _expect_step(b, 1, "Start", 1, after, "Start(1, amount 1)"),
    )
    observed = {"held": "a reset, after it committed", **observed}
    if not reached:
        return _result("reset-response", [NOT_REACHED], observed)
    got = box.get("value") or {}
    observed["answered"] = got or _describe(box)
    if not same(got.get("state"), INIT):
        problems.append(f"reset answered state {got.get('state')}; it committed Init {INIT}")
    if type(got.get("epoch")) is not int:
        problems.append(f"reset answered epoch {got.get('epoch')!r}, not an integer")
    return _result("reset-response", problems, observed)


def run(clients: list, gate, storage: str, data_dir: Path) -> list[dict]:
    plan = [
        ("api", lambda: api(clients, storage, data_dir)),
        ("stale-epoch", lambda: stale_epoch(clients, gate)),
        ("step-response", lambda: step_response(clients, gate)),
        ("transfer-response", lambda: transfer_response(clients, gate)),
        ("reset-response", lambda: reset_response(clients, gate)),
    ]
    out = []
    for name, probe in plan:
        try:
            out.append(probe())
        except Exception as e:  # a probe that can't run is a failed probe
            gate.disarm()
            out.append(_result(name, [f"couldn't run: {type(e).__name__}: {e}"[:300]], {}))
    return out
