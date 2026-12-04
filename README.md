# High-Performance Open / Closed / Asymmetric TSPTW Solver (`ALNS v2: 7-Ops + 4-VND + TW-PX`)

Bộ giải **C++20** đơn luồng hiệu năng cao cho bài toán **Open / Closed / Asymmetric Traveling Salesman Problem with Time Windows ($N \le 1,000$)**, xoay quanh **3 trụ cột tinh gọn**:
1. **Directed `SpatioTemporalGraph` với Dumas Tightening Chính xác:** Thu hẹp khung thời gian 3 lượt (*Dumas et al., 1995*), xây ma trận tương thích chính xác `compatible(u, v)` và tách riêng danh sách ứng viên có hướng **`outCandidates` / `inCandidates`** cho cả đồ thị đối xứng và bất đối xứng ($t_{uv} \ne t_{vu}$).
2. **Incremental Waiting-Barrier `k-Regret` + `4-VND` Savelsbergh $O(1)$:** Bộ 7 toán tử tối giản (`4 Destroy × 3 Repair`) tích hợp bộ đệm Top-3 cắt xuôi/ngược cục bộ `[bwdStart, fwdEnd + 1]` và hậu tối ưu `4-VND` đồng nhất sử dụng mảng hậu tố `maxLatestStart` kiểm tra khả thi đuôi trong $O(1)$.
3. **Exact Zobrist Prefix-Synchronized `TW-PX` Partition Crossover:** Lai ghép phân đoạn chính xác từ `ElitePool` (Top-20) bằng 64-bit Zobrist XOR-hash + `BiSegment` Time-Warp Monoid + Quy hoạch động Pareto.

*(Lưu ý: Toàn bộ mã nguồn, bộ dữ liệu và kết quả thử nghiệm mở rộng cỡ siêu lớn XL-TSPTW $N = 1,000\text{–}20,000$ được lưu trữ riêng trên nhánh `archive/xl-tsptw`.)*

---

## 1. Phát biểu Bài toán (`Open-TSPTW`)

- **Đỉnh xuất phát (Depot):** Đỉnh `0`, xuất phát tại thời điểm $F_0 = 0$.
- **Khách hàng:** $N$ khách hàng ($1 \le N \le 1000$), mỗi khách hàng $u \in \{1, \dots, N\}$ được phục vụ đúng 1 lần với:
  - $[e_u, l_u]$: Khung thời gian (sớm nhất được phép bắt đầu $e_u$, muộn nhất phải **hoàn thành** phục vụ $l_u$).
  - $s_u$: Thời gian phục vụ tại khách hàng $u$.
- **Ma trận di chuyển:** $t_{u, v} \ge 0$ lưu phẳng 1 chiều kích thước $(N+1) \times (N+1)$ (hỗ trợ cả đồ thị đối xứng và bất đối xứng $t_{u,v} \ne t_{v,u}$).

Trên lộ trình hoán vị $\pi = (\pi_1, \pi_2, \dots, \pi_N)$ với $\pi_0 = 0$:

$$
A_k = F_{k-1} + t_{\pi_{k-1}, \pi_k}, \qquad B_k = \max(A_k, e_{\pi_k}), \qquad F_k = B_k + s_{\pi_k} \le l_{\pi_k} \quad (\forall k = 1, \dots, N)
$$

**Hàm mục tiêu (Tuyến mở — không quay về Depot `0`):**

$$
\min \text{travelCost}(\pi) = \sum_{k=1}^{N} t_{\pi_{k-1}, \pi_k}
$$

*(Các bộ chuẩn quốc tế Closed-TSPTW được quy đổi tương đương tuyệt đối 1–1 sang Open-TSPTW thông qua đỉnh đích giả `sink = N + 1` đại diện cho Depot cuối tuyến).*

---

## 2. Kiến trúc Thuật toán (`ALNS v2: 7-Ops + 4-VND + TW-PX`)

