"""Conformance from TLC's state graph: every edge of the bounded model, one at a time.

For each non-stuttering edge u -> v of WireTransferFixed (two transfers, amounts 1 or 2):
reset the service, replay a shortest path from Init to u through the test-step interface,
take the edge's step, and compare the projected state with v. Every state on the way is
compared too, and the recorded events must be exactly those steps, in order, with the same
states and strictly increasing `seq`. Then, from every state, each action the spec does NOT
allow must be refused: a JSON 409 (not "stale"), no change, and no new event.

This checks the steps one at a time, in a fixed order. It can't see races; the concurrency
scenarios and probes do that. It also trusts the build's projection: a projection that makes up
values can pass here, which is why the scenarios read balances separately.
"""

from collections import deque

from client import media_type, same

ACTIONS = ("Start", "CheckAndWithdraw", "Deposit")


def shortest_paths(init: str, edges: list) -> dict:
    """node -> list of edges from init (breadth-first, so every path is a shortest one)."""
    out = {init: []}
    by_src = {}
    for e in edges:
        by_src.setdefault(e[0], []).append(e)
    queue = deque([init])
    while queue:
        u = queue.popleft()
        for e in by_src.get(u, []):
            if e[1] not in out:
                out[e[1]] = out[u] + [e]
                queue.append(e[1])
    return out


def _do(client, nodes: dict, edge) -> tuple[bool, str]:
    src, dst, action, tid = edge
    amount = nodes[dst]["amount"][tid - 1] if action == "Start" else None
    status, data = client.step(tid, action, amount)
    if status != 200:
        return False, f"{action}({tid}) answered {status}: {data}"
    if not same(data.get("state"), nodes[dst]):
        return False, f"{action}({tid}) led to {data.get('state')}, the spec says {nodes[dst]}"
    return True, ""


def events_problem(events, path: list, nodes: dict) -> str | None:
    """None if the events are exactly the path's steps, in order, with its states."""
    if not isinstance(events, list):
        return f"events is not a list: {events!r}"[:200]
    if len(events) != len(path):
        return f"{len(events)} events recorded for {len(path)} steps"
    last = None
    for e, (_, dst, action, tid) in zip(events, path):
        if not isinstance(e, dict) or type(e.get("seq")) is not int:
            return f"event without an integer seq: {e!r}"[:200]
        if last is not None and e["seq"] <= last:
            return f"seq {e['seq']} after {last}: not strictly increasing"
        last = e["seq"]
        if (e.get("action"), e.get("id")) != (action, tid):
            return f"event {e.get('action')}({e.get('id')}) where the step was {action}({tid})"
        if not same(e.get("state"), nodes[dst]):
            return f"event {action}({tid}) recorded {e.get('state')}, the step led to {nodes[dst]}"
    return None


def run(client, init: str, nodes: dict, edges: list) -> dict:
    paths = shortest_paths(init, edges)
    # check.py always passes a Client, which has events(). An adapter without it (as in the review
    # probes) gets the state checks only, and the result says so.
    has_events = hasattr(client, "events")
    passed, failures = 0, []
    for edge in edges:
        start = client.reset()
        if not same(start, nodes[init]):
            failures.append({"edge": f"{edge[2]}({edge[3]})", "error": f"reset gave {start}, Init is {nodes[init]}"})
            continue
        ok = True
        path = paths[edge[0]] + [edge]
        for step in path:
            ok, why = _do(client, nodes, step)
            if not ok:
                failures.append({"edge": f"{edge[2]}({edge[3]}) from {nodes[edge[0]]}", "error": why})
                break
        if ok and has_events:
            why = events_problem(client.events(), path, nodes)
            if why:
                ok = False
                failures.append({"edge": f"{edge[2]}({edge[3]}) from {nodes[edge[0]]}", "error": why})
        passed += ok

    refused, refused_total, refuse_failures = 0, 0, []
    allowed = {(e[0], e[2], e[3]) for e in edges}
    for node, path in paths.items():
        for action in ACTIONS:
            for tid in (1, 2):
                if (node, action, tid) in allowed:
                    continue
                refused_total += 1
                client.reset()
                for step in path:
                    _do(client, nodes, step)
                before = client.events() if has_events else None
                status, data = client.step(tid, action, 1 if action == "Start" else None)
                ctype = getattr(client, "last_content_type", "application/json")
                after = client.state()
                problems = []
                if status != 409:
                    problems.append(f"answered {status}, expected 409")
                err = data.get("error") if isinstance(data, dict) and "raw" not in data else None
                if media_type(ctype) != "application/json" or not isinstance(err, str) or not err:
                    problems.append(f"error isn't JSON {{\"error\": ...}} (Content-Type {ctype!r}, body {data})"[:200])
                elif err == "stale":
                    problems.append('answered "stale" with no reset in between')
                if not same(after, nodes[node]):
                    problems.append(f"state changed to {after}")
                if has_events:
                    later = client.events()
                    if later != before:
                        problems.append(f"the refused step changed the events: {len(before)} → {len(later)}")
                if problems:
                    refuse_failures.append({"state": nodes[node], "step": f"{action}({tid})", "problems": problems})
                else:
                    refused += 1

    return {
        "edges_passed": passed,
        "edges_total": len(edges),
        "summary": f"{passed}/{len(edges)} edges of the bounded model",
        "refused": refused,
        "refused_total": refused_total,
        "events_checked": has_events,
        "failures": failures[:5],
        "refuse_failures": refuse_failures[:5],
        "passed": passed == len(edges) and refused == refused_total,
    }
