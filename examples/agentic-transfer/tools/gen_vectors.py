# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Test vectors from TLC: spec/vectors.json, which every build's unit tests run.

    uv run --python 3.12 tools/gen_vectors.py [--tlc PATH]

Everything in the file comes from TLC's state graphs, so the unit tests check the code against the
spec, not against what someone wrote down:

- edges: every non-stuttering edge of WireTransferFixed's graph (two transfers, amounts 1 or 2),
  each as a shortest path from Init, the step, and the projected state before and after it;
- refusals: from every state, every step the spec doesn't allow, with the state it must keep;
- failure_paths: named schedules. `overdraft` is TLC's counterexample to NoOverdrafts on the
  unfixed WireTransfer.tla. Each path comes twice: `split`, the unfixed spec's steps (Check and
  Withdraw apart), and `fixed`, the same schedule in WireTransferFixed, where each Check(t) becomes
  CheckAndWithdraw(t) and Withdraw(t) disappears. Every step of both is an edge of TLC's graph.

The output is deterministic: no timestamps, and everything is ordered by content, not by TLC's
fingerprints. tools/check.py regenerates it and fails if the committed file differs.
"""

import argparse
import hashlib
import json
import shutil
import sys
from collections import deque
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import tlc  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "spec" / "vectors.json"
FORMAT = "wire-transfer-vectors/1"
RANK = {"Start": 0, "Check": 1, "CheckAndWithdraw": 1, "Withdraw": 2, "Deposit": 3}
FIXED_ACTIONS = ("Start", "CheckAndWithdraw", "Deposit")

# Written schedules for the two scenarios check.py also runs over HTTP. Each is checked step by
# step against TLC's graphs below; only `overdraft` comes straight from a TLC counterexample.
WRITTEN = {
    "both-fit": [("Start", 1, 1), ("Start", 2, 1), ("Check", 1), ("Check", 2), ("Withdraw", 1), ("Withdraw", 2), ("Deposit", 1), ("Deposit", 2)],
    "sequential-refusal": [("Start", 1, 2), ("Check", 1), ("Withdraw", 1), ("Deposit", 1), ("Start", 2, 1), ("Check", 2), ("Withdraw", 2), ("Deposit", 2)],
}
ABOUT = {
    "overdraft": "TLC's counterexample to NoOverdrafts on WireTransfer.tla: both transfers pass the check before either withdraws",
    "both-fit": "both transfers want 1 and overlap; there is enough for both (the overlap-both-fit scenario)",
    "sequential-refusal": "transfer 1 takes 2, then transfer 2 asks for 1 (the sequential-refusal scenario)",
}


def key(x) -> str:
    return json.dumps(x, sort_keys=True, separators=(",", ":"))


def step_of(src: dict, dst: dict, action: str, tid: int) -> dict:
    s = {"action": action, "id": tid}
    if action == "Start":
        s["amount"] = dst["amount"][tid - 1]
    return s


def step_rank(step: dict) -> tuple:
    return (RANK[step["action"]], step["id"], step.get("amount", 0))


def ordered(s: dict) -> dict:
    """A state with its fields in the contract's order (architecture.md, section 3)."""
    return {k: s[k] for k in ("balance", "amount", "ok", "pc")}


def canonical(graph) -> tuple[dict, dict, list]:
    """(init state, {state key: state}, [(src key, dst key, step)]) from TLC's graph, keyed by content."""
    init, nodes, edges, _ = graph
    nodes = {n: ordered(s) for n, s in nodes.items()}
    states = {key(s): s for s in nodes.values()}
    out = []
    for src, dst, action, tid in edges:
        out.append((key(nodes[src]), key(nodes[dst]), step_of(nodes[src], nodes[dst], action, tid)))
    out.sort(key=lambda e: (e[0], step_rank(e[2]), e[1]))
    return nodes[init], states, out


def shortest_paths(init_key: str, edges: list) -> dict:
    """state key -> the shortest path of steps from Init, ties broken by step order."""
    by_src = {}
    for e in edges:
        by_src.setdefault(e[0], []).append(e)
    paths = {init_key: []}
    queue = deque([init_key])
    while queue:
        u = queue.popleft()
        for src, dst, step in sorted(by_src.get(u, []), key=lambda e: (step_rank(e[2]), e[1])):
            if dst not in paths:
                paths[dst] = paths[u] + [step]
                queue.append(dst)
    return paths


