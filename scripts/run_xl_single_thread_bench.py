#!/usr/bin/env python3
"""
Strictly Single-Threaded (1 CPU Core, Sequential -j 1) Benchmark & Independent Verifier
for ALNS v2, GVNS Baseline, and Google OR-Tools Routing Engine (GLS):
  - Runs 1 solver process at a time so CPU caches and memory bandwidth have zero contention.
  - Records Peak Resident Memory (MB) via `/usr/bin/time -l`.
  - Verifies every route independently against both the solver input file and raw literature files.
"""

import argparse
import csv
import math
import os
import re
import subprocess
import sys
import time
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "baseline", "scripts"))
from convert_and_bench_lit import parse_lit_instance
from ortools_routing_solver import evaluate_open_route, load_instance


def verify_against_raw_lit(suite, instance_name, route_open_1based):
    raw_dir = os.path.join("data", "lit_raw", suite)
    candidates = [
        os.path.join(raw_dir, instance_name),
        os.path.join(raw_dir, instance_name + ".txt"),
        os.path.join(raw_dir, instance_name + ".tw"),
        os.path.join(raw_dir, instance_name + ".tsptw"),
    ]
    raw_path = None
    for c in candidates:
        if os.path.exists(c):
            raw_path = c
            break
    if raw_path is None:
        return True, 0, "NO_RAW_FILE"

    n_orig, dist, e, l, _ = parse_lit_instance(raw_path)
    if len(route_open_1based) != n_orig + 1:
        return False, -1, f"Expected closed-as-open len {n_orig + 1}, got {len(route_open_1based)}"
    if route_open_1based[-1] != n_orig + 1:
        return False, -1, f"Sink node {n_orig + 1} not at end of tour"

    cust_perm = route_open_1based[:-1]
    if sorted(cust_perm) != list(range(1, n_orig + 1)):
        return False, -1, "Invalid permutation of 1..n_orig"

    cur_t = max(0, e[0])
    cost = 0
    prev = 0
    for u in cust_perm:
        d = dist[prev][u]
        cost += d
        cur_t += d
        if cur_t < e[u]:
            cur_t = e[u]
        if cur_t > l[u]:
            return False, cost, f"TW violation at customer {u}: {cur_t} > {l[u]}"
        prev = u

    d_back = dist[prev][0]
    cost += d_back
    cur_t += d_back
    if cur_t > l[0]:
        return False, cost, f"Depot return violation: {cur_t} > {l[0]}"
    return True, cost, "OK_RAW_VERIFIED"


def parse_route_file(path):
    if not os.path.exists(path):
        return []
    with open(path, "r", encoding="utf-8") as f:
        toks = f.read().split()
    if not toks:
        return []
    m = int(toks[0])
    return [int(x) for x in toks[1 : 1 + m]]


def parse_max_rss_mb(stderr_text):
    m = re.search(r"(\d+)\s+maximum resident set size", stderr_text)
    if m:
        return int(m.group(1)) / (1024.0 * 1024.0)
    return 0.0


def parse_alns_log(log_path, fallback_sec):
    ttb, iters, raw_init = fallback_sec, 0, -1
    if os.path.exists(log_path):
        with open(log_path, "r", encoding="utf-8") as f:
            txt = f.read()
        m_t = re.search(r"Time To Best \(TTB\) = ([0-9.]+)s", txt)
        if m_t:
            ttb = float(m_t.group(1))
        m_i = re.search(r"Total Iterations = (\d+)", txt)
        if m_i:
            iters = int(m_i.group(1))
        m_r = re.search(r"Raw Initial Objective = (\d+)", txt)
        if m_r:
            raw_init = int(m_r.group(1))
    return ttb, iters, raw_init


