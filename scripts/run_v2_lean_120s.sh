#!/usr/bin/env bash
set -euo pipefail

# Unattended 2-minute benchmark runner for the final lean ALNS v2 (7-Ops + 4-VND + TW-PX):
# - Creates a unique timestamped output directory (no collision with previous runs)
# - Runs all 585 unique instances (465 literature + 75 generated + 45 XL-TSPTW)
# - Budget: 120s (2 mins) per instance, 12 parallel workers (-j 12), ~98 mins total
# - Automatically verifies all 465 literature routes with official check_solution.cpp

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PYTHON_BIN="${PYTHON_BIN:-./.venv/bin/python}"
TIME_LIMIT="${TIME_LIMIT:-120}"
SEED="${SEED:-42}"
JOBS="${JOBS:-12}"
RUN_TAG="${RUN_TAG:-$(date '+%Y%m%d_%H%M%S')}"
OUT_DIR="${OUT_DIR:-results/bench_v2_lean_120s_${RUN_TAG}}"

# Exact 585 unique instances (no overlap)
SUITES=(${SUITES:-xl_all afg silva dumas gendreau ohlmann gen_all})

mkdir -p "$OUT_DIR"
LOG_FILE="$OUT_DIR/run_lean_${TIME_LIMIT}s.log"

run_all() {
  echo "============================================================"
  echo "Start      : $(date '+%Y-%m-%d %H:%M:%S')"
  echo "Solver     : alns_v2 (lean 7-Ops + 4-VND + TW-PX)"
  echo "Suites     : ${SUITES[*]} (585 unique instances)"
  echo "Budget     : ${TIME_LIMIT}s/instance | Jobs: -j ${JOBS} | Resume: ON"
  echo "Output dir : $OUT_DIR"
  echo "Resume cmd : OUT_DIR=\"$OUT_DIR\" ./scripts/run_v2_lean_120s.sh"
  echo "============================================================"

  for suite in "${SUITES[@]}"; do
    echo ""
    echo ">>> [$(date '+%H:%M:%S')] Running suite=$suite solver=alns_v2 (${TIME_LIMIT}s, -j ${JOBS})"
    "$PYTHON_BIN" scripts/run_benchmark_suite.py \
      --suites "$suite" \
      --solvers alns_v2 \
      -t "$TIME_LIMIT" \
      --seed "$SEED" \
      --out-dir "$OUT_DIR" \
      -j "$JOBS" \
      --resume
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
  caffeinate -dims bash -c "$(declare -f run_all); $(declare -p PYTHON_BIN TIME_LIMIT SEED JOBS OUT_DIR SUITES); run_all" 2>&1 | tee -a "$LOG_FILE"
else
  run_all 2>&1 | tee -a "$LOG_FILE"
fi
