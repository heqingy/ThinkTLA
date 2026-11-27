"""HTTP client for one build: the production API (JSON or protobuf) and the JSON test interface.

Standard library only. The protobuf codec covers exactly the messages in contract/transfer.proto.
"""

import json
import threading
import urllib.error
import urllib.request

# ---------- a minimal protobuf codec for contract/transfer.proto ----------

# field number -> (name, kind); kinds: int32, sint64, bool, string, packed int32
MESSAGES = {
    "TransferRequest": {1: ("id", "int32"), 2: ("amount", "int32")},
    "TransferResult": {1: ("id", "int32"), 2: ("amount", "int32"), 3: ("ok", "bool"), 4: ("phase", "string")},
    "Balances": {1: ("alice", "sint64"), 2: ("bob", "sint64")},
    "Invariants": {
        1: ("no_overdrafts", "bool"),
        2: ("conserved_with_in_flight", "bool"),
        3: ("alice", "sint64"),
        4: ("bob", "sint64"),
        5: ("in_flight", "sint64"),
        6: ("pending", "repeated int32"),
    },
}

DEFAULTS = {"int32": 0, "sint64": 0, "bool": False, "string": "", "repeated int32": []}


def _varint(n: int) -> bytes:
    n &= (1 << 64) - 1  # negative int32 values are sign-extended to 64 bits
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def _read_varint(buf: bytes, i: int) -> tuple[int, int]:
    shift = n = 0
    while True:
        b = buf[i]
        i += 1
        n |= (b & 0x7F) << shift
        shift += 7
        if not b & 0x80:
            return n, i


def _signed(n: int, bits: int) -> int:
    n &= (1 << bits) - 1
    return n - (1 << bits) if n >> (bits - 1) else n


def encode(message: str, values: dict) -> bytes:
    out = bytearray()
    for num, (name, kind) in MESSAGES[message].items():
        v = values.get(name, DEFAULTS[kind])
        if v == DEFAULTS[kind]:
            continue  # proto3 leaves default values out
        if kind == "int32":
            out += _varint(num << 3) + _varint(v)
        elif kind == "sint64":
            out += _varint(num << 3) + _varint((v << 1) ^ (v >> 63))
        elif kind == "bool":
            out += _varint(num << 3) + _varint(1)
        elif kind == "string":
            data = v.encode()
            out += _varint(num << 3 | 2) + _varint(len(data)) + data
        else:  # packed repeated int32
            data = b"".join(_varint(x) for x in v)
            out += _varint(num << 3 | 2) + _varint(len(data)) + data
    return bytes(out)


def decode(message: str, buf: bytes) -> dict:
    fields = MESSAGES[message]
    out = {name: (list(DEFAULTS[kind]) if kind == "repeated int32" else DEFAULTS[kind]) for name, kind in fields.values()}
    i = 0
    while i < len(buf):
        key, i = _read_varint(buf, i)
        num, wire = key >> 3, key & 7
        name, kind = fields.get(num, (None, None))
        if wire == 0:
            n, i = _read_varint(buf, i)
            if kind == "int32":
                out[name] = _signed(n, 32)
            elif kind == "sint64":
                out[name] = (n >> 1) ^ -(n & 1)
            elif kind == "bool":
                out[name] = bool(n)
            elif kind == "repeated int32":
                out[name].append(_signed(n, 32))  # unpacked form
        elif wire == 2:
            length, i = _read_varint(buf, i)
            chunk, i = buf[i : i + length], i + length
            if kind == "string":
                out[name] = chunk.decode()
            elif kind == "repeated int32":
                j = 0
                while j < len(chunk):
                    n, j = _read_varint(chunk, j)
                    out[name].append(_signed(n, 32))
        elif wire == 5:
            i += 4
        elif wire == 1:
            i += 8
        else:
            raise ValueError(f"unsupported wire type {wire}")
    return out


# ---------- HTTP ----------


class HttpError(Exception):
    def __init__(self, status: int, body: bytes, content_type: str = ""):
        super().__init__(f"HTTP {status}: {body[:200]!r}")
        self.status = status
        self.body = body
        self.content_type = content_type

    def error_json(self):
        """The body as the contract's error object, or None if it isn't one."""
        return error_object(self.content_type, self.body)


def same(a, b) -> bool:
    """Equal values of exactly the same JSON types. In Python, True == 1 and 1 == 1.0; here they
    differ, so a build that answers `"ok": 1` or `"id": true` doesn't pass for the right value."""
    if type(a) is not type(b):
        return False
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    return a == b


def check_response(r, tid: int, amount: int) -> list[str]:
    """A POST /transfers answer: its request's id and amount as integers, a boolean ok, phase "done"."""
    if not isinstance(r, dict):
        return [f"transfer {tid}: the answer isn't an object: {r!r}"[:200]]
    bad = []
    for key, want in (("id", tid), ("amount", amount)):
        if type(r.get(key)) is not int or r[key] != want:
            bad.append(f"transfer {tid}: {key} is {r.get(key)!r}, expected the integer {want}")
    if type(r.get("ok")) is not bool:
        bad.append(f"transfer {tid}: ok is {r.get('ok')!r}, not a boolean")
    if type(r.get("phase")) is not str or r["phase"] != "done":
        bad.append(f"transfer {tid}: phase is {r.get('phase')!r}, expected the string 'done'")
    return bad


