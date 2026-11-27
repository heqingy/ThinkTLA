# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Check one build against the spec, and write the evidence.

    uv run --python 3.12 tools/check.py <variant> [--tlc PATH]
    uv run --python 3.12 tools/check.py selftest       # the tools themselves, on tools/fake_server.py

Steps:
 1. the TLC jar's checksum, and the spec copies against the tutorial's originals (when present);
 2. translate and model-check spec/WireTransferFixed.tla in evidence/build/, and pin its counts;
 3. regenerate the test vectors from TLC and compare them with spec/vectors.json;
 4. build the variant (variants/<name>/variant.json), and run its native unit tests: every vector
    against its core, on a MemoryStore and on its real store, in-process;
 5. for each mode (fixed, and the fixture if there is one): conformance on every edge of TLC's
    state graph; the concurrency scenarios, each checked for its responses, outcome, complete
    events, final state, TLC trace, and runtime invariants; then the probes for the epoch, the
    responses, and JSON errors (tools/probes.py);
 6. check the required structure from mapping.json (tools/structure.py);
 7. write evidence/<variant>/report.json and summary.txt.

It exits 0 when the fixed build passes everything and the fixture, if any, is caught. For the
selftest, every control in tools/selftest/variant.json must also be caught by its own check.
"""

import argparse
import fnmatch
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.dont_write_bytecode = True  # keep tools/ clean: this folder ships as a zip
sys.path.insert(0, str(Path(__file__).resolve().parent))

import gen_conformance  # noqa: E402
import gen_vectors  # noqa: E402
import probes  # noqa: E402
import scenarios  # noqa: E402
import structure  # noqa: E402
import tlc  # noqa: E402
from client import Client  # noqa: E402
from gate import Gate, serve  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SPEC_COPIES = ["WireTransfer.tla", "WireTransferFixed.tla", "WireTransfer.cfg", "WireTransferInFlight.cfg"]
SKIP_DIRS = {"bin", "target", "build", "__pycache__", ".venv", "node_modules", "data", ".pytest_cache"}


def say(msg: str) -> None:
    print(msg, flush=True)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def hashes(paths: list[Path]) -> dict:
    out = {}
    for base in paths:
        files = [base] if base.is_file() else sorted(p for p in base.rglob("*") if p.is_file())
        for p in files:
            rel = p.relative_to(ROOT)
            # Lockfiles (uv.lock, Cargo.lock) are sources and get hashed; only the ledger's runtime
            # lock file is skipped.
            if SKIP_DIRS & set(rel.parts) or p.suffix in (".db", ".pyc") or p.name == "ledger.lock":
                continue
            out[str(rel)] = tlc.sha256(p)
    return out


def fill(cmd: list[str], **values) -> list[str]:
    return [part.format(**values) for part in cmd]


def check_specs() -> dict:
    originals = ROOT.parent.parent / "public" / "specs"
    if not originals.is_dir():
        return {"checked": False, "note": "not inside the tutorial's source tree, so there are no originals to compare with"}
    different = [n for n in SPEC_COPIES if (ROOT / "spec" / n).read_bytes() != (originals / n).read_bytes()]
    if different:
        raise tlc.ToolError(f"spec/ differs from the tutorial's public/specs/: {', '.join(different)}")
    return {"checked": True, "files": SPEC_COPIES, "equal": True}


def model_check(jar: Path, build: Path) -> tuple[dict, tuple, list]:
    spec = build / "spec"
    shutil.rmtree(spec, ignore_errors=True)
    shutil.copytree(ROOT / "spec", spec)
    commands = [tlc.translate(jar, spec, "WireTransferFixed.tla")]
    cmd, out = tlc.run_tlc(jar, spec, "WireTransferFixedCheck.cfg", "WireTransferFixed.tla", ["-dump", "dot,actionlabels", "graph"])
    commands.append(cmd)
    (spec / "model-check.out").write_text(out)
    if "No error has been found" not in out:
        raise tlc.ToolError(f"TLC found an error in the fixed spec:\n{tlc.first_error(out)}")
    c = tlc.counts(out)
    graph = tlc.read_graph(spec / "graph.dot")
    init, nodes, edges, stutter = graph
    got = {"generated": c["generated"], "distinct": c["distinct"], "depth": c["depth"], "edges": len(edges), "stuttering": stutter}
    if got != tlc.PINNED or len(nodes) != tlc.PINNED["distinct"]:
        raise tlc.ToolError(f"the bounded model changed: TLC reports {got}, pinned {tlc.PINNED}. Update tlc.PINNED only on purpose.")
    return {"version": tlc.version_line(out), **got, "result": "No error has been found"}, graph, commands


def check_vectors(committed: str | None, regenerated: str) -> dict:
    """The committed vectors must be exactly what TLC gives today."""
    v = json.loads(regenerated)
    out = {"counts": v["counts"], "fresh": committed == regenerated, "problems": []}
    if committed is None:
        out["problems"].append("spec/vectors.json is missing: run tools/gen_vectors.py")
    elif committed != regenerated:
        out["problems"].append("spec/vectors.json differs from what TLC gives now: run tools/gen_vectors.py, and don't edit it by hand")
    out["passed"] = not out["problems"]
    return out


def tamper(text: str) -> str:
    """A wrong vector, for the wrong-vector control: one withdrawal that doesn't debit."""
    v = json.loads(text)
    for e in v["edges"]:
        if e["step"]["action"] == "CheckAndWithdraw" and e["after"]["balance"] != e["before"]["balance"]:
            e["after"]["balance"]["alice"] = e["before"]["balance"]["alice"]
            break
    return gen_vectors.dumps(v)


