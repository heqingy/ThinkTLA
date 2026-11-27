"""Running TLC: check the jar, translate PlusCal, model-check, and read TLC's state graph."""

import hashlib
import re
import shutil
import subprocess
from pathlib import Path

JAR_SHA256 = "fdffef247f563ef6edbfd44958d2a82db79e7564e07cb673262d896353fa6713"
JAR_URL = "https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar"

# What TLC reports for spec/WireTransferFixed.tla with spec/WireTransferFixedCheck.cfg.
# If the spec or TLC changes, these change, and check.py stops instead of testing a different model.
PINNED = {"generated": 104, "distinct": 61, "depth": 7, "edges": 96, "stuttering": 7}


class ToolError(Exception):
    pass


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_jar(jar: Path) -> str:
    if not jar.is_file():
        raise ToolError(f"TLC not found at {jar}. Download it next to this README:\n  curl -LO {JAR_URL}\nor pass --tlc PATH.")
    got = sha256(jar)
    if got != JAR_SHA256:
        raise ToolError(
            f"{jar} has sha256 {got},\nbut these results were recorded with {JAR_SHA256}.\n"
            "The v1.8.0 release is a rolling build, so a newer download can differ. Pass --any-tlc to run anyway."
        )
    return got


def java_version() -> str:
    if not shutil.which("java"):
        raise ToolError("Java not found. TLC needs Java 11 or newer.")
    out = subprocess.run(["java", "-version"], capture_output=True, text=True)
    return (out.stderr or out.stdout).splitlines()[0]


def run_tlc(jar: Path, cwd: Path, config: str, module: str, extra: list[str] | None = None) -> tuple[list[str], str]:
    cmd = ["java", "-XX:+UseParallelGC", "-jar", str(jar.resolve()), "-workers", "1", "-noGenerateSpecTE", "-cleanup"]
    cmd += extra or []
    cmd += ["-config", config, module]
    out = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    return cmd, out.stdout + out.stderr


def translate(jar: Path, cwd: Path, module: str) -> list[str]:
    cmd = ["java", "-cp", str(jar.resolve()), "pcal.trans", "-nocfg", module]
    out = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if "Translation completed" not in out.stdout:
        raise ToolError(f"pcal.trans failed on {module}:\n{out.stdout}{out.stderr}")
    old = cwd / Path(module).with_suffix(".old").name
    old.unlink(missing_ok=True)
    return cmd


def version_line(output: str) -> str:
    m = re.search(r"^TLC2 Version .*$", output, re.M)
    return m.group(0) if m else "unknown"


def counts(output: str) -> dict:
    m = re.search(r"(\d+) states generated, (\d+) distinct states found, (\d+) states left on queue", output)
    d = re.search(r"The depth of the complete state graph search is (\d+)", output)
    if not m:
        return {}
    return {"generated": int(m[1]), "distinct": int(m[2]), "left": int(m[3]), "depth": int(d[1]) if d else None}


def first_error(output: str) -> str | None:
    """TLC's first error line, such as "Error: Deadlock reached.", or None."""
    for line in output.splitlines():
        if line.startswith("Error:"):
            return line
    return None


# ---------- TLC's state graph (-dump dot,actionlabels) ----------

_NODE = re.compile(r'^(-?\d+) \[label="((?:[^"\\]|\\.)*)"(.*)\];?$', re.M)
_EDGE = re.compile(r'^(-?\d+) -> (-?\d+) \[label="([A-Za-z]+)\((\d+)\)"', re.M)


def _value(text: str):
    text = text.strip()
    if text.startswith("<<"):
        return [_value(x) for x in _split(text[2:-2])] if text[2:-2].strip() else []
    if text.startswith("["):
        out = {}
        for part in _split(text[1:-1]):
            k, v = part.split("|->")
            out[k.strip()] = _value(v)
        return out
    if text in ("TRUE", "FALSE"):
        return text == "TRUE"
    if text.startswith('"'):
        return text[1:-1]
    return int(text)


def _split(text: str) -> list[str]:
    """Split on top-level commas. Brackets are [ ], << and >> (the > in |-> is not one)."""
    parts, depth, cur, i = [], 0, "", 0
    while i < len(text):
        two = text[i : i + 2]
        if two in ("<<", ">>"):
            depth += 1 if two == "<<" else -1
            cur += two
            i += 2
            continue
        ch = text[i]
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
        i += 1
    if cur.strip():
        parts.append(cur)
    return parts


def parse_state(label: str) -> dict:
    """A TLC state label ("/\\ balance = [...]\\n/\\ ok = <<...>>") as the projection's JSON shape."""
    text = label.replace("\\n", "\n").replace('\\"', '"').replace("\\\\", "\\")
    state = {}
    for line in text.splitlines():
        line = line.strip()
        if not line.startswith("/\\"):
            continue
        name, value = line[2:].split("=", 1)
        state[name.strip()] = _value(value)
    return state


def read_graph(dot: Path) -> tuple[str, dict, list, int]:
    """(initial node, {node: state}, [(src, dst, action, id)], number of stuttering edges)."""
    src = dot.read_text()
    nodes, init = {}, None
    for m in _NODE.finditer(src):
        nodes[m[1]] = parse_state(m[2])
        if "style = filled" in m[3]:
            init = m[1]
    edges = [(m[1], m[2], m[3], int(m[4])) for m in _EDGE.finditer(src)]
    # Terminating has no process argument in the label; count it separately.
    stutter = len(re.findall(r'^(-?\d+) -> \1 \[label="Terminating"', src, re.M))
    if init is None:
        raise ToolError("no initial state in the TLC dump")
    return init, nodes, edges, stutter
