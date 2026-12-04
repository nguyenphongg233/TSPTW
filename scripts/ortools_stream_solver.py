#!/usr/bin/env python3
"""
Streaming Google OR-Tools solver runner for Open-TSPTW (.inp / XL_COORD_TW_V1).
Supports `ortools_gls` (Routing + Guided Local Search) and `ortools_cpsat`
(CP-SAT exact solver with `add_circuit`) and emits v1 JSONL events matching
`packages/shared/src/solver-events.ts`.
"""

import argparse
import json
import math
import os
import signal
import sys
import time


def emit(obj):
    print(json.dumps(obj, separators=(",", ":")), flush=True)


def load_instance(path):
    with open(path, "r", encoding="utf-8") as f:
        tokens = f.read().split()
    if not tokens:
        raise ValueError("Empty input file")

    if tokens[0] == "XL_COORD_TW_V1":
        n = int(tokens[1])
        metric_mode = int(tokens[2])
        wind_x = int(tokens[3])
        wind_y = int(tokens[4])
        cx, cy, e, l, s = [], [], [], [], []
        idx = 5
        max_l = 0
        for _ in range(n + 1):
            cx.append(int(tokens[idx]))
            cy.append(int(tokens[idx + 1]))
            ei = int(tokens[idx + 2])
            li = int(tokens[idx + 3])
            si = int(tokens[idx + 4])
            e.append(ei)
            l.append(li)
            s.append(si)
            if li > max_l:
                max_l = li
            idx += 5
        big_m = max(10_000_000, max_l + 1_000_000)
        return {
            "n": n,
            "coord_mode": True,
            "metric_mode": metric_mode,
            "wind_x": wind_x,
            "wind_y": wind_y,
            "sink_big_m": big_m,
            "cx": cx,
            "cy": cy,
            "e": e,
            "l": l,
            "s": s,
            "travel": None,
        }

    n = int(tokens[0])
    e = [0] * (n + 1)
    l = [0] * (n + 1)
    s = [0] * (n + 1)
    idx = 1
    for i in range(1, n + 1):
        e[i] = int(tokens[idx])
        l[i] = int(tokens[idx + 1])
        s[i] = int(tokens[idx + 2])
        idx += 3

    travel = []
    for _ in range(n + 1):
        row = [int(tokens[idx + j]) for j in range(n + 1)]
        travel.append(row)
        idx += n + 1

    return {
        "n": n,
        "coord_mode": False,
        "metric_mode": 0,
        "wind_x": 0,
        "wind_y": 0,
        "sink_big_m": 100_000_000,
        "cx": None,
        "cy": None,
        "e": e,
        "l": l,
        "s": s,
        "travel": travel,
    }


def get_travel(inst, u, v):
    if u == v:
        return 0
    if not inst["coord_mode"]:
        return inst["travel"][u][v]
    n = inst["n"]
    mm = inst["metric_mode"]
    if mm == 1:
        if u == n:
            return inst["sink_big_m"]
        if v == n:
            v = 0
        if u == v:
            return 0
    dx = inst["cx"][v] - inst["cx"][u]
    dy = inst["cy"][v] - inst["cy"][u]
    base = int(math.isqrt(dx * dx + dy * dy)) + 1
    if mm == 2:
        drift = (dx * inst["wind_x"] + dy * inst["wind_y"]) // 100
        return max(1, base + drift)
    return base


def evaluate_open_route(inst, route):
    n = inst["n"]
    if len(route) != n:
        return False, 0, 0, 0, []
    seen = [False] * (n + 1)
    for u in route:
        if u < 1 or u > n or seen[u]:
            return False, 0, 0, 0, []
        seen[u] = True

    cur_t = 0
    travel_cost = 0
    waiting_time = 0
    finish_times = []
    prev = 0
    e, l, s = inst["e"], inst["l"], inst["s"]
    for u in route:
        d = get_travel(inst, prev, u)
        travel_cost += d
        arr = cur_t + d
        wait = e[u] - arr if arr < e[u] else 0
        fin = arr + wait + s[u]
        if fin > l[u]:
            return False, travel_cost, fin, waiting_time, finish_times
        waiting_time += wait
        cur_t = fin
        finish_times.append(fin)
        prev = u
    return True, travel_cost, cur_t, waiting_time, finish_times