def run_unit(variant: dict, vdir: Path, vectors: Path, here: Path, env_extra: dict, counts: dict) -> dict:
    """The build's own unit tests (architecture.md, section 8), and the counts they report."""
    cmds = variant.get("unit") or []
    stores = variant.get("stores") or []
    out = {"commands": [], "stores": {}, "problems": []}
    if not cmds:
        out["problems"].append('variant.json has no "unit" command (architecture.md, section 7)')
    if "memory" not in stores:
        out["problems"].append('variant.json "stores" must include "memory"')
    reports = here / "unit-report"
    shutil.rmtree(reports, ignore_errors=True)
    reports.mkdir(parents=True)
    env = {**os.environ, "VECTORS": str(vectors.resolve()), "UNIT_REPORT_DIR": str(reports.resolve()), **env_extra}
    log = here / "unit.log"
    for cmd in cmds:
        full = fill(cmd, python=sys.executable)
        out["commands"].append(" ".join(full))
        try:
            r = subprocess.run(full, cwd=vdir, env=env, capture_output=True, text=True, timeout=1800)
        except (OSError, subprocess.TimeoutExpired) as e:
            out["problems"].append(f"{' '.join(cmd)}: couldn't run ({type(e).__name__})")
            continue
        log.open("a").write(r.stdout + r.stderr)
        if r.returncode != 0:
            tail = (r.stdout + r.stderr).strip().splitlines()[-3:]
            out["problems"].append(f"{' '.join(cmd)} exited {r.returncode}: {' / '.join(tail)}"[:400])
    want = {"edges": counts["edges"], "refusals": counts["refusals"], "failure_paths": counts["failure_paths"]}
    if variant.get("core_fixture"):
        want["split_paths"] = counts["failure_paths"]
    for store in stores:
        f = reports / f"{store}.json"
        if not f.is_file():
            out["problems"].append(f"no unit report for the {store} store ($UNIT_REPORT_DIR/{store}.json)")
            continue
        try:
            got = json.loads(f.read_text())
        except json.JSONDecodeError:
            out["problems"].append(f"the {store} unit report isn't JSON")
            continue
        out["stores"][store] = got
        for k, total in want.items():
            pt = got.get(k)
            if not (isinstance(pt, list) and len(pt) == 2 and pt[1] == total and pt[0] == total):
                out["problems"].append(f"{store}: {k} {pt}, expected [{total}, {total}]")
    out["passed"] = not out["problems"]
    return out


def unit_summary(u: dict) -> str:
    if not u["stores"]:
        return "unit: " + (u["problems"][0] if u["problems"] else "none")
    parts = []
    for store, c in u["stores"].items():
        parts.append(f"{store} " + ", ".join(f"{c[k][0]}/{c[k][1]} {k.replace('_', ' ')}" for k in ("edges", "refusals", "failure_paths", "split_paths") if k in c))
    return f"unit {'PASS' if u['passed'] else 'FAIL'}: " + "; ".join(parts)


