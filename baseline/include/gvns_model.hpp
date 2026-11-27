#ifndef BASELINE_GVNS_MODEL_HPP
#define BASELINE_GVNS_MODEL_HPP

#include <chrono>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

namespace baseline {

/**
 * ============================================================================
 * QUY ƯỚC KÝ HIỆU TOÁN HỌC (NOTATION) — Chuẩn hóa theo open_travel_v2
 * ============================================================================
 * - Tập đỉnh: V = {0, 1, ..., N}, trong đó:
 *     + 0          : Depot xuất phát tại thời điểm F_0 = 0 (e_0 = 0, s_0 = 0).
 *     + 1 .. N     : N khách hàng cần phục vụ đúng 1 lần.
 * - Mỗi khách hàng u in {1..N} có:
 *     + earliest[u]    (e_u) : Thời điểm sớm nhất được phép BẮT ĐẦU phục vụ.
 *     + latest[u]      (l_u) : Thời điểm muộn nhất phải HOÀN THÀNH phục vụ.
 *     + service[u]     (s_u) : Thời gian phục vụ tại u.
 *     + latestStart[u] (b_u = l_u - s_u) : Thời điểm muộn nhất bắt đầu phục vụ
 *                              (tương ứng với `duedate` trong da Silva & Urrutia 2010).
 * - Ma trận di chuyển:
 *     + travel(u, v)   (t_{u,v}) : Thời gian/chi phí di chuyển trực tiếp từ u sang v.
 * - Biểu diễn lộ trình `tour` kích thước (N + 1):
 *     + tour[0] = 0 (cố định depot ở đầu).
 *     + (tour[1], ..., tour[N]) là một hoán vị của {1, ..., N}.
 * - Lan truyền thời gian dọc lộ trình (k = 1 .. N, u = tour[k-1], v = tour[k]):
 *     + A_k = F_{k-1} + t_{u,v}         (thời điểm đến v)
 *     + B_k = max(A_k, e_v)             (thời điểm bắt đầu phục vụ v)
 *     + F_k = B_k + s_v                 (thời điểm hoàn thành phục vụ v = finishTime[k])
 * - Ràng buộc & Phạt vi phạm Time Window (Pha 1):
 *     + Vi phạm tại vị trí k : omega_k = max(0, F_k - l_v)
 *     + Tổng độ phạt         : P(tour) = sum_{k=1..N} omega_k   (khả thi <=> P(tour) == 0)
 * - Hàm mục tiêu Open-TSPTW (Pha 2 - không quay về depot 0):
 *     + C(tour) = travelCost = sum_{k=1..N} t_{tour[k-1], tour[k]}
 * ============================================================================
 */

class WallTimer {
public:
    WallTimer() : start_(std::chrono::steady_clock::now()) {}

    void reset() noexcept {
        start_ = std::chrono::steady_clock::now();
    }

    double elapsedSeconds() const noexcept {
        auto now = std::chrono::steady_clock::now();
        return std::chrono::duration<double>(now - start_).count();
    }

private:
    std::chrono::steady_clock::time_point start_;
};

struct Instance {
    int n = 0;                       // Số lượng khách hàng N (tổng số đỉnh là N + 1)
    std::vector<int> earliest;       // e_u : kích thước N + 1 (e_0 = 0)
    std::vector<int> latest;         // l_u : kích thước N + 1 (hạn hoàn thành phục vụ)
    std::vector<int> service;        // s_u : kích thước N + 1 (s_0 = 0)
    std::vector<int> latestStart;    // b_u = l_u - s_u : hạn bắt đầu phục vụ
    std::vector<int> travelMatrix;   // Ma trận phẳng (N + 1) x (N + 1): t_{u, v}
    std::vector<uint8_t> compatible; // compatible(u, v) = 1 nếu u có thể đứng trước v

    Instance() = default;
    explicit Instance(int numCustomers);

    int travel(int u, int v) const noexcept {
        return travelMatrix[static_cast<size_t>(u) * (n + 1) + v];
    }

    bool isCompatible(int u, int v) const noexcept {
        return compatible[static_cast<size_t>(u) * (n + 1) + v] != 0;
    }

    bool loadFromStream(std::istream &in);
    bool loadFromFile(const std::string &filename);

    // Tiền xử lý cặp đỉnh tương thích (Gendreau et al., 1998 / da Silva & Urrutia, 2010):
    // u không thể đứng trước v nếu xuất phát sớm nhất từ u vẫn làm v trễ hạn:
    //   e_u + s_u + t_{u,v} + s_v > l_v
    void buildCompatibilityMatrix() noexcept;
};

struct RouteSolution {
    std::vector<int> tour;           // tour[0] = 0; tour[1..N] là hoán vị của 1..N
    std::vector<int64_t> finishTime; // finishTime[k] = F_k (k = 0..N, F_0 = 0)
    int64_t travelCost = 0;          // C(tour) = sum_{k=1..N} t_{tour[k-1], tour[k]}
    int64_t completionTime = 0;      // F_N = finishTime[N]
    int64_t penalty = 0;             // P(tour) = sum_{k=1..N} max(0, F_k - l_{tour[k]})
    bool feasible = false;           // P(tour) == 0 và tour[1..N] là hoán vị hợp lệ

    RouteSolution() = default;
    explicit RouteSolution(int n);

    // Xuất nghiệm ra định dạng chuẩn open_travel_v2 (.out): dòng 1 là N, dòng 2 là s_1 .. s_N
    void printOpenRoute(std::ostream &out = std::cout) const;
};

// Kiểm tra hoán vị chuẩn xác và tính đầy đủ F_k, travelCost, completionTime, penalty
bool evaluateFullRoute(const Instance &inst, RouteSolution &sol, bool checkPermutation = true);

// Dịch chuyển phần tử tại vị trí `fromPos` sang vị trí `toPos` (1-shift / insertion move)
void apply1ShiftMove(std::vector<int> &tour, int fromPos, int toPos) noexcept;

} // namespace baseline

#endif