Chi tiết đầy đủ công thức, luồng xử lý và phân tích độ phức tạp xem tại [`docs/chi-tiet-thuat-toan-alns-v2.md`](docs/chi-tiet-thuat-toan-alns-v2.md).

### 2.1. Tiền xử lý Đồ thị Có hướng & Đánh giá Hậu tố $O(1)$
1. **3-Pass Time-Window Tightening (*Dumas et al., 1995*):** Lan truyền xuôi/ngược chính xác để thu hẹp $[e_u, l_u]$ mà bảo toàn 100% tập nghiệm khả thi Open-TSPTW, dựng ma trận `compatible(u, v)` và 2 danh sách ứng viên có hướng riêng biệt `outCandidates(u)` / `inCandidates(v)` ($K = 48$, pha trộn 75% gần nhất theo khoảng cách và 25% gần nhất theo độ khớp thời gian).
2. **Mảng hậu tố `maxLatestStart[k]` (*Savelsbergh, 1985*):** Duy trì thời điểm bắt đầu muộn nhất cho phép tại mỗi vị trí $k$, giúp kiểm tra tính khả thi của toàn bộ phần đuôi lộ trình trong **$O(1)$** thay vì quét $O(N)$.

### 2.2. Khởi tạo Đa điểm & Phục hồi Khả thi Pha 1
- **Khởi tạo đa chiến lược (`buildInitialSolution`):** Kết hợp **Lookahead Nearest Feasible Neighbor** (kiểm tra an toàn đối với các đỉnh hạn gấp nhất từ `urgentOrder_`) và **Randomized Multi-Start Greedy Insertion** trong ngân sách thích nghi `clamp(0.15 * T, 0.02s, 0.40s)`.
- **Phase-1 Localized Ejection Repair:** Nếu chưa có nghiệm khả thi hoàn chỉnh, thực hiện tháo cục bộ các đỉnh cản có detour cao nhất quanh vị trí thời gian của đỉnh chưa chèn rồi chèn lại cùng lân cận thời gian.

### 2.3. Tổ hợp 7 Toán tử Tinh gọn (`4 Destroy × 3 Repair` — Chọn lọc qua Ablation Study)
- **4 Toán tử Phá hủy (`Destroy`):**
  1. **`Random Removal`:** Tháo ngẫu nhiên $q$ khách hàng để đa dạng hóa.
  2. **`Segment Removal`:** Tháo nguyên một đoạn hành trình liên tiếp để gỡ cụm thời gian xoắn cục bộ.
  3. **`Related (Shaw) Removal`:** Tháo nhóm khách hàng tương đồng đồng thời theo khoảng cách chuẩn hóa $t_{ij}$ và khung thời gian $|e_i - e_j| + |l_i - l_j|$.
  4. **`Elite Edge Removal` (*Path-Relinking*):** Đối chiếu với nghiệm mẫu lấy từ **`ElitePool` (Top-20)**, bảo toàn các cung chung ưu tú và tháo các đỉnh có cung kề lệch.
- **3 Toán tử Sửa chữa (`Repair`, tích hợp nhiễu kiểu *Ropke & Pisinger, 2006*):**
  1. **`Greedy Insertion`:** Chèn tham lam kết hợp điểm phạt đẩy trễ (`pushedDelay`).
  2. **`Two-Regret Insertion` (`2-Regret`)** & **`Three-Regret Insertion` (`3-Regret`)**: Sử dụng **Incremental Waiting-Barrier Top-3 Cache** — chỉ cập nhật lại các vị trí trong đoạn cục bộ `[bwdStart, fwdEnd + 1]` bị ảnh hưởng sau mỗi lần chèn.

