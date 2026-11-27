"""The required structure (architecture.md, "Structure"), checked from mapping.json version 2.

- every core function, interface method, and adapter is mapped, and its line contains its name;
- the core is one file, and the interfaces are one file;
- the core file does no I/O: a scan for the imports and calls of SQL, files, HTTP, clocks, threads,
  and printing. That is a lint, not a proof: reading the core next to the spec is still the review.
"""

import json
import re
from pathlib import Path

CORE = ("Start", "CheckAndWithdraw", "Deposit", "project", "reset")
INTERFACES = (
    "Store.atomically", "Store.read",
    "Tx.epoch", "Tx.set_epoch", "Tx.balance", "Tx.set_balance", "Tx.transfer",
    "Tx.put_transfer", "Tx.clear", "Tx.append_event", "Tx.events",
)
ADAPTERS = ("transport", "test_hooks", "service")
GATES = ("withdraw-decision", "after-commit")
VARIABLES = ("balance", "amount", "ok", "pc")

# Per language: what the core file must not contain (comments are skipped).
FORBIDDEN = {
    "python": [
        r"^\s*(import|from)\s+(sqlite3|socket|http|urllib|os|io|time|datetime|random|threading|subprocess|requests|pathlib|shutil|fcntl|logging)\b",
        r"\bopen\s*\(", r"\bprint\s*\(",
    ],
    "go": [
        r'^\s*(import\s+)?(\w+\s+)?"(database/sql|os|os/exec|net|net/http|time|syscall|io|io/ioutil|math/rand|sync|log)"',
        r"\b(os|time|http|sql|sync|log)\.[A-Z]",
    ],
    "rust": [
        r"\buse\s+(rusqlite|tiny_http|rand|std::(fs|net|time|thread|io|process|sync))\b",
        r"\b(rusqlite|tiny_http|std::fs|std::net|std::time|std::thread|std::sync|std::process)::",
        r"\b(e?println|e?print|dbg)!",
    ],
}
COMMENT = {"python": "#", "go": "//", "rust": "//"}


def _strip(line: str, language: str) -> str:
    mark = COMMENT.get(language, "#")
    i = line.find(mark)
    return line if i < 0 else line[:i]


def check(vdir: Path, variant: dict) -> dict:
    path = vdir / "mapping.json"
    if not path.is_file():
        return {"passed": False, "problems": ["mapping.json is missing"]}
    m = json.loads(path.read_text())
    if m.get("version") != 2:
        return {"passed": False, "problems": [f"mapping.json is version {m.get('version', 1)}; contract v3 needs version 2 (architecture.md, section 7)"]}
    problems, places = [], []

    def place(label: str, entry):
        if not isinstance(entry, dict) or not {"function", "file", "line"} <= entry.keys():
            problems.append(f"{label} isn't mapped (function, file, line)")
            return
        places.append((label, entry))

    core = m.get("core") or {}
    for name in CORE:
        place(f"core {name}", core.get(name))
    interfaces = m.get("interfaces") or {}
    for name in INTERFACES:
        place(f"interface {name}", interfaces.get(name))
    adapters = m.get("adapters") or {}
    for name in ADAPTERS:
        place(f"adapter {name}", adapters.get(name))
    for name in GATES:
        place(f"gate {name}", (adapters.get("gates") or {}).get(name))
    stores = {s.get("store"): s for s in adapters.get("stores") or [] if isinstance(s, dict)}
    for store in variant.get("stores") or []:
        place(f"store {store}", stores.get(store))
    if "memory" not in (variant.get("stores") or []):
        problems.append('variant.json "stores" must include "memory"')
    for var in VARIABLES:
        if var not in (m.get("variables") or {}):
            problems.append(f"variable '{var}' isn't mapped")

    for label, entry in places:
        f = vdir / entry["file"]
        if not f.is_file():
            problems.append(f"{label}: {entry['file']} doesn't exist")
            continue
        lines = f.read_text().splitlines()
        if not 1 <= entry["line"] <= len(lines):
            problems.append(f"{label}: {entry['file']} has no line {entry['line']}")
        elif entry["function"] not in lines[entry["line"] - 1]:
            problems.append(f"{label}: line {entry['line']} of {entry['file']} doesn't contain '{entry['function']}'")
    for name, marks in (m.get("fixtures") or {}).items():
        for mark in marks:
            f = vdir / mark["file"]
            lines = f.read_text().splitlines() if f.is_file() else []
            if not 1 <= mark["line"] <= len(lines) or "FIXTURE" not in lines[mark["line"] - 1]:
                problems.append(f"fixture {name}: line {mark['line']} of {mark['file']} isn't marked FIXTURE")

    core_files = {core[n]["file"] for n in CORE if isinstance(core.get(n), dict) and "file" in core[n]}
    iface_files = {interfaces[n]["file"] for n in INTERFACES if isinstance(interfaces.get(n), dict) and "file" in interfaces[n]}
    if len(core_files) > 1:
        problems.append(f"the core is spread over {sorted(core_files)}; it must be one file")
    if len(iface_files) > 1:
        problems.append(f"the interfaces are spread over {sorted(iface_files)}; they must be one file")
    io = []
    language = variant.get("language", "")
    if len(core_files) == 1 and (vdir / next(iter(core_files))).is_file():
        core_file = next(iter(core_files))
        for n, line in enumerate((vdir / core_file).read_text().splitlines(), 1):
            code = _strip(line, language)
            for pattern in FORBIDDEN.get(language, []):
                if re.search(pattern, code):
                    io.append(f"{core_file}:{n}: {line.strip()[:100]}")
                    break
    if io:
        problems.append(f"the core does I/O: {'; '.join(io[:3])}")
    return {"passed": not problems, "problems": problems, "checked_places": len(places), "core_io": io}
