#!/usr/bin/env python3
"""Build report-analytics test fixtures from real solver runs.

Each fixture mirrors the Workspace state (instance customers, final best_solution,
all snapshots, init + summary events) plus exact per-leg travel times derived from
the travel matrix exactly like GET /api/v1/jobs/:id/schedule does for presets.
Expected Workspace values are recomputed here with the same predicates as
apps/web/src/lib/gantt-schedule.ts so the TS test can cross-check them.
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "apps/web/src/lib/report/__tests__/fixtures"

CASES = [
    {
        "id": "n200_med_01",
        "inp": "data/input/n200_med_01.inp",
        "suite": "generated",
        "name": "n200_med_01",
        "bks": 26389,
        "tightness": "med",
        "routeMode": "open",
        "time": 3,
    },
    {
        "id": "dumas_closed_n20w20_001",
        "inp": "data/lit_inp/closed/Dumas/n20w20.001.inp",
        "suite": "lit_closed_Dumas",
        "name": "n20w20.001",
        "bks": 378,
        "tightness": "w20",
        "routeMode": "closed",
        "time": 1,
    },
]


def parse_inp(path):
    tok = path.read_text().split()
    n = int(tok[0])
    i = 1
    customers = []
    for cid in range(1, n + 1):
        customers.append({"id": cid, "e": int(tok[i]), "l": int(tok[i + 1]), "s": int(tok[i + 2])})
        i += 3
    total = n + 1
    matrix = [int(x) for x in tok[i : i + total * total]]
    return n, customers, matrix


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for case in CASES:
        inp = ROOT / case["inp"]
        n, customers, matrix = parse_inp(inp)
        total = n + 1
        proc = subprocess.run(
            [str(ROOT / "build/tsptw"), str(inp), "/tmp/report_fixture.out", "--solver", "alns",
             "--time", str(case["time"]), "--seed", "42", "--stream-json", "--telemetry-ms", "1000"],
            capture_output=True, text=True, check=True,
        )
        init = None
        summary = None
        snapshots = []
        for line in proc.stdout.splitlines():
            if not line.startswith("{"):
                continue
            ev = json.loads(line)
            if ev["type"] == "init":
                init = ev
            elif ev["type"] == "summary":
                summary = ev
            elif ev["type"] == "best_solution":
                snapshots.append(ev)
        best = snapshots[-1]
        cmap = {c["id"]: c for c in customers}
        legs = []
        prev = 0
        for u in best["route"]:
            legs.append(matrix[prev * total + u])
            prev = u

        tight = violated = 0
        sink_id = n if case["routeMode"] == "closed" else None
        tight_excl = violated_excl = 0
        for idx, u in enumerate(best["route"]):
            c = cmap[u]
            slack = c["l"] - best["finishTime"][idx]
            width = max(1, c["l"] - c["e"])
            sev = "violated" if slack < 0 else ("tight" if slack / width <= 0.15 else "feasible")
            if sev == "tight":
                tight += 1
                if u != sink_id:
                    tight_excl += 1
            elif sev == "violated":
                violated += 1
                if u != sink_id:
                    violated_excl += 1

        for s in snapshots[:-1]:
            s["route"] = []
            s["finishTime"] = []
        if summary is not None:
            summary["bestSolution"] = None

        fixture = {
            "instance": {
                "label": f"{case['suite']}/{case['name']}",
                "n": n,
                "customers": customers,
                "presetRef": {"suite": case["suite"], "name": case["name"]},
                "bks": case["bks"],
                "coordinateSource": "mds",
            },
            "meta": {"tightness": case["tightness"], "routeMode": case["routeMode"]},
            "legTravel": legs,
            "init": init,
            "summary": summary,
            "snapshots": snapshots,
            "workspaceExpected": {
                "tightChip": tight,
                "violatedChip": violated,
                "tightExcludingSink": tight_excl,
                "violatedExcludingSink": violated_excl,
                "travelCost": best["travelCost"],
                "completionTime": best["completionTime"],
                "waitingTime": best["waitingTime"],
                "gapPct": (best["travelCost"] - case["bks"]) / case["bks"] * 100.0,
            },
        }
        out = OUT_DIR / f"{case['id']}.json"
        out.write_text(json.dumps(fixture, separators=(",", ":")))
        print(f"{out.name}: cost={best['travelCost']} wait={best['waitingTime']} "
              f"completion={best['completionTime']} tight={tight} violated={violated} "
              f"snapshots={len(snapshots)}", file=sys.stderr)


if __name__ == "__main__":
    main()