### 2.4. Hậu tối ưu `4-VND`, `ElitePool` & Lai ghép Chính xác `TW-PX`
- **`4-VND` (`LocalSearchEngine`):** Khai thác tuần tự 4 láng giềng bảo toàn khả thi: `Relocate (1-shift)` $\rightarrow$ `Or-opt (khối 2, 3, 4 thuận/đảo)` $\rightarrow$ `2-opt` ($O(1)$ tiền tố xuôi/ngược cho đồ thị bất đối xứng) $\rightarrow$ `Swap (2-exchange)`.
- **`ElitePool` (Top-20) & `TW-PX` Partition Crossover:** Duy trì Top-20 nghiệm khả thi phân biệt bằng 64-bit Zobrist directed-arc hash. Định kỳ mỗi 35 vòng và khi trì trệ, thực hiện lai ghép chính xác `TW-PX` bằng đồng bộ tiền tố XOR-hash $O(N)$, nén đoạn `BiSegment` Time-Warp Monoid và Quy hoạch động Pareto trên `(completionTime, travelCost)`.

---

## 3. Kết quả Thực nghiệm Toàn diện (`540` bài — Ngân sách `120.0s` / bài)

Chi tiết đầy đủ tại [`results/bench_120s/comparison_summary.md`](results/bench_120s/comparison_summary.md) và [`results/bench_120s/comparison_merged.csv`](results/bench_120s/comparison_merged.csv). Mỗi tiến trình solver chạy 1 luồng CPU.

### 3.1. Tổng hợp Đối đầu Trực tiếp (`ALNS v2` vs `ALNS v1`, `GVNS`, `OR-Tools GLS`)

**`ALNS v2 (120s)` đạt `540/540` (`100.0%`) khả thi, `540/540` (`100.0%`) đạt hoặc vượt BKS/Ref, và `0` trận thua trước mọi đối thủ:**

| Đối đầu trực tiếp (`540` bài) | Số bài chung | Thắng (`Win`) | Hoà (`Tie`) | Thua (`Loss`) |
| :--- | :---: | :---: | :---: | :---: |
| **`ALNS v2 (120s)`** vs `ALNS v1 (60s)` | 540 | **3** | 537 | **0** |
| **`ALNS v2 (120s)`** vs `GVNS (120s)` | 540 | **23** | 517 | **0** |
| **`ALNS v2 (120s)`** vs `OR-Tools GLS (120s)` | 540 | **232** | 308 | **0** |

| Bộ dữ liệu | Quy mô $N$ | Số bài | **`ALNS v2 (120s)`** (`Feas` · `<=Ref` · `Gap%` · `TTB` · `RAM`) | `GVNS (120s)` (`Feas` · `<=Ref` · `Gap%` · `RAM`) | `OR-Tools GLS (120s)` (`Feas` · `<=Ref` · `Gap%` · `RAM`) |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`AFG`** (Công nghiệp, $t_{ij} \ne t_{ji}$) | `10..231` | 50 | **50/50** · **50/50** · **`-0.0001%`** · `0.34s` · `3.1 MB` | 50/50 · 49/50 · `+0.0001%` · `2.0 MB` | 50/50 · 32/50 · `+0.1504%` · `48.4 MB` |
| **`SilvaUrrutia`** (2010) | `200..400` | 125 | **125/125** · **125/125** · **`-0.0002%`** · `0.37s` · `4.5 MB` | 125/125 · 119/125 · `+0.0027%` · `2.5 MB` | 25/125 · 5/125 · `+1.6815%` · `57.8 MB` |
| **`Dumas`** (1995) | `20..200` | 135 | **135/135** · **135/135** · `0.0000%` · `0.00s` · `3.2 MB` | 135/135 · 135/135 · `0.0000%` · `2.0 MB` | 134/135 · 116/135 · `+0.0348%` · `49.0 MB` |
| **`GendreauDumasExt`** (1998) | `20..100` | 130 | **130/130** · **130/130** · `0.0000%` · `0.41s` · `3.1 MB` | 130/130 · 130/130 · `0.0000%` · `2.0 MB` | 130/130 · 117/130 · `+0.0337%` · `48.4 MB` |
| **`OhlmannThomas`** (2007) | `150..200` | 25 | **25/25** · **25/25** · `0.0000%` · `0.46s` · `3.6 MB` | 25/25 · 25/25 · `0.0000%` · `2.1 MB` | 25/25 · 0/25 · `+1.6014%` · `52.6 MB` |
| **`Generated N=1000`** | `1000` | 15 | **15/15** · **15/15** · **`-10.3810%`** · `8.85s` · `10.3 MB` | 10/15 · 10/15 · `-8.4160%` · `6.8 MB` | 0/15 · 0/15 · — · `128.2 MB` |
| **`Generated N=10..500`** | `10..500` | 60 | **60/60** · **60/60** · **`-5.7633%`** · `0.81s` · `3.7 MB` | 60/60 · 60/60 · `-5.7350%` · `2.3 MB` | 44/60 · 44/60 · `-4.4263%` · `55.5 MB` |
| **TỔNG HỢP (`7` Bộ)** | `10..1,000` | **540** | **`540/540 (100.0%)`** · **`540/540 (100.0%)`** | `535/540 (99.1%)` · `528/540 (97.8%)` | `408/540 (75.6%)` · `314/540 (58.1%)` |