def make_best_payload(seq, it, elapsed_ms, cost, comp, wait, source, route, finish_times):
    return {
        "seq": seq,
        "iter": it,
        "elapsedMs": round(elapsed_ms, 3),
        "travelCost": int(cost),
        "completionTime": int(comp),
        "waitingTime": int(wait),
        "feasible": True,
        "source": source,
        "destroyOp": None,
        "repairOp": None,
        "route": route,
        "finishTime": finish_times,
    }


def make_summary(status, total_iters, total_ms, time_to_best_ms, best_iter, best_payload):
    return {
        "v": 1,
        "type": "summary",
        "status": status,
        "totalIters": int(total_iters),
        "totalMs": round(total_ms, 3),
        "timeToBestMs": round(time_to_best_ms, 3),
        "bestIter": int(best_iter),
        "feasible": best_payload is not None,
        "restarts": 0,
        "eliteRestarts": 0,
        "elitePoolSize": 1 if best_payload is not None else 0,
        "destroyStats": [],
        "repairStats": [],
        "bestSolution": best_payload,
    }


def emit_telemetry(it, elapsed_ms, current_cost, best_cost):
    emit(
        {
            "v": 1,
            "type": "telemetry",
            "iter": int(it),
            "elapsedMs": round(elapsed_ms, 3),
            "currentCost": int(current_cost),
            "bestCost": int(best_cost),
            "temp": 0.0,
            "uninsertedCount": 0,
            "elitePoolSize": 1,
            "destroyWeights": [],
            "repairWeights": [],
            "twpxStats": {"attempts": 0, "improvements": 0},
        }
    )


