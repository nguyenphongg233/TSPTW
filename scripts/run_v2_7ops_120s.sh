#!/usr/bin/env bash
set -euo pipefail

# Unattended benchmark runner for pruned ALNS v2 (7-Ops, no Group-3 dead code):
# - Runs all 585 unique instances (465 literature + 75 generated + 45 XL-TSPTW)
# - Budget: 120s (2 mins) per instance, 12 parallel workers (-j 12)
# - Estimated wall time: ~98 minutes (~1.6 hours)
# - Outputs to a dedicated directory: results/bench_v2_7ops_120s/
# - Automatically verifies all 465 literature routes with official check_solution.cpp

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PYTHON_BIN="${PYTHON_BIN:-./.venv/bin/python}"
TIME_LIMIT="${TIME_LIMIT:-120}"
SEED="${SEED:-42}"
JOBS="${JOBS:-12}"
OUT_DIR="${OUT_DIR:-results/bench_v2_7ops_120s}"
SOLVERS=(${SOLVERS:-alns_v2})

# Exact 585 unique instances (no overlap between xl_rep/xl_all or gen1000/gen_all)
SUITES=(${SUITES:-xl_all afg silva dumas gendreau ohlmann gen_all})

mkdir -p "$OUT_DIR"
LOG_FILE="$OUT_DIR/run_7ops_${TIME_LIMIT}s.log"

run_all() {
  echo "============================================================"
  echo "Start      : $(date '+%Y-%m-%d %H:%M:%S')"
  echo "Solvers    : ${SOLVERS[*]}"
  echo "Suites     : ${SUITES[*]} (585 unique instances)"
  echo "Budget     : ${TIME_LIMIT}s/instance | Jobs: -j ${JOBS} | Resume: ON"
  echo "Output dir : $OUT_DIR"
  echo "============================================================"

  for suite in "${SUITES[@]}"; do
    for solver in "${SOLVERS[@]}"; do
      echo ""
      echo ">>> [$(date '+%H:%M:%S')] Running suite=$suite solver=$solver (${TIME_LIMIT}s, -j ${JOBS})"
      "$PYTHON_BIN" scripts/run_benchmark_suite.py \
        --suites "$suite" \
        --solvers "$solver" \
        -t "$TIME_LIMIT" \
        --seed "$SEED" \
        --out-dir "$OUT_DIR" \
        -j "$JOBS" \
        --resume
    done
  done

  echo ""
  echo ">>> [$(date '+%H:%M:%S')] Verifying all 465 literature routes with official check_solution.cpp"
  "$PYTHON_BIN" scripts/verify_with_official_checker.py \
    --routes-dir "$OUT_DIR/routes_alns_v2"

  echo ""
  echo "============================================================"
  echo "Finished   : $(date '+%Y-%m-%d %H:%M:%S')"
  echo "Summary MD : $OUT_DIR/comparison_summary.md"
  echo "Merged CSV : $OUT_DIR/comparison_merged.csv"
  echo "============================================================"
}

if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -dims bash -c "$(declare -f run_all); $(declare -p PYTHON_BIN TIME_LIMIT SEED JOBS OUT_DIR SOLVERS SUITES); run_all" 2>&1 | tee -a "$LOG_FILE"
else
  run_all 2>&1 | tee -a "$LOG_FILE"
fi