def media_type(content_type: str | None) -> str:
    return (content_type or "").split(";")[0].strip().lower()


def error_object(content_type: str | None, body: bytes):
    """{"error": "<message>"} with Content-Type application/json, as architecture.md requires."""
    if media_type(content_type) != "application/json":
        return None
    try:
        obj = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    return obj if isinstance(obj, dict) and isinstance(obj.get("error"), str) and obj["error"] else None


def _request(url: str, method: str, body: bytes | None, ctype: str | None, timeout: float) -> tuple[int, str, bytes]:
    req = urllib.request.Request(url, data=body, method=method)
    if ctype:
        req.add_header("Content-Type", ctype)
        req.add_header("Accept", ctype)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.headers.get("Content-Type", ""), r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Content-Type", ""), e.read()


class Client:
    """One build process. `encoding` is "json" or "protobuf" (production API only)."""

    def __init__(self, base: str, encoding: str = "json", timeout: float = 30.0):
        self.base = base.rstrip("/")
        self.encoding = encoding
        self.timeout = timeout
        self._local = threading.local()

    @property
    def last_content_type(self) -> str:
        """The Content-Type of this thread's last response."""
        return getattr(self._local, "content_type", "")

    def raw(self, method: str, path: str, body: bytes | None = None, ctype: str | None = None) -> tuple[int, str, bytes]:
        status, rtype, data = _request(self.base + path, method, body, ctype, self.timeout)
        self._local.content_type = rtype
        return status, rtype, data

    def transfer_body(self, tid: int, amount: int) -> bytes:
        if self.encoding == "protobuf":
            return encode("TransferRequest", {"id": tid, "amount": amount})
        return json.dumps({"id": tid, "amount": amount}).encode()

    def production_type(self) -> str:
        return "application/x-protobuf" if self.encoding == "protobuf" else "application/json"

    # production API
    def _prod(self, method: str, path: str, message_in: str | None, values: dict | None, message_out: str) -> dict:
        if self.encoding == "protobuf":
            body = encode(message_in, values) if message_in else None
            status, rtype, data = self.raw(method, path, body, "application/x-protobuf")
            if status != 200:
                raise HttpError(status, data, rtype)
            if media_type(rtype) != "application/x-protobuf":
                raise HttpError(status, b"200 response with Content-Type " + rtype.encode() + b", expected application/x-protobuf", rtype)
            return decode(message_out, data)
        body = json.dumps(values).encode() if values is not None else None
        status, rtype, data = self.raw(method, path, body, "application/json" if body else None)
        if status != 200:
            raise HttpError(status, data, rtype)
        if media_type(rtype) != "application/json":
            raise HttpError(status, b"200 response with Content-Type " + rtype.encode() + b", expected application/json", rtype)
        return json.loads(data)

    def transfer(self, tid: int, amount: int) -> dict:
        return self._prod("POST", "/transfers", "TransferRequest", {"id": tid, "amount": amount}, "TransferResult")

    def balances(self) -> dict:
        return self._prod("GET", "/balances", None, None, "Balances")

    def invariants(self) -> dict:
        return self._prod("GET", "/invariants", None, None, "Invariants")

    # test interface (always JSON)
    def _test(self, method: str, path: str, values: dict | None = None) -> tuple[int, dict]:
        body = json.dumps(values).encode() if values is not None else (b"" if method == "POST" else None)
        status, _, data = self.raw(method, path, body, "application/json")
        try:
            return status, json.loads(data) if data else {}
        except (json.JSONDecodeError, UnicodeDecodeError):
            return status, {"raw": data.decode(errors="replace")}

    def reset_full(self) -> dict:
        """The whole reset response: {"state": S, "epoch": N}."""
        status, data = self._test("POST", "/_test/reset")
        if status != 200 or "state" not in data:
            raise HttpError(status, json.dumps(data).encode(), self.last_content_type)
        return data

    def reset(self) -> dict:
        return self.reset_full()["state"]

    def step(self, tid: int, action: str, amount: int | None = None) -> tuple[int, dict]:
        values = {"id": tid, "action": action}
        if amount is not None:
            values["amount"] = amount
        return self._test("POST", "/_test/step", values)

    def state_full(self) -> dict:
        """The whole state response: {"state": S, "epoch": N}."""
        status, data = self._test("GET", "/_test/state")
        if status != 200 or "state" not in data:
            raise HttpError(status, json.dumps(data).encode(), self.last_content_type)
        return data

    def state(self) -> dict:
        return self.state_full()["state"]

    def events(self) -> list[dict]:
        status, data = self._test("GET", "/_test/events")
        if status != 200 or not isinstance(data.get("events"), list):
            raise HttpError(status, json.dumps(data).encode(), self.last_content_type)
        return data["events"]

    def ready(self) -> bool:
        try:
            self.balances()
            return True
        except Exception:
            return False