def solve_ortools_gls(inst, time_limit_sec, seed, telemetry_ms):
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2

    t0 = time.perf_counter()
    n = inst["n"]
    e, l, s = inst["e"], inst["l"], inst["s"]

    if n == 0:
        payload = make_best_payload(1, 0, 0.0, 0, 0, 0, "ortools_gls", [], [])
        emit({"v": 1, "type": "best_solution", **payload})
        emit(make_summary("completed", 0, (time.perf_counter() - t0) * 1000.0, 0.0, 0, payload))
        return

    for u in range(1, n + 1):
        if l[u] - s[u] < e[u]:
            emit(make_summary("infeasible", 0, (time.perf_counter() - t0) * 1000.0, 0.0, 0, None))
            return

    sink_dummy = n + 1
    num_nodes = n + 2
    manager = pywrapcp.RoutingIndexManager(num_nodes, 1, [0], [sink_dummy])
    routing = pywrapcp.RoutingModel(manager)

    horizon = max(l[1:]) + 10_000_000

    def cost_cb(from_index, to_index):
        u = manager.IndexToNode(from_index)
        v = manager.IndexToNode(to_index)
        if u == sink_dummy or v == sink_dummy:
            return 0
        return get_travel(inst, u, v)

    cost_cb_idx = routing.RegisterTransitCallback(cost_cb)
    routing.SetArcCostEvaluatorOfAllVehicles(cost_cb_idx)

    def time_cb(from_index, to_index):
        u = manager.IndexToNode(from_index)
        v = manager.IndexToNode(to_index)
        svc_u = 0 if (u == 0 or u == sink_dummy) else s[u]
        if v == sink_dummy or u == sink_dummy:
            return svc_u
        return svc_u + get_travel(inst, u, v)

    time_cb_idx = routing.RegisterTransitCallback(time_cb)
    routing.AddDimension(time_cb_idx, horizon, horizon, False, "Time")
    time_dim = routing.GetDimensionOrDie("Time")

    time_dim.CumulVar(routing.Start(0)).SetRange(0, 0)
    time_dim.CumulVar(routing.End(0)).SetRange(0, horizon)

    for u in range(1, n + 1):
        latest_start = l[u] - s[u]
        idx = manager.NodeToIndex(u)
        time_dim.CumulVar(idx).SetRange(e[u], horizon)
        time_dim.SetCumulVarSoftUpperBound(idx, latest_start, 10_000_000)

    state = {
        "seq": 0,
        "solutions": 0,
        "best_cost": None,
        "best_payload": None,
        "best_iter": 0,
        "ttb_ms": 0.0,
        "last_telemetry_ms": 0.0,
        "cancelled": False,
    }

    def handle_signal(_signum, _frame):
        state["cancelled"] = True
        try:
            routing.solver().FinishCurrentSearch()
        except Exception:
            pass

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    def record_route(route):
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        state["solutions"] += 1
        it = state["solutions"]
        feas, cost, comp, wait, fin_times = evaluate_open_route(inst, route)
        if feas and (state["best_cost"] is None or cost < state["best_cost"]):
            state["seq"] += 1
            state["best_cost"] = cost
            state["best_iter"] = it
            state["ttb_ms"] = elapsed_ms
            payload = make_best_payload(
                state["seq"], it, elapsed_ms, cost, comp, wait, "ortools_gls", list(route), fin_times
            )
            state["best_payload"] = payload
            emit({"v": 1, "type": "best_solution", **payload})
            emit_telemetry(it, elapsed_ms, cost, cost)
            state["last_telemetry_ms"] = elapsed_ms
        elif state["best_cost"] is not None and elapsed_ms - state["last_telemetry_ms"] >= telemetry_ms:
            emit_telemetry(it, elapsed_ms, cost if feas else state["best_cost"], state["best_cost"])
            state["last_telemetry_ms"] = elapsed_ms

    def on_solution():
        if state["cancelled"]:
            return
        route = []
        index = routing.Start(0)
        steps = 0
        while not routing.IsEnd(index) and steps <= num_nodes:
            node = manager.IndexToNode(index)
            if 1 <= node <= n:
                route.append(node)
            nxt_var = routing.NextVar(index)
            if not nxt_var.Bound():
                return
            index = nxt_var.Value()
            steps += 1
        record_route(route)

    routing.AddAtSolutionCallback(on_solution)

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.LOCAL_CHEAPEST_INSERTION
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    rem_sec = max(0.1, float(time_limit_sec) - (time.perf_counter() - t0))
    params.time_limit.FromMilliseconds(max(100, int(round(rem_sec * 1000.0))))

    assignment = routing.SolveWithParameters(params)
    if assignment is not None and not state["cancelled"]:
        route = []
        index = routing.Start(0)
        steps = 0
        while not routing.IsEnd(index) and steps <= num_nodes:
            node = manager.IndexToNode(index)
            if 1 <= node <= n:
                route.append(node)
            index = assignment.Value(routing.NextVar(index))
            steps += 1
        record_route(route)

    total_ms = (time.perf_counter() - t0) * 1000.0
    if state["cancelled"]:
        status = "cancelled"
    elif state["best_payload"] is not None:
        status = "completed"
    else:
        status = "infeasible"

    emit(
        make_summary(
            status,
            state["solutions"],
            total_ms,
            state["ttb_ms"],
            state["best_iter"],
            state["best_payload"],
        )
    )