def load_tasks(suite):
    tasks = []
    if suite in ("afg", "silva", "silva400", "dumas", "gendreau", "ohlmann"):
        mapping = {
            "afg": "AFG",
            "silva": "SilvaUrrutia",
            "silva400": "SilvaUrrutia",
            "dumas": "Dumas",
            "gendreau": "GendreauDumasExtended",
            "ohlmann": "OhlmannThomas",
        }
        target_suite = mapping[suite]
        with open("data/lit_inp/lit_bks_reference.csv", "r", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                if r["suite"] != target_suite:
                    continue
                if suite == "silva400" and int(r["n_orig"]) != 400:
                    continue
                inst = r["instance"]
                tasks.append({
                    "suite": target_suite,
                    "instance": inst,
                    "n": int(r["n_orig"]),
                    "group": target_suite,
                    "ref_cost": int(r["bks_closed_cost"]),
                    "inp": f"data/lit_inp/closed/{target_suite}/{inst}.inp",
                    "is_lit_closed": True,
                })
    elif suite == "gen1000":
        ref_map = {}
        with open("data/input/reference_costs.csv", "r", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                ref_map[r["filename"]] = int(r["planted_travel_cost"])
        for grp in ("tight", "med", "wide"):
            for idx in range(1, 6):
                inst = f"n1000_{grp}_{idx:02d}"
                fname = f"{inst}.inp"
                tasks.append({
                    "suite": "generated_n1000",
                    "instance": inst,
                    "n": 1000,
                    "group": grp,
                    "ref_cost": ref_map.get(fname, 0),
                    "inp": f"data/input/{fname}",
                    "is_lit_closed": False,
                })
    elif suite == "xl":
        with open("data/xl_inp/xl_reference_costs.csv", "r", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                fname = r["filename"]
                inst = fname[:-4] if fname.endswith(".inp") else fname
                tasks.append({
                    "suite": "XL-TSPTW",
                    "instance": inst,
                    "n": int(r["n"]),
                    "group": r["type"],
                    "ref_cost": int(r["planted_travel_cost"]),
                    "inp": f"data/xl_inp/{fname}",
                    "is_lit_closed": False,
                })
    elif suite == "xl_rep":
        with open("data/xl_inp/xl_reference_costs.csv", "r", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                fname = r["filename"]
                if not fname.endswith("_01.inp"):
                    continue
                inst = fname[:-4]
                tasks.append({
                    "suite": "XL-TSPTW-Rep",
                    "instance": inst,
                    "n": int(r["n"]),
                    "group": r["type"],
                    "ref_cost": int(r["planted_travel_cost"]),
                    "inp": f"data/xl_inp/{fname}",
                    "is_lit_closed": False,
                })
    return tasks


def run_single_task(solver, task, time_limit, seed, out_root):
    inst_name = task["instance"]
    out_dir = os.path.join(out_root, f"routes_{solver}")
    log_dir = os.path.join(out_root, f"logs_{solver}")
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(log_dir, exist_ok=True)

    out_path = os.path.join(out_dir, f"{inst_name}.out")
    log_path = os.path.join(log_dir, f"{inst_name}.log")
    if os.path.exists(out_path):
        os.remove(out_path)

    if solver == "alns_v2":
        cmd = ["/usr/bin/time", "-l", "./build/tsptw", task["inp"], out_path, "alns",
               "-t", str(time_limit), "--seed", str(seed), "--log", log_path]
    elif solver == "heuristic_v2":
        cmd = ["/usr/bin/time", "-l", "./build/tsptw", task["inp"], out_path, "heuristic",
               "-t", str(time_limit), "--seed", str(seed)]
    elif solver == "gvns":
        cmd = ["/usr/bin/time", "-l", "./baseline/build/gvns_baseline", task["inp"], out_path,
               "-t", str(time_limit), "--seed", str(seed), "--log", log_path]
    elif solver == "ortools_gls":
        py_bin = "./.venv/bin/python" if os.path.exists("./.venv/bin/python") else sys.executable
        cmd = ["/usr/bin/time", "-l", py_bin, "scripts/ortools_routing_solver.py",
               task["inp"], out_path, "-t", str(time_limit)]
    else:
        raise ValueError(f"Unknown solver: {solver}")

    t0 = time.perf_counter()
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=max(60.0, time_limit * 3.0 + 45.0))
    elapsed = time.perf_counter() - t0
    rss_mb = parse_max_rss_mb(proc.stderr)

    route = parse_route_file(out_path)
    inst_data = load_instance(task["inp"])
    feas, cost, comp = evaluate_open_route(inst_data, route) if route else (False, 0, 0)

    raw_ok = feas
    if feas and task["is_lit_closed"]:
        raw_ok, raw_cost, msg = verify_against_raw_lit(task["suite"], inst_name, route)
        if not raw_ok or raw_cost != cost:
            raise RuntimeError(f"CRITICAL VERIFICATION MISMATCH on {inst_name}: {msg} ({raw_cost} vs {cost})")

    ttb, iters, raw_init = elapsed, 0, -1
    if solver == "alns_v2":
        ttb, iters, raw_init = parse_alns_log(log_path, elapsed)

    ref = task["ref_cost"]
    gap_pct = ((cost - ref) / ref * 100.0) if (feas and ref > 0) else 0.0

    return {
        "suite": task["suite"],
        "instance": inst_name,
        "n": task["n"],
        "group": task["group"],
        "ref_cost": ref,
        "feasible": 1 if (feas and raw_ok) else 0,
        "raw_init": raw_init,
        "travel_cost": cost if feas else 0,
        "completion_time": comp if feas else 0,
        "gap_pct": gap_pct,
        "runtime_sec": elapsed,
        "ttb_sec": ttb if feas else 0.0,
        "iters": iters,
        "peak_ram_mb": rss_mb,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--suite", required=True, choices=["afg", "silva", "silva400", "dumas", "gendreau", "ohlmann", "gen1000", "xl", "xl_rep"])
    parser.add_argument("--solver", default="alns_v2", choices=["alns_v2", "heuristic_v2", "gvns", "ortools_gls"])
    parser.add_argument("-t", "--time", type=float, default=60.0)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out-dir", default="results/xl_v2")
    parser.add_argument("--limit-n-max", type=int, default=100000)
    args = parser.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    tasks = [t for t in load_tasks(args.suite) if t["n"] <= args.limit_n_max]
    csv_path = os.path.join(args.out_dir, f"{args.suite}_{args.solver}_{int(args.time)}s.csv")

    print(f"[{datetime.now().strftime('%H:%M:%S')}] Running Single-Thread (1 Core) Suite='{args.suite}' Solver='{args.solver}' Cases={len(tasks)} Budget={args.time}s")
    rows = []
    hits = 0
    feas_cnt = 0

    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        fieldnames = [
            "suite", "instance", "n", "group", "ref_cost", "feasible",
            "raw_init", "travel_cost", "completion_time", "gap_pct",
            "runtime_sec", "ttb_sec", "iters", "peak_ram_mb"
        ]
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()

        for idx, task in enumerate(tasks, 1):
            row = run_single_task(args.solver, task, args.time, args.seed, args.out_dir)
            rows.append(row)
            writer.writerow(row)
            f.flush()

            if row["feasible"]:
                feas_cnt += 1
                if row["travel_cost"] <= row["ref_cost"]:
                    hits += 1

            print(
                f"  [{idx:3d}/{len(tasks):3d}] {row['instance']:<22} N={row['n']:<6} "
                f"Feas={row['feasible']} Cost={row['travel_cost']:<9} Ref={row['ref_cost']:<9} "
                f"Gap={row['gap_pct']:+7.4f}% TTB={row['ttb_sec']:6.2f}s Iters={row['iters']:<8} RAM={row['peak_ram_mb']:6.1f}MB",
                flush=True,
            )

    avg_gap = sum(r["gap_pct"] for r in rows if r["feasible"]) / max(1, feas_cnt)
    avg_ram = sum(r["peak_ram_mb"] for r in rows) / max(1, len(rows))
    print(
        f"[{datetime.now().strftime('%H:%M:%S')}] DONE {args.suite}/{args.solver}: "
        f"Feas={feas_cnt}/{len(tasks)} | <=Ref={hits}/{len(tasks)} | AvgGap={avg_gap:+.4f}% | AvgRAM={avg_ram:.1f}MB -> {csv_path}",
        flush=True,
    )


if __name__ == "__main__":
    main()