### 3.2. Kiểm chứng chính thức `465/465` bài Quốc tế bằng `check_solution.cpp` (*López-Ibáñez*)

Toàn bộ **465/465** file nghiệm kinh điển của `ALNS v2 (120s)` đã được chấm độc lập trên file dữ liệu gốc bằng trình chấm chính thức [`scripts/check_solution.cpp`](scripts/check_solution.cpp) (*Manuel López-Ibáñez & Christian Blum*):
- **Hợp lệ tuyệt đối:** `465/465` bài có `constraint violations = 0`.
- **Khớp hoặc vượt BKS (Travel Time):** **`465/465` (`100.0%`)**, trong đó **vượt BKS công bố ở 2 bài**:
  1. **`AFG / rbg233.2` ($N = 231$, bất đối xứng):** `ALNS v2` đạt **`14,491`** (`TTB = 1.55s`, `makespan = 26220`, `violations = 0`) — tốt hơn BKS công bố `14,492` (*CAHDBS2, Kuroiwa & Beck 2024*) và **chạm đúng cận dưới toàn cục `14,491`** của *Baldacci et al. (2012)* (so với `ALNS v1 = 14,495`, `GVNS = 14,493`, `OR-Tools GLS = 14,691`). File hoán vị chuẩn: [`results/bench_120s/sol_rbg233.2_alns_v2.txt`](results/bench_120s/sol_rbg233.2_alns_v2.txt).
  2. **`SilvaUrrutia / n400w300.001` ($N = 400$):** `ALNS v2` đạt **`16,667`** (`TTB = 0.89s`, `makespan = 21733`, `violations = 0`), tốt hơn BKS `16,672` (`-5`).
- Trên bộ thực công nghiệp bất đối xứng **AFG (50 bài)**: `ALNS v2` giải quyết dứt điểm cả 3 bài lớn nhất mà `ALNS v1` từng hụt (`rbg193: 12536 → 12535`, `rbg233: 14994 → 14992`, `rbg233.2: 14495 → 14491`) và giảm TTB trung bình **7.5×** (`2.54s → 0.34s`).

### 3.3. Đối sánh `75` Bài Open-TSPTW Dự án (kèm `CP-SAT`) & Ablation Study `7-Ops`
- **Khớp `100%` nghiệm tối ưu đã chứng minh:** Đạt chính xác `38/38` nghiệm `OPTIMAL` toàn cục của `OR-Tools CP-SAT` (`CP-SAT` chỉ khả thi `45/75`, `0/15` ở $N = 1000$). Chi tiết đối chiếu tại [`results/comparison_detailed.md`](results/comparison_detailed.md).
- **Ablation Study Leave-One-Out `7-Ops` trên `N = 1000` (`15` bài, `60.0s`):** Chi tiết tại [`results/ablation_n1000/ablation_summary.md`](results/ablation_n1000/ablation_summary.md) — cấu hình đầy đủ **`00_full_7ops`** đạt hạng **#1 tuyệt đối (`AvgCost = 54,089.0`, `wide = 46,204.0`, `0` trận thua)**; loại bỏ bất kỳ 1 toán tử nào trong 7 toán tử đều làm tăng chi phí trung bình (`54,089.5` đến `54,097.7`).

