# High-Performance Open-TSPTW & XL-TSPTW Solver (`ALNS v2: 7-Ops + 4-VND + TW-PX`)

Bộ giải **C++20** hiệu năng cao cho bài toán **Open / Closed / Asymmetric / XL Traveling Salesman Problem with Time Windows ($N \le 20,000$)**, xoay quanh đúng **3 trụ cột tinh gọn**:
1. **Hybrid Sub-Quadratic Directed `SpatioTemporalGraph`:** Biểu diễn lai không ma trận (`XL_COORD_TW_V1`, $O(N)$ RAM), lưới không–thời gian $O(N \log N)$ cho $N > 2,500$, 3-pass *Dumas* tightening ($N \le 2,500$) và ứng viên có hướng riêng biệt (`in/out`).
2. **Incremental Waiting-Barrier `k-Regret` + Selective-DLB `4-VND`:** Bộ giải 7 toán tử tối giản (`4 Destroy × 3 Repair`) kết hợp bộ đệm Top-3 cắt xuôi/ngược cục bộ và `4-VND` đồng nhất mọi quy mô (hậu tố *Savelsbergh* $O(1)$ + Selective Don't-Look Bits).
3. **Exact Zobrist Prefix-Synchronized `TW-PX` Partition Crossover:** Lai ghép phân đoạn chính xác từ `ElitePool` (Top-20) bằng 64-bit Zobrist XOR-hash + `BiSegment` Time-Warp Monoid + Quy hoạch động Pareto.

---

## 1. Phát biểu Bài toán (`Open-TSPTW`)

- **Đỉnh xuất phát (Depot):** Đỉnh `0`, xuất phát tại thời điểm $F_0 = 0$.
- **Khách hàng:** $N$ khách hàng ($1 \le N \le 1000$), mỗi khách hàng $u \in \{1, \dots, N\}$ được phục vụ đúng 1 lần với:
  - $[e_u, l_u]$: Khung thời gian (sớm nhất được phép bắt đầu $e_u$, muộn nhất phải **hoàn thành** phục vụ $l_u$).
  - $s_u$: Thời gian phục vụ tại khách hàng $u$.
- **Ma trận di chuyển:** $t_{u, v} \ge 0$ kích thước $(N+1) \times (N+1)$ (hỗ trợ cả đồ thị đối xứng và bất đối xứng $t_{u,v} \ne t_{v,u}$).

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

## 2. Kiến trúc Thuật toán Đề xuất (`ALNS 7-Ops + 4-VND`)

### 2.1. Tiền xử lý & Đánh giá Hậu tố $O(1)$
1. **Time-Window Tightening (*Dumas et al., 1995*):** Thu hẹp chính xác khoảng $[e_u, l_u]$ dựa trên tập tiền nhiệm/hậu nhiệm tương thích mà bảo toàn 100% tập nghiệm khả thi Open-TSPTW, từ đó xây dựng ma trận tương thích `compatible(u, v)` và danh sách láng giềng gần `Candidate List` ($K = 40$ khi $N > 300$).
2. **Mảng hậu tố `maxLatestStart[k]` (*Savelsbergh, 1985*):** Duy trì thời điểm bắt đầu muộn nhất cho phép tại mỗi vị trí $k$, giúp kiểm tra tính khả thi của toàn bộ phần đuôi lộ trình trong **$O(1)$** thay vì quét $O(N)$ — tăng tốc các phép chèn Regret và VND lên tới **~500 lần** ở $N = 1000$ (~`165,000` vòng lặp ALNS / `60s`).

### 2.2. Khởi tạo Đa điểm có Nhìn trước (`buildInitialSolution`)
- Kết hợp **Lookahead Nearest Feasible Neighbor** (kiểm tra an toàn đối với 25 đỉnh hạn gấp nhất) và **Randomized Multi-Start Greedy + Ejection Repair** trong ngân sách thích nghi `clamp(0.15 * T, 0.02s, 0.35s)`.

### 2.3. Tổ hợp 7 Toán tử Tinh gọn (`4 Destroy × 3 Repair` — Chọn lọc qua Ablation Study)
- **4 Toán tử Phá hủy (`Destroy`, tháo $q \in [2, 45]$ khách hàng):**
  1. **`Random Removal`:** Đa dạng hóa ngẫu nhiên giúp thoát bẫy cực trị địa phương.
  2. **`Segment Removal`:** Cắt nguyên một đoạn hành trình liên tiếp để tái cấu trúc cục bộ cụm thời gian xoắn.
  3. **`Related (Shaw) Removal`:** Tháo nhóm khách hàng tương đồng đồng thời về khoảng cách địa lý $t_{ij}$ và khung thời gian $|e_i - e_j| + |l_i - l_j|$.
  4. **`Elite Edge Removal` (*Path-Relinking*):** Đối chiếu với nghiệm mẫu lấy từ **`ElitePool` (Top-20)**, bảo toàn các cung chung ưu tú và tháo các cung lệch để lắp ghép lại.
- **3 Toán tử Sửa chữa (`Repair`, tích hợp nhiễu có kiểm soát kiểu *Ropke & Pisinger, 2006*):**
  1. **`Greedy Insertion`:** Chèn tham lam tốc độ cao kết hợp điểm phạt đẩy trễ (`pushedDelay`).
  2. **`Two-Regret Insertion` (`2-Regret`):** Ưu tiên chèn đỉnh có độ hối tiếc $\Delta_{1,2}$ lớn nhất trước khi khe thời gian bị đóng.
  3. **`Three-Regret Insertion` (`3-Regret`):** Nhìn trước đồng thời 3 vị trí tốt nhất ($\Delta_{1,2} + \Delta_{1,3}$), chống tắc nghẽn ở quy mô lớn $N = 500..1000$.

### 2.4. Hậu tối ưu `4-VND`, `ElitePool` & Trọng số Thích nghi
- **`4-VND` (`LocalSearchEngine`):** Tuần tự khai thác 4 láng giềng bảo toàn khả thi: `Relocate (1-shift)` $\rightarrow$ `Or-opt (khối 2, 3)` $\rightarrow$ `2-opt` ($O(1)$ tiền tố xuôi/ngược) $\rightarrow$ `Swap (2-exchange)`.
- **`ElitePool` (Top-20) & Simulated Annealing:** Lưu 20 nghiệm khả thi phân biệt tốt nhất; khi trì trệ, thực hiện **30% Restart khai thác sâu từ `ElitePool`** và **70% Restart đa dạng hóa**, kết hợp cập nhật trọng số Roulette Wheel sau mỗi 50 vòng lặp.

---

## 3. Kết quả Thực nghiệm Toàn diện (Tổng `585` bài — Ngân sách `120.0s` / bài)

Chi tiết đầy đủ cho toàn bộ 585 bài tại [`results/bench_120s/comparison_summary.md`](results/bench_120s/comparison_summary.md) và [`results/bench_120s/comparison_merged.csv`](results/bench_120s/comparison_merged.csv). Mỗi tiến trình solver chạy 1 luồng (song song `-j 15` cho $N \le 1000$, `-j 5` cho $N > 1000$).

### 3.1. Tổng hợp Đối đầu Trực tiếp (`ALNS v2` vs `ALNS v1`, `GVNS`, `OR-Tools GLS`)

**`ALNS v2 (120s)` đạt `585/585` (`100.0%`) khả thi, `585/585` (`100.0%`) đạt hoặc vượt BKS/Ref, và `0` trận thua trước mọi đối thủ:**

| Đối đầu trực tiếp | Số bài chung | Thắng (`Win`) | Hoà (`Tie`) | Thua (`Loss`) |
| :--- | :---: | :---: | :---: | :---: |
| **`ALNS v2 (120s)`** vs `ALNS v1 (60s)` | 540 | **3** | 537 | **0** |
| **`ALNS v2 (120s)`** vs `GVNS (120s)` | 585 | **61** | 524 | **0** |
| **`ALNS v2 (120s)`** vs `OR-Tools GLS (120s)` | 585 | **277** | 308 | **0** |

| Bộ dữ liệu | Quy mô $N$ | Số bài | **`ALNS v2 (120s)`** (`Feas` · `<=Ref` · `Gap%` · `TTB` · `RAM`) | `GVNS (120s)` (`Feas` · `<=Ref` · `Gap%` · `RAM`) | `OR-Tools GLS (120s)` (`Feas` · `<=Ref` · `Gap%` · `RAM`) |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`AFG`** (Công nghiệp, $t_{ij} \ne t_{ji}$) | `10..231` | 50 | **50/50** · **50/50** · **`-0.0001%`** · `0.34s` · `3.1 MB` | 50/50 · 49/50 · `+0.0001%` · `2.0 MB` | 50/50 · 32/50 · `+0.1504%` · `48.4 MB` |
| **`SilvaUrrutia`** (2010) | `200..400` | 125 | **125/125** · **125/125** · **`-0.0002%`** · `0.37s` · `4.5 MB` | 125/125 · 119/125 · `+0.0027%` · `2.5 MB` | 25/125 · 5/125 · `+1.6815%` · `57.8 MB` |
| **`Dumas`** (1995) | `20..200` | 135 | **135/135** · **135/135** · `0.0000%` · `0.00s` · `3.2 MB` | 135/135 · 135/135 · `0.0000%` · `2.0 MB` | 134/135 · 116/135 · `+0.0348%` · `49.0 MB` |
| **`GendreauDumasExt`** (1998) | `20..100` | 130 | **130/130** · **130/130** · `0.0000%` · `0.41s` · `3.1 MB` | 130/130 · 130/130 · `0.0000%` · `2.0 MB` | 130/130 · 117/130 · `+0.0337%` · `48.4 MB` |
| **`OhlmannThomas`** (2007) | `150..200` | 25 | **25/25** · **25/25** · `0.0000%` · `0.46s` · `3.6 MB` | 25/25 · 25/25 · `0.0000%` · `2.1 MB` | 25/25 · 0/25 · `+1.6014%` · `52.6 MB` |
| **`Generated N=1000`** | `1000` | 15 | **15/15** · **15/15** · **`-10.3810%`** · `8.85s` · `10.3 MB` | 10/15 · 10/15 · `-8.4160%` · `6.8 MB` | 0/15 · 0/15 · — · `128.2 MB` |
| **`Generated N=10..500`** | `10..500` | 60 | **60/60** · **60/60** · **`-5.7633%`** · `0.81s` · `3.7 MB` | 60/60 · 60/60 · `-5.7350%` · `2.3 MB` | 44/60 · 44/60 · `-4.4263%` · `55.5 MB` |
| **`XL-TSPTW`** (Mở rộng cỡ siêu lớn) | `1k..20k` | 45 | **45/45** · **45/45** · **`-8.7455%`** · `43.43s` · **`21.5 MB`** | 9/45 · 9/45 · `-4.5068%` · `479.1 MB` | 0/45 · 0/45 · — · `335.5 MB` |
| **TỔNG HỢP (`8` Bộ)** | `10..20,000` | **585** | **`585/585 (100.0%)`** · **`585/585 (100.0%)`** | `544/585 (93.0%)` · `537/585 (91.8%)` | `408/585 (69.7%)` · `314/585 (53.7%)` |

### 3.2. Kiểm chứng chính thức `465/465` bài Quốc tế bằng `check_solution.cpp` (*López-Ibáñez*)

Toàn bộ **465/465** file nghiệm kinh điển của `ALNS v2 (120s)` đã được chấm độc lập trên file dữ liệu gốc bằng trình chấm chính thức [`scripts/check_solution.cpp`](scripts/check_solution.cpp) (*Manuel López-Ibáñez & Christian Blum*):
- **Hợp lệ tuyệt đối:** `465/465` bài có `constraint violations = 0`.
- **Khớp hoặc vượt BKS (Travel Time):** **`465/465` (`100.0%`)**, trong đó **vượt BKS công bố ở 2 bài**:
  1. **`AFG / rbg233.2` ($N = 231$, bất đối xứng):** `ALNS v2` đạt **`14,491`** (`TTB = 1.55s`, `makespan = 26220`, `violations = 0`) — tốt hơn BKS công bố `14,492` (*CAHDBS2, Kuroiwa & Beck 2024*) và **chạm đúng cận dưới toàn cục `14,491`** của *Baldacci et al. (2012)* (so với `ALNS v1 = 14,495`, `GVNS = 14,493`, `OR-Tools GLS = 14,691`). File hoán vị chuẩn: [`results/bench_120s/sol_rbg233.2_alns_v2.txt`](results/bench_120s/sol_rbg233.2_alns_v2.txt).
  2. **`SilvaUrrutia / n400w300.001` ($N = 400$):** `ALNS v2` đạt **`16,667`** (`TTB = 0.89s`, `makespan = 21733`, `violations = 0`), tốt hơn BKS `16,672` (`-5`).
- Trên bộ thực công nghiệp bất đối xứng **AFG (50 bài)**: `ALNS v2` giải quyết dứt điểm cả 3 bài lớn nhất mà `ALNS v1` từng hụt (`rbg193: 12536 → 12535`, `rbg233: 14994 → 14992`, `rbg233.2: 14495 → 14491`) và giảm TTB trung bình **7.5×** (`2.54s → 0.34s`).

### 3.3. Khả năng Mở rộng trên `XL-TSPTW` ($N = 1,000 \to 20,000$ — `45` bài, `120.0s` / bài)

| Quy mô $N$ | Số bài | **`ALNS v2 (120s)`** (`Feas` · `Avg Gap` · `Avg TTB` · `Avg RAM`) | `GVNS (120s)` (`Feas` · `Avg Gap` · `Avg RAM`) | `OR-Tools GLS (120s)` (`Feas` · `Avg RAM`) |
| :---: | :---: | :--- | :--- | :--- |
| **`1,000`** | 9 | **9/9** · **`-9.01%`** · `15.84s` · **`6.5 MB`** | 6/9 · `-6.17%` · `6.8 MB` | 0/9 · `80.7 MB` |
| **`2,500`** | 9 | **9/9** · **`-8.57%`** · `19.42s` · **`14.4 MB`** | 3/9 · `-1.17%` · `32.0 MB` | 0/9 · `138.3 MB` |
| **`5,000`** | 9 | **9/9** · **`-8.79%`** · `45.53s` · **`14.2 MB`** | **0/9** · — · `121.6 MB` | 0/9 · `259.1 MB` |
| **`10,000`** | 9 | **9/9** · **`-8.73%`** · `69.10s` · **`25.5 MB`** | **0/9** · — · `479.6 MB` | 0/9 · `399.2 MB` |
| **`20,000`** | 9 | **9/9** · **`-8.62%`** · `84.54s` · **`47.1 MB`** | **0/9** · — · **`1,760.7 MB`** (max `1.91 GB`) | 0/9 · **`802.9 MB`** |

- **`ALNS v2`** là bộ giải duy nhất đạt `100%` khả thi ở $N \ge 5,000$ (`45/45` bài), cải thiện trung bình **`-8.75%`** so với tour mốc của bộ sinh (nhóm `wide` giảm `-16.5%` đến `-19.5%`).
- Ở $N = 20,000$, Peak RAM của `ALNS v2` chỉ **`47.1 MB`** — thấp hơn **`37.4×`** so với `GVNS` (`1.76 GB`) và **`17.0×`** so với `OR-Tools GLS` (`803 MB`).

### 3.4. Đối sánh `75` Bài Open-TSPTW Dự án (kèm `CP-SAT` & `Heuristic`) & Ablation Study `7-Ops`
- **Khớp `100%` nghiệm tối ưu đã chứng minh:** Đạt chính xác `38/38` nghiệm `OPTIMAL` toàn cục của `OR-Tools CP-SAT` (`CP-SAT` chỉ khả thi `45/75`, `0/15` ở $N = 1000$). Chi tiết 60s đối chiếu 4 bộ giải tại [`results/comparison_detailed.md`](results/comparison_detailed.md).
- **Ablation Study Leave-One-Out `7-Ops` trên `N = 1000` (`15` bài, `60.0s`):** Chi tiết tại [`results/ablation_n1000/ablation_summary.md`](results/ablation_n1000/ablation_summary.md) — cấu hình đầy đủ **`00_full_7ops`** đạt hạng **#1 tuyệt đối (`AvgCost = 54,089.0`, `wide = 46,204.0`, `0` trận thua)**; loại bỏ bất kỳ 1 toán tử nào trong 7 toán tử đều làm tăng chi phí trung bình (`54,089.5` đến `54,097.7`).

### 3.5. Biểu đồ Trực quan (`300 DPI` — `results/figures/`)
- [`results/figures/fig1_convergence.png`](results/figures/fig1_convergence.png): Quỹ đạo hội tụ theo thời gian thực (`ALNS 7-Ops` vs `GVNS Baseline`).
- [`results/figures/fig2_operator_weights.png`](results/figures/fig2_operator_weights.png): Đóng góp kỷ lục & trọng số thích nghi của 7 toán tử.
- [`results/figures/fig3_scalability.png`](results/figures/fig3_scalability.png): Khả năng mở rộng từ $N = 10 \to 1000$ và trên bộ `SilvaUrrutia` ($N = 200 \to 400$).
- [`results/figures/fig4_ablation.png`](results/figures/fig4_ablation.png): Phân tích Leave-One-Out 7 toán tử trên $N = 1000$.

---

## 4. Cấu trúc Thư mục

```text
TSPTW/
├── CMakeLists.txt                       # Build C++20 (-O3 -Wall -Wextra) & 4 bộ CTest
├── include/                             # Header-only English docblocks (problem, solution, evaluator,
│                                        #   spatio_temporal_graph, time_warp_monoid, heuristic,
│                                        #   local_search, alns, utils)
├── src/                                 # Cài đặt C++20 ALNS v2 (7-Ops + 4-VND + TW-PX + XL Graph)
├── baseline/                            # Cài đặt đối chứng GVNS (da Silva & Urrutia, 2010) & quy đổi dữ liệu
├── tests/                               # 4 Unit tests: evaluator, xl_graph, heuristic, alns
├── scripts/                             # Orchestrator chạy thực nghiệm, kiểm chứng & vẽ biểu đồ:
│   ├── run_benchmark_suite.py           #   Runner hợp nhất (ALNS v2 / GVNS / OR-Tools GLS) + sinh báo cáo
│   ├── run_overnight_120s.sh            #   Script treo máy 120s cho 3 solver (-j 15 cho N<=1k, -j 5 cho XL)
│   ├── run_v2_7ops_120s.sh              #   Script chạy nhanh 585 bài độc lập cho ALNS v2 (7-Ops, -j 12, 120s)
│   ├── ortools_routing_solver.py        #   Đối chứng Google OR-Tools Routing Engine (GLS)
│   ├── check_solution.cpp               #   Trình chấm chính thức của Manuel López-Ibáñez & Christian Blum
│   ├── verify_with_official_checker.py  #   Kiểm chứng hàng loạt 465 bài kinh điển bằng check_solution.cpp
│   └── plot_charts.py                   #   Xuất 4 biểu đồ 300 DPI vào results/figures/
├── data/
│   ├── input/                           # 75 bài Open-TSPTW tự sinh (N = 10..1000) + reference_costs.csv
│   ├── lit_raw/ & lit_inp/              # 465 bài chuẩn quốc tế (5 bộ) gốc & đã quy đổi .inp
│   ├── xl_inp/                          # 45 bài XL-TSPTW (N = 1,000..20,000) + xl_reference_costs.csv
│   └── output/                          # Nghiệm .out tốt nhất
└── results/
    ├── bench_120s/                      # Kết quả đầy đủ 585 bài x 3 solver (120s) + comparison_summary.md
    ├── bench_v2_7ops_120s/              # Kết quả đối chứng bản tinh gọn 7-Ops (585 bài, 120s)
    ├── ablation_n1000/                  # Kết quả & log 8 cấu hình Ablation 7-Ops (60s)
    ├── generated_60s/                   # Kết quả & log 4 bộ giải trên 75 bài tự sinh (60s)
    ├── literature_closed_60s/           # Kết quả & log 4 bộ giải trên 290 bài cổ điển (60s)
    ├── literature_extra_60s/            # Kết quả & log ALNS v1 vs GVNS trên AFG (50) & SilvaUrrutia (125)
    ├── figures/                         # 4 biểu đồ phân tích thực nghiệm chuẩn 300 DPI
    └── comparison_detailed.{csv,md}     # Bảng đối chiếu chi tiết tổng hợp 75 bài
```

---

## 5. Hướng dẫn Build, Chạy Benchmark & Kiểm chứng Nghiệm

### 5.1. Biên dịch & Chạy toàn bộ 4 Unit Tests
```bash
cmake -B build && cmake --build build && ctest --test-dir build --output-on-failure
cmake -S baseline -B baseline/build && cmake --build baseline/build
```

### 5.2. Chạy giải bài lẻ, chạy Benchmark 120s & Kiểm chứng chính thức
```bash
# Giải 1 bài lẻ (Open-TSPTW hoặc XL-TSPTW N=20,000) bằng ALNS v2
./build/tsptw data/xl_inp/xl_n20000_wide_01.inp /tmp/xl20k.out alns -t 120.0 --seed 42

# Chạy toàn bộ benchmark 120s cho 3 solver (alns_v2 -> gvns -> ortools_gls) trên 8 bộ dữ liệu
./scripts/run_overnight_120s.sh

# Kiểm chứng toàn bộ 465 bài kinh điển bằng trình chấm chính thức check_solution.cpp
./.venv/bin/python scripts/verify_with_official_checker.py --routes-dir results/bench_120s/routes_alns_v2

# Hoặc chấm trực tiếp bài kỷ lục AFG/rbg233.2 (tourcost = 14491, violations = 0)
./build/check_solution data/lit_raw/AFG/rbg233.2.tw results/bench_120s/sol_rbg233.2_alns_v2.txt
```
