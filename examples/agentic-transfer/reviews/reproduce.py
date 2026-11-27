# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Independent review probes. Run against a scratch copy; see reviews/tools.md.

No shipped implementation is changed. Mutation probes create their copies in /tmp.
Updated for the epoch-aware Round 2 tools.
The Python observation probe schedules another action at an existing function boundary.
"""
import argparse
import concurrent.futures as futures
import copy
import importlib.util
import json
from pathlib import Path
import sqlite3
import socket
import shutil
import urllib.error
import urllib.request
import sys
import tempfile
import threading
import time

sys.dont_write_bytecode = True
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--root", type=Path, required=True, help="scratch copy under /tmp")
parser.add_argument("--tlc", type=Path, default=Path("/tmp/tla-tools/tla2tools.jar"))
sub = parser.add_subparsers(dest="probe", required=True)
stress_args = sub.add_parser("stress")
stress_args.add_argument("variant")
stress_args.add_argument("--cycles", type=int, default=200)
stress_args.add_argument("--reset-race", action="store_true")
stress_args.add_argument("--processes", type=int, help="override process count for extra cross-process stress")
epoch_args = sub.add_parser("reset-epoch")
epoch_args.add_argument("variant")
for name in ("boundaries", "http-errors"):
    sub.add_parser(name).add_argument("variant")
for name in ("python-observation", "projection", "trace", "scenarios", "rust-test-error", "after-commit-control"):
    sub.add_parser(name)
args = parser.parse_args()
ROOT = args.root.resolve()
if not ROOT.is_relative_to(Path("/tmp").resolve()):
    parser.error("--root must be a scratch copy under /tmp")
sys.path.insert(0, str(ROOT / "tools"))
import check
import gen_conformance
import scenarios
import probes
import tlc
import trace2tla
from client import HttpError, error_object
from gate import Gate, serve


def emit(label, value):
    print(label, json.dumps(value, sort_keys=True), flush=True)


def load_python(path):
    spec = importlib.util.spec_from_file_location("reviewed_server", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def graph():
    return tlc.read_graph(ROOT / "evidence/build/python-sqlite-json/spec/graph.dot")


class Servers:
    def __init__(self, name, gate_url="", vdir=None):
        self.vdir = vdir or ROOT / "variants" / name
        self.variant = json.loads((self.vdir / "variant.json").read_text())
        self.gate_url = gate_url
        self.procs = []

    def __enter__(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="transfer-review-")
        self.path = Path(self.tmp.name)
        run = self.variant["run"].copy()
        if not self.gate_url:
            index = run.index("--gate-url")
            del run[index:index + 2]
        try:
            self.procs, self.clients, _ = check.start(
                run, self.variant["modes"]["fixed"], getattr(args, "processes", None) or self.variant["processes"],
                self.vdir, self.path / "data", self.gate_url, self.path / "logs",
                self.variant["encoding"],
            )
        except BaseException:
            self.tmp.cleanup()
            raise
        return self

    def __exit__(self, *exc):
        check.stop(self.procs)
        self.tmp.cleanup()


def send_transfer(client, tid, amount):
    try:
        return 200, client.transfer(tid, amount)
    except HttpError as error:
        return error.status, error.error_json() or {"invalid_error": error.body.decode(errors="replace"), "content_type": error.content_type}
    except Exception as error:
        return 0, str(error)


def stress():
    init, nodes, edges, _ = graph()
    counts, bad, invariant_bad, event_bad, errors = {}, [], [], [], []
    stale_responses = 0
    completed = 0
    with Servers(args.variant) as servers, futures.ThreadPoolExecutor(max_workers=8) as pool:
        main = servers.clients[0]
        for cycle in range(args.cycles):
            try:
                initial = main.reset_full()
                barrier = threading.Barrier(8)

                def send(index):
                    barrier.wait()
                    amount = 1 + (cycle + index // 2) % 2
                    tid = 1 + index % 2
                    status, body = send_transfer(servers.clients[index % len(servers.clients)], tid, amount)
                    return status, body, {"id": tid, "amount": amount}

                def reset():
                    barrier.wait()
                    time.sleep((cycle % 5) * .0003)
                    try:
                        return 200, main.reset_full(), "reset"
                    except Exception as error:
                        return 0, str(error), "reset"

                pending = [pool.submit(send, i) for i in range(7 if args.reset_race else 8)]
                if args.reset_race:
                    pending.append(pool.submit(reset))
                results = [f.result() for f in pending]
                for status, body, request in results:
                    key = f"reset:{status}" if request == "reset" else str(status)
                    counts[key] = counts.get(key, 0) + 1
                    wrong = status not in (200, 409)
                    if request != "reset" and status == 200:
                        wrong |= bool(scenarios.response_problems([(request["id"], request["amount"])], {request["id"]: body}))
                    if request == "reset" and status == 200:
                        wrong |= body != {"state": nodes[init], "epoch": initial["epoch"] + 1}
                    if status == 409:
                        wrong |= not isinstance(body, dict) or not isinstance(body.get("error"), str)
                        if isinstance(body, dict) and body.get("error") == "stale":
                            stale_responses += 1
                            wrong |= not args.reset_race
                    if wrong and len(bad) < 5:
                        bad.append({"cycle": cycle, "request": request, "status": status, "body": body})
                sample = main.invariants()
                if not sample["no_overdrafts"] or not sample["conserved_with_in_flight"]:
                    if len(invariant_bad) < 5:
                        invariant_bad.append({"cycle": cycle, "sample": sample})
                events = main.events()
                state, why = nodes[init], None
                for event in events:
                    allowed = [nodes[v] for u, v, a, t in edges
                               if nodes[u] == state and a == event["action"] and t == event["id"]]
                    if event["state"] not in allowed:
                        why = f"unmatched event {event}"
                        break
                    state = event["state"]
                if not args.reset_race and len(events) != 6:
                    why = f"events={len(events)}, expected 6"
                final = main.state_full()
                if final["epoch"] != initial["epoch"] + int(args.reset_race):
                    why = "wrong final epoch"
                if any(a["seq"] >= b["seq"] for a, b in zip(events, events[1:])):
                    why = "event sequences not increasing"
                if state != final["state"]:
                    why = "last event (or Init) differs from final /_test/state"
                if why and len(event_bad) < 5:
                    event_bad.append({"cycle": cycle, "error": why})
                completed += 1
            except Exception as error:
                errors.append({"cycle": cycle, "error": str(error)})
                break
    emit("stress", {"variant": args.variant, "reset_race": args.reset_race,
                    "cycles_completed": completed, "status_counts": counts, "stale_responses": stale_responses,
                    "bad_responses": bad, "invariant_failures": invariant_bad,
                    "event_failures": event_bad, "errors": errors})


def reset_epoch():
    gate = Gate()
    httpd, url = serve(gate)
    try:
        with Servers(args.variant, url) as servers:
            main = servers.clients[0]
            first = main.reset_full()
            gate.hold("withdraw-decision", match={"id": 1}, timeout=10)
            with futures.ThreadPoolExecutor(max_workers=1) as pool:
                pending = pool.submit(send_transfer, main, 1, 1)
                try:
                    if not gate.wait_for(1, 5):
                        raise RuntimeError("old request never reached its gate")
                    emit("old request", {"id": 1, "amount": 1})
                    second = servers.clients[-1].reset_full()
                    emit("new epoch Start(1,2)", servers.clients[-1].step(1, "Start", 2))
                    before = main.state_full(), main.events()
                finally:
                    gate.release()
                result = pending.result(timeout=10)
                emit("old request response", result)
                emit("new run unchanged", before == (main.state_full(), main.events()))
                emit("epochs", [first["epoch"], second["epoch"]])
                assert result == (409, {"error": "stale"})
                assert before == (main.state_full(), main.events())
                assert second["epoch"] == first["epoch"] + 1
    finally:
        gate.disarm()
        httpd.shutdown()
        httpd.server_close()


def python_observation():
    module = load_python(ROOT / "variants/python-sqlite-json/server.py")
    with tempfile.TemporaryDirectory(prefix="python-observation-") as tmp:
        db = module.init_db(Path(tmp))
        service, other = module.Service(db, None, None), module.Service(db, None, None)
        after = service.after

        def interleaved_after(action, tid, captured):
            if action == "Start" and tid == 1:
                other.start(other.epoch(), 2, 1)
            if action == "Deposit" and tid == 1:
                other.reset()
            return after(action, tid, captured)

        service.after = interleaved_after
        returned = service.step(1, "Start", 2)
        committed = service.events()[0]["state"]
        emit("Start(1) committed", committed)
        emit("Start(1) returned", returned)
        emit("later state", other.state())
        assert returned == committed and returned != other.state()["state"]
        service.reset()
        result = service.transfer(1, 2)
        emit("transfer after reset", result)
        assert result == {"id": 1, "amount": 2, "ok": True, "phase": "done"}


def projection():
    source = (ROOT / "variants/python-sqlite-json/server.py").read_text()
    assert 'balance = balance + ?' in source and '"bob": balance["bob"]' in source
    source = source.replace('balance = balance + ?', 'balance = balance + 0 * ?')
    source = source.replace('"bob": balance["bob"]',
                            '"bob": 2 - balance["alice"] - sum(a for a, k, p in rows if k and p == "checked")')
    with tempfile.TemporaryDirectory(prefix="wrong-projection-") as tmp:
        path = Path(tmp)
        (path / "server.py").write_text(source)
        module = load_python(path / "server.py")
        service = module.Service(module.init_db(path), None, None)

        class Adapter:
            reset = staticmethod(lambda: service.reset()["state"])
            state = staticmethod(lambda: service.state()["state"])
            events = staticmethod(service.events)
            last_content_type = "application/json"

            def step(self, tid, action, amount=None):
                try:
                    return 200, {"state": service.step(tid, action, amount)}
                except module.Disabled as error:
                    return 409, {"error": str(error)}

        emit("wrong projection conformance", gen_conformance.run(Adapter(), *graph()[:3]))
        service.reset()
        service.transfer(1, 2)
        emit("projected", service.state())
        emit("stored", service.balances())
        emit("independent invariants", service.invariants())


def trace():
    report = json.loads((ROOT / "evidence/python-sqlite-json/report.json").read_text())
    recorded = report["modes"]["fixed"]["scenarios"][0]["recorded"]
    events, initial = recorded["events"], recorded["initial"]
    bad = copy.deepcopy(events)
    bad.append({"seq": bad[-1]["seq"] + 1, "action": "Deposit", "id": 1,
                "state": copy.deepcopy(bad[-1]["state"])})
    wrongseq = copy.deepcopy(events)
    for event in wrongseq:
        event["seq"] = 1
    with tempfile.TemporaryDirectory(prefix="trace-probes-") as tmp:
        for label, records in (("valid", events), ("bad_suffix", bad),
                               ("duplicate_seq", wrongseq), ("empty", [])):
            result = trace2tla.check(args.tlc, ROOT / "evidence/build/python-sqlite-json/spec",
                                     Path(tmp) / label, initial, records)
            emit(label, {k: v for k, v in result.items() if k != "output_tail"})


def scenario_probes():
    with Servers("python-sqlite-json") as servers, tempfile.TemporaryDirectory(prefix="scenario-probes-") as tmp:
        class Wrapper:
            def __init__(self, client, kind):
                self.client, self.kind = client, kind

            def __getattr__(self, key):
                return getattr(self.client, key)

            def events(self):
                events = self.client.events()
                if self.kind == "empty_events":
                    return []
                if self.kind == "prefix_events":
                    return events[:2]
                if self.kind == "duplicate_seq":
                    for event in events:
                        event["seq"] = 1
                return events

            def invariants(self):
                if self.kind == "unavailable_invariants":
                    raise RuntimeError("invariants unavailable")
                return self.client.invariants()

            def transfer(self, tid, amount):
                result = self.client.transfer(tid, amount)
                if self.kind == "wrong_response":
                    result.update(id=99, amount=99, phase="started")
                if self.kind == "boolean_response":
                    if result["id"] == 1:
                        result["id"] = True
                    if result["amount"] == 1:
                        result["amount"] = True
                return result

        for kind in ("empty_events", "prefix_events", "duplicate_seq", "unavailable_invariants", "wrong_response", "boolean_response", "absent_gate"):
            scenario = dict(scenarios.SCENARIOS[2])
            if kind == "absent_gate":
                scenario = dict(scenarios.SCENARIOS[0])
            gate = Gate()  # Servers has no --gate-url, deliberately.
            result = scenarios.run_one(scenario, [Wrapper(servers.clients[0], kind)], gate,
                                       args.tlc, ROOT / "evidence/build/python-sqlite-json/spec", Path(tmp) / kind)
            emit(kind, {"passed": result["passed"], "outcome": result["outcome"],
                        "trace": result["trace"], "runtime": result["runtime"],
                        "responses": result["recorded"]["responses"], "gate_arrivals": gate.arrived,
                        "failed": result["failed"], "checks": result["checks"]})


def rust_test_error():
    with Servers("rust-sqlite-protobuf") as servers:
        conn = sqlite3.connect(servers.path / "data/transfer.db")
        try:
            conn.execute("BEGIN EXCLUSIVE")
            try:
                urllib.request.urlopen(servers.clients[0].base + "/_test/state", timeout=15)
            except urllib.error.HTTPError as error:
                emit("test error", {"status": error.code,
                                    "content_type": error.headers.get("Content-Type"),
                                    "body": error.read().decode()})
        finally:
            conn.rollback()
            conn.close()


def boundaries():
    gate = Gate()
    httpd, url = serve(gate)
    try:
        with Servers(args.variant, url) as servers:
            a, b = servers.clients[0], servers.clients[-1]
            for function in (probes.step_response, probes.transfer_response, probes.reset_response):
                result = function(servers.clients, gate)
                emit(result["name"], result)
                assert result["passed"]
            # A stale Deposit must also fail, not just the withdrawal covered by check.py.
            a.reset()
            gate.hold("after-commit", match={"action": "CheckAndWithdraw", "id": 1}, timeout=10)
            with futures.ThreadPoolExecutor(max_workers=2) as pool:
                pending = pool.submit(send_transfer, a, 1, 1)
                try:
                    assert gate.wait_for(1, 5)
                    b.reset()
                    assert b.step(1, "Start", 2)[0] == 200
                    replacement = pool.submit(b.step, 1, "CheckAndWithdraw")
                    assert gate.wait_for(2, 5)
                    # Both withdrawals committed in their own epochs; both wait outside their locks.
                    before = b.state_full(), b.events()
                finally:
                    gate.release()
                assert replacement.result(timeout=10)[0] == 200
                result = pending.result(timeout=10)
                emit("stale Deposit", {"response": result, "unchanged": before == (b.state_full(), b.events()), "timeouts": gate.timeouts})
                assert result == (409, {"error": "stale"})
                assert before == (b.state_full(), b.events()) and gate.timeouts == 0
            gate.disarm()
    finally:
        gate.disarm()
        httpd.shutdown()
        httpd.server_close()


def http_errors():
    with Servers(args.variant) as servers:
        client = servers.clients[0]
        port = int(client.base.rsplit(":", 1)[1])
        for request in (b'OPTIONS / HTTP/1.1', b"M'ETH / HTTP/1.1"):
            with socket.create_connection(("127.0.0.1", port), timeout=5) as connection:
                connection.sendall(request + b"\r\nHost: localhost\r\nConnection: close\r\n\r\n")
                response = b""
                while chunk := connection.recv(4096):
                    response += chunk
            head, _, body = response.partition(b"\r\n\r\n")
            headers = dict(line.split(b":", 1) for line in head.split(b"\r\n")[1:] if b":" in line)
            content_type = next((v.strip().decode() for k, v in headers.items() if k.lower() == b"content-type"), "")
            emit("HTTP error", {"request": request.decode(), "status": head.split(b"\r\n")[0].decode(),
                                "content_type": content_type, "body": body.decode(errors="replace"),
                                "valid_json_error": error_object(content_type, body) is not None})


def after_commit_control():
    gate = Gate()
    httpd, url = serve(gate)
    try:
        with tempfile.TemporaryDirectory(prefix="early-after-commit-") as tmp:
            variant = Path(tmp) / "python-sqlite-json"
            shutil.copytree(ROOT / "variants/python-sqlite-json", variant,
                            ignore=shutil.ignore_patterns("__pycache__", ".venv"))
            source = variant / "server.py"
            text = source.read_text()
            line = '        return self.after("Start", tid, state)'
            assert text.count(line) == 1
            # Move the gate inside the transaction, before COMMIT. No other mutation.
            source.write_text(text.replace(line, '    ' + line))
            with Servers("python-sqlite-json", url, vdir=variant) as servers:
                result = probes.step_response(servers.clients, gate)
                emit("early after-commit gate", result)
                emit("gate timeouts", gate.timeouts)
    finally:
        gate.disarm()
        httpd.shutdown()
        httpd.server_close()


{"stress": stress, "reset-epoch": reset_epoch, "python-observation": python_observation,
 "projection": projection, "trace": trace, "scenarios": scenario_probes,
 "rust-test-error": rust_test_error, "boundaries": boundaries, "http-errors": http_errors,
 "after-commit-control": after_commit_control}[args.probe]()