### 3.4. Biểu đồ Trực quan (`300 DPI` — `results/figures/`)
- [`results/figures/fig1_convergence.png`](results/figures/fig1_convergence.png): Quỹ đạo hội tụ theo thời gian thực (`ALNS` vs `GVNS Baseline`).
- [`results/figures/fig2_operator_weights.png`](results/figures/fig2_operator_weights.png): Đóng góp kỷ lục & trọng số thích nghi của 7 toán tử.
- [`results/figures/fig3_scalability.png`](results/figures/fig3_scalability.png): Khả năng mở rộng từ $N = 10 \to 1000$ và trên bộ `SilvaUrrutia` ($N = 200 \to 400$).
- [`results/figures/fig4_ablation.png`](results/figures/fig4_ablation.png): Phân tích Leave-One-Out 7 toán tử trên $N = 1000$.

---

## 4. Cấu trúc Thư mục

```text
TSPTW/
├── packages/shared/                     # Zod contracts, JSONL solver events & .inp parser (@tsptw/shared)
├── apps/api/                            # Fastify REST/SSE server, SQLite repository & OSRM routing (@tsptw/api)
├── apps/web/                            # Next.js Studio UI, MapLibre real-road map, Gantt & PDF report (@tsptw/web)
├── CMakeLists.txt                       # Build C++20 (-O3 -Wall -Wextra) & 3 bộ CTest
├── Dockerfile & docker-compose.yml      # Multi-stage production container (C++20 + Node 22 + OR-Tools venv)
├── requirements-ortools.txt             # Google OR-Tools runtime cho 2 engine GLS & CP-SAT
├── WEB_RUNBOOK.md                       # Hướng dẫn chạy, cấu hình biến môi trường & deploy Web Platform
├── include/                             # Header-only English docblocks (problem, solution, evaluator,
│                                        #   spatio_temporal_graph, time_warp_monoid, heuristic,
│                                        #   local_search, alns, utils)
├── src/                                 # Cài đặt C++20 ALNS v2 (7-Ops + 4-VND + TW-PX)
├── baseline/                            # Cài đặt đối chứng GVNS (da Silva & Urrutia, 2010) & quy đổi dữ liệu
├── tests/                               # 3 Unit tests: evaluator_test, heuristic_test, alns_test
├── docs/                                # Tài liệu kỹ thuật chi tiết thuật toán ALNS v2
├── scripts/                             # Orchestrator chạy thực nghiệm, kiểm chứng & vẽ biểu đồ:
│   ├── ortools_stream_solver.py         #   Streaming runner (GLS & CP-SAT) phát JSONL v1 cho Web API
│   ├── run_benchmark_suite.py           #   Runner hợp nhất (ALNS v2 / GVNS / OR-Tools GLS) + sinh báo cáo
│   ├── run_overnight_120s.sh            #   Script chạy benchmark 120s cho 3 solver
│   ├── ortools_routing_solver.py        #   Đối chứng Google OR-Tools Routing Engine (GLS)
│   ├── check_solution.cpp               #   Trình chấm chính thức của Manuel López-Ibáñez & Christian Blum
│   ├── verify_with_official_checker.py  #   Kiểm chứng hàng loạt 465 bài kinh điển bằng check_solution.cpp
│   └── plot_charts.py                   #   Xuất 4 biểu đồ 300 DPI vào results/figures/
├── data/
│   ├── input/                           # 75 bài Open-TSPTW tự sinh (N = 10..1000) + reference_costs.csv
│   ├── lit_raw/ & lit_inp/              # 465 bài chuẩn quốc tế (5 bộ) gốc & đã quy đổi .inp
│   └── output/                          # Nghiệm .out tốt nhất
└── results/
    ├── bench_120s/                      # Kết quả đầy đủ 120s + comparison_summary.md + sol_rbg233.2_alns_v2.txt
    ├── ablation_n1000/                  # Kết quả & log 8 cấu hình Ablation 7-Ops (60s)
    ├── generated_60s/                   # Kết quả & log 4 bộ giải trên 75 bài tự sinh (60s)
    ├── literature_closed_60s/           # Kết quả & log 4 bộ giải trên 290 bài cổ điển (60s)
    ├── literature_extra_60s/            # Kết quả & log ALNS v1 vs GVNS trên AFG (50) & SilvaUrrutia (125)
    ├── figures/                         # 4 biểu đồ phân tích thực nghiệm chuẩn 300 DPI
    └── comparison_detailed.{csv,md}     # Bảng đối chiếu chi tiết tổng hợp 75 bài
```