def walk(init: dict, states: dict, edges: list, steps: list[dict]) -> list[dict]:
    """The states after each step; every step must be an edge of the graph."""
    index = {(e[0], key(e[2])): e[1] for e in edges}
    cur, out = key(init), []
    for i, step in enumerate(steps):
        nxt = index.get((cur, key(step)))
        if nxt is None:
            raise tlc.ToolError(f"step {i + 1}, {step}, isn't an edge of TLC's graph from {states[cur]}")
        cur = nxt
        out.append(states[cur])
    return out


def no_overdrafts(s: dict) -> bool:
    return all(v >= 0 for v in s["balance"].values())


def conserved(s: dict) -> bool:
    flight = sum(a for a, ok, pc in zip(s["amount"], s["ok"], s["pc"]) if ok and pc == "Deposit")
    return s["balance"]["alice"] + s["balance"]["bob"] + flight == 2


def to_fixed(split: list[dict]) -> list[dict]:
    """Check(t) becomes CheckAndWithdraw(t), at the check; Withdraw(t) disappears."""
    out = []
    for s in split:
        if s["action"] == "Check":
            out.append({"action": "CheckAndWithdraw", "id": s["id"]})
        elif s["action"] != "Withdraw":
            out.append(dict(s))
    return out


def counterexample(output: str) -> list[dict]:
    """The states of TLC's error trace, in order."""
    blocks, cur = [], None
    for line in output.splitlines():
        if line.startswith("State ") and ":" in line:
            cur = []
            blocks.append(cur)
        elif cur is not None and line.startswith("/\\ "):
            cur.append(line)
        elif cur is not None and line.strip() == "":
            cur = None
    return [tlc.parse_state("\n".join(b)) for b in blocks if b]


def steps_between(states: list[dict]) -> list[dict]:
    """The spec step between each pair of states: the process whose pc moved, and its old label."""
    out = []
    for a, b in zip(states, states[1:]):
        moved = [t for t in (1, 2) if a["pc"][t - 1] != b["pc"][t - 1]]
        if len(moved) != 1:
            raise tlc.ToolError(f"can't tell which process moved between {a} and {b}")
        out.append(step_of(a, b, a["pc"][moved[0] - 1], moved[0]))
    return out


def run_graph(jar: Path, work: Path, module: str, config: str) -> tuple:
    cmd, out = tlc.run_tlc(jar, work, config, module, ["-dump", "dot,actionlabels", module[:-4] + "-graph"])
    if "No error has been found" not in out:
        raise tlc.ToolError(f"TLC found an error dumping {module} with {config}:\n{tlc.first_error(out)}")
    return tlc.read_graph(work / (module[:-4] + "-graph.dot")), tlc.version_line(out)


