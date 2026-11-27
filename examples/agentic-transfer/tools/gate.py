"""The gate coordinator: makes requests overlap on purpose.

A build calls POST {gate_url}/arrive with {"gate", "action", "id"} at its gates (architecture.md,
section 5). The coordinator controls when things happen, never what they do. Two ways to arm it:

- arm(name, parties): a rendezvous. Hold every arrival at gate `name` until `parties` have
  arrived, then release them together. If they don't all arrive within the timeout (a gate placed
  inside a lock would do that), release them anyway and count a timeout.
- hold(name, match): hold only the arrivals that match (for example action "Deposit", id 1) until
  release() or the timeout. Every other arrival passes at once.

When nothing is armed, or the gate or filter doesn't match, an arrival answers at once.
`hits` lists the arrivals that were held (or counted) in the current arming.
"""

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Gate:
    def __init__(self):
        self._cv = threading.Condition()
        self.armed = None  # dict: name, mode, parties, timeout, match
        self.generation = 0
        self.arrived = 0
        self.hits: list[dict] = []
        self.log: list[dict] = []
        self.timeouts = 0
        self._released = False

    def _arm(self, **cfg) -> None:
        with self._cv:
            self.armed = cfg
            self.generation += 1
            self.arrived = 0
            self.hits = []
            self.log = []
            self.timeouts = 0
            self._released = False
            self._cv.notify_all()

    def arm(self, name: str, parties: int, timeout: float = 3.0) -> None:
        self._arm(name=name, mode="rendezvous", parties=parties, timeout=timeout, match=None)

    def hold(self, name: str, match: dict | None = None, timeout: float = 5.0) -> None:
        self._arm(name=name, mode="hold", parties=None, timeout=timeout, match=match or {})

    def release(self) -> None:
        with self._cv:
            self._released = True
            self._cv.notify_all()

    def disarm(self) -> None:
        with self._cv:
            self.armed = None
            self._released = True
            self._cv.notify_all()

    def wait_for(self, n: int, timeout: float) -> bool:
        """Wait until n arrivals have been held or counted in the current arming."""
        deadline = time.monotonic() + timeout
        with self._cv:
            while self.arrived < n:
                left = deadline - time.monotonic()
                if left <= 0:
                    return False
                self._cv.wait(left)
            return True

    def arrive(self, name, tid, action=None) -> dict:
        with self._cv:
            entry = {"gate": name, "action": action, "id": tid, "t": time.monotonic()}
            self.log.append(entry)
            cfg = self.armed
            if not cfg or cfg["name"] != name:
                return {"released": True, "armed": False}
            if cfg["mode"] == "hold" and any(entry.get(k) != v for k, v in cfg["match"].items()):
                return {"released": True, "armed": False}
            gen = self.generation
            self.arrived += 1
            self.hits.append(entry)
            self._cv.notify_all()
            deadline = time.monotonic() + cfg["timeout"]

            def done():
                if self.generation != gen or not self.armed or self._released:
                    return True
                return cfg["mode"] == "rendezvous" and self.arrived >= cfg["parties"]

            while not done():
                left = deadline - time.monotonic()
                if left <= 0:
                    self.timeouts += 1
                    return {"released": True, "armed": True, "timed_out": True}
                self._cv.wait(left)
            return {"released": True, "armed": True, "timed_out": False}


def serve(gate: Gate) -> tuple[ThreadingHTTPServer, str]:
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            if self.path != "/arrive":
                self.send_error(404)
                return
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            data = json.dumps(gate.arrive(body.get("gate"), body.get("id"), body.get("action"))).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"