---

## 5. Hướng dẫn Build, Chạy Benchmark & Kiểm chứng Nghiệm

### 5.1. Biên dịch & Chạy toàn bộ 3 Unit Tests
```bash
cmake -B build && cmake --build build && ctest --test-dir build --output-on-failure
cmake -S baseline -B baseline/build && cmake --build baseline/build
```

### 5.2. Chạy giải bài lẻ & Kiểm chứng chính thức
```bash
# Giải 1 bài lẻ (Open-TSPTW hoặc Closed-TSPTW đã quy đổi) bằng ALNS v2
./build/tsptw data/lit_inp/AFG/rbg233.2.inp /tmp/rbg233.2.out alns -t 60.0 --seed 42

# Chạy benchmark nội bộ (75 bài tự sinh)
./build/tsptw --bench all alns -t 60.0 --seed 42

# Kiểm chứng toàn bộ 465 bài kinh điển bằng trình chấm chính thức check_solution.cpp
./.venv/bin/python scripts/verify_with_official_checker.py --routes-dir results/bench_120s/routes_alns_v2

# Hoặc chấm trực tiếp bài kỷ lục AFG/rbg233.2 (tourcost = 14491, violations = 0)
./build/check_solution data/lit_raw/AFG/rbg233.2.tw results/bench_120s/sol_rbg233.2_alns_v2.txt
```

---

## 6. TSPTW Studio Web Platform (`apps/web` + `apps/api`)

Nền tảng trực quan hóa & tối ưu lộ trình **TSPTW Studio** hỗ trợ:
- **4 Engine Solver:** **`ALNS v2`** (C++20), **`Heuristic`** (C++20), **`OR-Tools GLS`** (Google OR-Tools Routing + Guided Local Search), và **`OR-Tools CP-SAT`** (Google OR-Tools Exact CP-SAT với `add_circuit`) — chọn trực tiếp trên header Studio hoặc tab `Config`.
- **Chế độ Pure TSP (`No Time Windows`):** Bật/tắt thư giãn toàn bộ khung thời gian ($s = 0, e = 0, l = \infty$) để giải bài toán TSP thuần.
- **Bản đồ Thực tế & Bộ 64 Tỉnh Thành Việt Nam:** Tích hợp bản đồ MapLibre nền tối giản (`NEXT_PUBLIC_MAP_STYLE_URL`, mặc định CARTO Positron GL), định tuyến đường bộ thực tế **OSRM** hoặc khoảng cách Euclid/Haversine, bảng `Stops` chỉnh sửa inline, `Schedule` Gantt, `Analytics`, `Runs` so sánh nhiều lần chạy và xuất **Báo cáo PDF**.

### Chạy nhanh Web Studio tại máy local
```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-ortools.txt
pnpm install
pnpm dev
```
Chi tiết cấu hình môi trường (`NEXT_PUBLIC_MAP_STYLE_URL`, `PYTHON_BIN`, `ORTOOLS_SOLVER_SCRIPT`) và triển khai Docker xem tại [`WEB_RUNBOOK.md`](WEB_RUNBOOK.md).