def generate(jar: Path, work: Path) -> dict:
    work.mkdir(parents=True, exist_ok=True)
    for name in ("WireTransfer.tla", "WireTransferFixed.tla", "WireTransfer.cfg", "WireTransferGraph.cfg", "WireTransferFixedCheck.cfg"):
        shutil.copy(ROOT / "spec" / name, work / name)
    for module in ("WireTransfer.tla", "WireTransferFixed.tla"):
        tlc.translate(jar, work, module)

    fixed_graph, version = run_graph(jar, work, "WireTransferFixed.tla", "WireTransferFixedCheck.cfg")
    split_graph, _ = run_graph(jar, work, "WireTransfer.tla", "WireTransferGraph.cfg")
    _, out = tlc.run_tlc(jar, work, "WireTransfer.cfg", "WireTransfer.tla")
    if "Invariant NoOverdrafts is violated" not in out:
        raise tlc.ToolError("TLC didn't find the overdraft in WireTransfer.tla")
    trace = [ordered(s) for s in counterexample(out)]

    init, states, edges = canonical(fixed_graph)
    paths = shortest_paths(key(init), edges)
    if len(states) != tlc.PINNED["distinct"] or len(edges) != tlc.PINNED["edges"]:
        raise tlc.ToolError(f"the bounded model changed: {len(states)} states, {len(edges)} edges")

    vec_edges = []
    for src, dst, step in edges:
        vec_edges.append({"path": paths[src], "step": step, "before": states[src], "after": states[dst]})
    vec_edges.sort(key=lambda v: (len(v["path"]), key(v["path"]), step_rank(v["step"]), key(v["after"])))

    allowed = {(src, step["action"], step["id"]) for src, _, step in edges}
    refusals = []
    for k in sorted(states, key=lambda k: (len(paths[k]), key(paths[k]))):
        for action in FIXED_ACTIONS:
            for tid in (1, 2):
                if (k, action, tid) in allowed:
                    continue
                step = {"action": action, "id": tid}
                if action == "Start":
                    step["amount"] = 1
                refusals.append({"path": paths[k], "step": step, "state": states[k]})

    s_init, s_states, s_edges = canonical(split_graph)
    if trace[0] != s_init:
        raise tlc.ToolError("the counterexample doesn't start at Init")
    schedules = {"overdraft": steps_between(trace)}
    for name, raw in WRITTEN.items():
        schedules[name] = [dict(zip(("action", "id", "amount"), s)) for s in raw]

    failure_paths = []
    for name, split_steps in schedules.items():
        split_states = walk(s_init, s_states, s_edges, split_steps)
        fixed_steps = to_fixed(split_steps)
        fixed_states = walk(init, states, edges, fixed_steps)
        bad = [i + 1 for i, s in enumerate(split_states) if not no_overdrafts(s)]
        entry = {
            "name": name,
            "about": ABOUT[name],
            "source": "TLC counterexample" if name == "overdraft" else "written schedule, every step checked against TLC's graphs",
            "split": {
                "spec": "WireTransfer.tla",
                "steps": split_steps,
                "after": [{"balance": s["balance"], "ok": s["ok"]} for s in split_states],
                "violates": {"NoOverdrafts": bad[0]} if bad else {},
            },
            "fixed": {
                "spec": "WireTransferFixed.tla",
                "steps": fixed_steps,
                "states": fixed_states,
                "declined": [s["id"] for s, after in zip(fixed_steps, fixed_states) if s["action"] == "CheckAndWithdraw" and not after["ok"][s["id"] - 1]],
            },
        }
        if not all(no_overdrafts(s) and conserved(s) for s in fixed_states):
            raise tlc.ToolError(f"{name}: the fixed schedule breaks an invariant")
        failure_paths.append(entry)
    if not failure_paths[0]["split"]["violates"]:
        raise tlc.ToolError("the overdraft schedule doesn't overdraw")

    for i, v in enumerate(vec_edges):
        v["name"] = f"edge-{i + 1:03d}"
    for i, r in enumerate(refusals):
        r["name"] = f"refusal-{i + 1:03d}"
    return {
        "format": FORMAT,
        "generated_by": "tools/gen_vectors.py",
        "tlc": version,
        "specs": {n: tlc.sha256(ROOT / "spec" / n) for n in ("WireTransfer.tla", "WireTransferFixed.tla")},
        "counts": {"states": len(states), "edges": len(vec_edges), "refusals": len(refusals), "failure_paths": len(failure_paths)},
        "init": init,
        "edges": [{"name": v["name"], **{k: v[k] for k in ("path", "step", "before", "after")}} for v in vec_edges],
        "refusals": [{"name": r["name"], **{k: r[k] for k in ("path", "step", "state")}} for r in refusals],
        "failure_paths": failure_paths,
    }


def dumps(vectors: dict) -> str:
    """One vector per line, so the file reads in a viewer and diffs cleanly."""
    c = lambda x: json.dumps(x, separators=(", ", ": "))  # noqa: E731
    lines = ["{"]
    for k in ("format", "generated_by", "tlc", "specs", "counts", "init"):
        lines.append(f'  "{k}": {c(vectors[k])},')
    for k in ("edges", "refusals", "failure_paths"):
        lines.append(f'  "{k}": [')
        items = vectors[k]
        lines += [f"    {c(v)}{',' if i + 1 < len(items) else ''}" for i, v in enumerate(items)]
        lines.append("  ]" + ("," if k != "failure_paths" else ""))
    lines.append("}")
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tlc", default="tla2tools.jar")
    ap.add_argument("--any-tlc", action="store_true")
    args = ap.parse_args()
    jar = Path(args.tlc)
    if not jar.is_file() and (ROOT / args.tlc).is_file():
        jar = ROOT / args.tlc
    try:
        if not args.any_tlc:
            tlc.check_jar(jar)
        work = ROOT / "evidence" / "build" / "vectors"
        shutil.rmtree(work, ignore_errors=True)
        text = dumps(generate(jar, work))
    except tlc.ToolError as e:
        print(e)
        return 2
    OUT.write_text(text)
    v = json.loads(text)
    print(f"wrote spec/vectors.json: {v['counts']}, sha256 {hashlib.sha256(text.encode()).hexdigest()[:12]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