def solve_ortools_cpsat(inst, time_limit_sec, seed, telemetry_ms):
    from ortools.sat.python import cp_model

    t0 = time.perf_counter()
    n = inst["n"]
    e, l, s = inst["e"], inst["l"], inst["s"]

    if n == 0:
        payload = make_best_payload(1, 0, 0.0, 0, 0, 0, "ortools_cpsat", [], [])
        emit({"v": 1, "type": "best_solution", **payload})
        emit(make_summary("completed", 0, (time.perf_counter() - t0) * 1000.0, 0.0, 0, payload))
        return

    for i in range(1, n + 1):
        if e[i] + s[i] > l[i]:
            emit(make_summary("infeasible", 0, (time.perf_counter() - t0) * 1000.0, 0.0, 0, None))
            return

    model = cp_model.CpModel()
    f = [model.new_int_var(0, 0, "f_0")]
    for i in range(1, n + 1):
        f.append(model.new_int_var(e[i] + s[i], l[i], f"f_{i}"))

    arcs = []
    adj_out = [[] for _ in range(n + 1)]
    obj_terms = []

    for i in range(n + 1):
        ei_si = e[i] + s[i]
        for j in range(1, n + 1):
            if i == j:
                continue
            c = get_travel(inst, i, j)
            if ei_si + c + s[j] <= l[j]:
                var = model.new_bool_var(f"x_{i}_{j}")
                arcs.append((i, j, var))
                adj_out[i].append((j, var))
                model.add(f[j] >= f[i] + c + s[j]).only_enforce_if(var)
                obj_terms.append(c * var)

    for i in range(1, n + 1):
        ret_var = model.new_bool_var(f"x_{i}_0")
        arcs.append((i, 0, ret_var))

    if len(adj_out[0]) == 0:
        emit(make_summary("infeasible", 0, (time.perf_counter() - t0) * 1000.0, 0.0, 0, None))
        return

    model.add_circuit(arcs)
    model.minimize(cp_model.LinearExpr.sum(obj_terms))

    state = {"cancelled": False}

    class StreamingCallback(cp_model.CpSolverSolutionCallback):
        def __init__(self):
            super().__init__()
            self.seq = 0
            self.solutions = 0
            self.best_cost = None
            self.best_payload = None
            self.best_iter = 0
            self.ttb_ms = 0.0
            self.last_telemetry_ms = 0.0

        def on_solution_callback(self):
            if state["cancelled"]:
                self.stop_search()
                return
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            self.solutions += 1
            it = self.solutions

            route = []
            curr = 0
            for _ in range(n):
                found_next = False
                for nxt, var in adj_out[curr]:
                    if self.boolean_value(var):
                        route.append(nxt)
                        curr = nxt
                        found_next = True
                        break
                if not found_next:
                    return

            feas, cost, comp, wait, fin_times = evaluate_open_route(inst, route)
            if feas and (self.best_cost is None or cost < self.best_cost):
                self.seq += 1
                self.best_cost = cost
                self.best_iter = it
                self.ttb_ms = elapsed_ms
                payload = make_best_payload(
                    self.seq, it, elapsed_ms, cost, comp, wait, "ortools_cpsat", route, fin_times
                )
                self.best_payload = payload
                emit({"v": 1, "type": "best_solution", **payload})
                emit_telemetry(it, elapsed_ms, cost, cost)
                self.last_telemetry_ms = elapsed_ms
            elif self.best_cost is not None and elapsed_ms - self.last_telemetry_ms >= telemetry_ms:
                emit_telemetry(it, elapsed_ms, cost if feas else self.best_cost, self.best_cost)
                self.last_telemetry_ms = elapsed_ms

    cb = StreamingCallback()

    def handle_signal(_signum, _frame):
        state["cancelled"] = True
        try:
            cb.stop_search()
        except Exception:
            pass

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    solver = cp_model.CpSolver()
    remaining_time = max(0.1, float(time_limit_sec) - (time.perf_counter() - t0))
    solver.parameters.max_time_in_seconds = remaining_time
    solver.parameters.random_seed = int(seed) & 0x7FFFFFFF
    solver.parameters.num_search_workers = min(4, max(1, os.cpu_count() or 1))

    solver.solve(model, cb)
    total_ms = (time.perf_counter() - t0) * 1000.0

    if state["cancelled"]:
        status = "cancelled"
    elif cb.best_payload is not None:
        status = "completed"
    else:
        status = "infeasible"

    emit(
        make_summary(
            status,
            cb.solutions,
            total_ms,
            cb.ttb_ms,
            cb.best_iter,
            cb.best_payload,
        )
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input")
    parser.add_argument("solver", choices=["ortools_gls", "ortools_cpsat"])
    parser.add_argument("-t", "--time", type=float, default=5.0)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--telemetry-ms", type=int, default=100)
    args = parser.parse_args()

    inst = load_instance(args.input)

    emit(
        {
            "v": 1,
            "type": "init",
            "solver": args.solver,
            "n": inst["n"],
            "seed": int(args.seed),
            "timeLimitSec": float(args.time),
            "telemetryMs": int(args.telemetry_ms),
            "destroyOperators": [],
            "repairOperators": [],
            "config": {
                "useLocalSearch": False,
                "useAdaptiveWeights": False,
                "useElitePool": False,
                "enablePartitionCrossover": False,
            },
        }
    )

    if args.solver == "ortools_gls":
        solve_ortools_gls(inst, args.time, args.seed, args.telemetry_ms)
    else:
        solve_ortools_cpsat(inst, args.time, args.seed, args.telemetry_ms)
    return 0


if __name__ == "__main__":
    sys.exit(main())