def start(cmd_tmpl, flags, n, vdir, data, gate_url, logs, encoding):
    procs, clients, cmds = [], [], []
    data.mkdir(parents=True, exist_ok=True)
    logs.mkdir(parents=True, exist_ok=True)
    for i in range(n):
        port = free_port()
        cmd = fill(cmd_tmpl, port=port, data=str(data.resolve()), gate_url=gate_url, python=sys.executable) + flags
        cmds.append(cmd)
        log = open(logs / f"process-{i + 1}.log", "w")
        procs.append((subprocess.Popen(cmd, cwd=vdir, stdout=log, stderr=subprocess.STDOUT), log))
        clients.append(Client(f"http://127.0.0.1:{port}", encoding))
    deadline = time.monotonic() + 60
    for i, c in enumerate(clients):
        while not c.ready():
            if procs[i][0].poll() is not None or time.monotonic() > deadline:
                stop(procs)
                tail = (logs / f"process-{i + 1}.log").read_text()[-2000:]
                raise tlc.ToolError(f"process {i + 1} didn't start: {' '.join(cmds[i])}\n{tail}")
            time.sleep(0.1)
    return procs, clients, cmds


def stop(procs) -> None:
    for p, _ in procs:
        if p.poll() is None:
            p.terminate()
    for p, log in procs:
        try:
            p.wait(timeout=5)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
        log.close()


def failed_checks(conf: dict, scs: list, prs: list) -> list[str]:
    """Names of the checks that failed in one mode: conformance, scenario/<name>/<check>, probe/<name>."""
    out = [] if conf["passed"] else ["conformance"]
    out += [f"scenario/{sc['name']}/{name}" for sc in scs for name in sc["failed"]]
    out += [f"probe/{p['name']}" for p in prs if not p["passed"]]
    return out


def summarize(name: str, modes: dict, controls: dict) -> str:
    parts = []
    fixed = modes.get("fixed")
    if fixed:
        sc, pr, conf = fixed["scenarios"], fixed["probes"], fixed["conformance"]
        line = (
            f"fixed {'PASS' if fixed['passed'] else 'FAIL'}: {conf['summary']}, "
            f"{conf['refused']}/{conf['refused_total']} disallowed steps refused, "
            f"{sum(s['passed'] for s in sc)}/{len(sc)} scenarios, {sum(p['passed'] for p in pr)}/{len(pr)} probes"
        )
        if fixed["failed"]:
            line += " (failed: " + ", ".join(fixed["failed"]) + ")"
        parts.append(line)
    fx = modes.get("fixture")
    if fx:
        parts.append(
            f"fixture {'CAUGHT' if fx['failed'] else 'MISSED'} by: {', '.join(fx['failed']) or 'nothing'}; "
            f"sequential conformance {fx['conformance']['summary']}"
        )
    if controls:
        caught = [c for c, r in controls.items() if r["caught"]]
        missed = [c for c in controls if c not in caught]
        parts.append(f"controls {len(caught)}/{len(controls)} caught by their own check" + (f" (missed: {', '.join(missed)})" if missed else ""))
    return f"{name}: " + " · ".join(parts)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("variant", help="a folder in variants/, or 'selftest'")
    ap.add_argument("--tlc", default="tla2tools.jar", help="path to tla2tools.jar (default: ./tla2tools.jar)")
    ap.add_argument("--any-tlc", action="store_true", help="run even if the jar's checksum differs")
    ap.add_argument("--mode", choices=["all", "fixed", "fixture", "controls"], default="all")
    ap.add_argument("--skip-build", action="store_true")
    args = ap.parse_args()

    vdir = ROOT / "tools" / "selftest" if args.variant == "selftest" else ROOT / "variants" / args.variant
    if not (vdir / "variant.json").is_file():
        say(f"no variants/{args.variant}/variant.json")
        return 2
    variant = json.loads((vdir / "variant.json").read_text())

    jar = Path(args.tlc)
    if not jar.is_absolute() and not jar.is_file() and (ROOT / args.tlc).is_file():
        jar = ROOT / args.tlc
    try:
        jar_sum = tlc.check_jar(jar) if not args.any_tlc else tlc.sha256(jar)
        java = tlc.java_version()
    except tlc.ToolError as e:
        say(str(e))
        return 2

    build = ROOT / "evidence" / "build" / variant["name"]
    shutil.rmtree(build, ignore_errors=True)
    build.mkdir(parents=True)
    report = {
        "variant": variant["name"],
        "language": variant.get("language"),
        "storage": variant.get("storage"),
        "encoding": variant.get("encoding"),
        "recorded_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platform": f"{platform.system()} {platform.machine()}",
        "tools": {"python": sys.version.split()[0], "java": java, "tla2tools_sha256": jar_sum},
        "commands": [],
    }
    try:
        say("checking the spec copies...")
        report["spec_copies"] = check_specs()
        say("translating and model-checking spec/WireTransferFixed.tla...")
        report["model"], graph, cmds = model_check(jar, build)
        report["tools"]["tlc"] = report["model"]["version"]
        report["commands"] += [" ".join(cmd) for cmd in cmds]
        say(f"  {report['model']['distinct']} states, {report['model']['edges']} edges, no error")

        say("regenerating the test vectors from TLC...")
        regenerated = gen_vectors.dumps(gen_vectors.generate(jar, build / "vectors"))
        committed_path = ROOT / "spec" / "vectors.json"
        committed = committed_path.read_text() if committed_path.is_file() else None
        report["vectors"] = check_vectors(committed, regenerated)
        counts = report["vectors"]["counts"]
        say(f"  {counts}: {'fresh' if report['vectors']['passed'] else report['vectors']['problems'][0]}")

        for vcmd in variant.get("versions", []):
            out = subprocess.run(fill(vcmd, python=sys.executable), cwd=vdir, capture_output=True, text=True)
            report["tools"][Path(vcmd[0]).name if not vcmd[0].startswith("{") else "variant_python"] = (out.stdout or out.stderr).strip().splitlines()[0]

        if not args.skip_build:
            for bcmd in variant.get("build", []):
                say(f"building: {' '.join(bcmd)}")
                out = subprocess.run(bcmd, cwd=vdir, capture_output=True, text=True)
                (build / "build.log").open("a").write(out.stdout + out.stderr)
                report["commands"].append(" ".join(bcmd))
                if out.returncode != 0:
                    raise tlc.ToolError(f"build failed: {' '.join(bcmd)}\n{(out.stdout + out.stderr)[-2000:]}")

        say("unit tests: every vector against the core, in-process...")
        report["unit"] = run_unit(variant, vdir, committed_path, build / "unit", {}, counts)
        report["commands"] += report["unit"]["commands"]
        say(f"  {unit_summary(report['unit'])}" + ("" if report["unit"]["passed"] else f" ({report['unit']['problems'][0]})"))
        report["structure"] = structure.check(vdir, variant)
        base_failed = [n for n in ("vectors", "unit", "structure") if not report[n]["passed"]]

        gate = Gate()
        server, gate_url = serve(gate)
        spec_dir = build / "spec"
        storage = variant.get("storage", "")

        def run_mode(label: str, flags: list[str]) -> dict:
            say(f"{label}: starting {variant['processes']} process(es)...")
            here = build / label.replace(" ", "-")
            data = here / "data"
            procs, clients, run_cmds = start(
                variant["run"], flags, variant["processes"], vdir, data, gate_url,
                here / "logs", variant.get("encoding", "json"),
            )
            report["commands"] += [" ".join(c) for c in run_cmds]
            try:
                say("  conformance: every edge of the bounded model...")
                conf = gen_conformance.run(clients[0], *graph[:3])
                if not conf["events_checked"]:
                    raise tlc.ToolError("conformance ran without checking events")
                say(f"    {conf['summary']}, {conf['refused']}/{conf['refused_total']} disallowed steps refused")
                say("  concurrency scenarios...")
                scs = scenarios.run(clients, gate, jar, spec_dir, here / "traces")
                for sc in scs:
                    say(f"    {sc['name']}: {'ok' if sc['passed'] else 'FAILED ' + ', '.join(sc['failed'])}")
                say("  probes: api, stale-epoch, step-response, transfer-response, reset-response...")
                prs = probes.run(clients, gate, storage, data)
                for p in prs:
                    say(f"    {p['name']}: {'ok' if p['passed'] else 'FAILED: ' + p['problems'][0]}")
            finally:
                stop(procs)
            failed = failed_checks(conf, scs, prs)
            return {"flags": flags, "conformance": conf, "scenarios": scs, "probes": prs, "failed": failed, "passed": not failed}

        modes, controls = {}, {}
        for mode in [m for m in variant["modes"] if args.mode in ("all", m)]:
            modes[mode] = run_mode(f"mode {mode}", variant["modes"][mode])
        if args.mode in ("all", "controls"):
            for name, ctl in variant.get("controls", {}).items():
                here = build / f"control-{name}"
                here.mkdir(parents=True, exist_ok=True)
                failed = []
                vectors_path = committed_path
                if ctl.get("vectors") == "tampered":
                    vectors_path = here / "vectors.json"
                    vectors_path.write_text(tamper(committed or regenerated))
                    if not check_vectors(vectors_path.read_text(), regenerated)["passed"]:
                        failed.append("vectors")
                if "unit_env" in ctl or "vectors" in ctl:
                    say(f"control {name}: unit tests...")
                    if not run_unit(variant, vdir, vectors_path, here / "unit", ctl.get("unit_env", {}), counts)["passed"]:
                        failed.append("unit")
                if "flags" in ctl:
                    failed += run_mode(f"control {name}", ctl["flags"])["failed"]
                patterns = ctl["must_fail"] if isinstance(ctl["must_fail"], list) else [ctl["must_fail"]]
                hit = [f for f in failed if any(fnmatch.fnmatch(f, p) for p in patterns)]
                caught = all(any(fnmatch.fnmatch(f, p) for f in failed) for p in patterns)
                controls[name] = {**ctl, "failed": failed, "caught_by": hit, "caught": caught}
                say(f"  → {'caught' if caught else 'MISSED'} by {', '.join(hit) or patterns}")
        server.shutdown()

        report["modes"] = modes
        if controls:
            report["controls"] = controls
        fixed_ok = modes.get("fixed", {}).get("passed", False) and not base_failed
        fixture = modes.get("fixture")
        report["verdict"] = {
            "fixed_passed": fixed_ok if "fixed" in modes else None,
            "fixture_caught": None if fixture is None else bool(fixture["failed"]),
            "controls_caught": None if not controls else all(c["caught"] for c in controls.values()),
        }
        head = [
            f"vectors {'fresh' if report['vectors']['passed'] else 'STALE'} ({counts['edges']} edges, {counts['refusals']} refusals, {counts['failure_paths']} failure paths)",
            unit_summary(report["unit"]),
            "structure ok" if report["structure"]["passed"] else "structure FAIL: " + "; ".join(report["structure"]["problems"][:2]),
        ]
        report["summary"] = summarize(variant["name"], modes, controls).replace(": ", ": " + " · ".join(head) + " · ", 1)
    except tlc.ToolError as e:
        say(f"\nstopped: {e}")
        report["error"] = str(e)
        report["verdict"] = {"fixed_passed": False, "fixture_caught": None, "controls_caught": None}
        report["summary"] = f"{variant['name']}: stopped: {str(e).splitlines()[0]}"

    # No machine-specific paths in the evidence: the jar, the interpreter and this folder become names.
    def scrub(text: str) -> str:
        text = text.replace(str(jar.resolve()), "tla2tools.jar").replace(sys.executable, "python")
        return text.replace(str(ROOT) + os.sep, "").replace(str(ROOT), ".")

    report["commands"] = [scrub(c) for c in report["commands"]]
    if "error" in report:
        report["error"] = scrub(report["error"])
        report["summary"] = scrub(report["summary"])

    paths = [vdir, ROOT / "spec", ROOT / "tools", ROOT / "architecture.md", ROOT / "contract"]
    report["sources"] = hashes(paths)
    out_dir = ROOT / "evidence" / variant["name"]
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "report.json").write_text(scrub(json.dumps(report, indent=2)) + "\n")
    (out_dir / "summary.txt").write_text(report["summary"] + "\n")
    say("\n" + report["summary"])
    say(f"evidence: {out_dir.relative_to(ROOT)}/report.json")
    v = report["verdict"]
    ok = v["fixed_passed"] in (True, None) and v["fixture_caught"] in (True, None) and v["controls_caught"] in (True, None)
    return 0 if ok and any(x is not None for x in v.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
