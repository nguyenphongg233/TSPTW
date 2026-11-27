#ifndef BASELINE_PHASE1_FEASIBILITY_HPP
#define BASELINE_PHASE1_FEASIBILITY_HPP

#include "gvns_model.hpp"
#include <random>

namespace baseline {

/**
 * Pha 1 của da Silva & Urrutia (2010) — tương ứng lớp `TSPTWCons` trong `sashakh/TSPTW`:
 * - Mục tiêu: Tìm một lộ trình khả thi (P(tour) == 0) bắt đầu từ một hoán vị ngẫu nhiên.
 * - Phương pháp:
 *     1. Sinh hoán vị ngẫu nhiên `tour[1..N]` (cố định `tour[0] = 0`).
 *     2. Chạy Local Search láng giềng 1-shift theo phân hoạch tập đỉnh:
 *        - Tập `violatedPositions` (U): các vị trí k đang bị trễ hạn (F_k > l_{tour[k]}).
 *        - Tập `satisfiedPositions` (F): các vị trí k không bị trễ hạn (F_k <= l_{tour[k]}).
 *        Lần lượt thử dịch chuyển:
 *          (a) Đỉnh thuộc U dịch về phía đầu tuyến (backward shift)
 *          (b) Đỉnh thuộc F dịch về phía cuối tuyến (forward shift)
 *          (c) Đỉnh thuộc U dịch về phía cuối tuyến (forward shift)
 *          (d) Đỉnh thuộc F dịch về phía đầu tuyến (backward shift)
 *        kết hợp cắt tỉa sớm bằng `compatible` và cập nhật hậu tố cộng dồn từ vị trí đổi nhỏ nhất.
 *     3. Nếu chưa đạt P(tour) == 0, áp dụng VNS Shaking (dịch chuyển ngẫu nhiên `level` lần,
 *        với `level` tăng từ 1 đến `N / 2`; vượt ngưỡng thì khởi tạo lại ngẫu nhiên).
 */
class Phase1Feasibility {
public:
    explicit Phase1Feasibility(const Instance &inst);

    // Trả về một RouteSolution; nếu tìm được khả thi trước deadline thì sol.feasible == true
    RouteSolution construct(std::mt19937 &rng,
                            const WallTimer &timer,
                            double timeLimitSec);

private:
    const Instance &inst_;
    std::vector<int64_t> finishPrefix_;  // F_k tại vị trí k (0..N)
    std::vector<int64_t> penaltyPrefix_; // Tổng phạt cộng dồn sum_{j=1..k} omega_j
    int dirtyFromPos_ = 0;               // Vị trí nhỏ nhất bị thay đổi cần tính lại hậu tố

    std::vector<int> violatedPositions_;  // U: danh sách vị trí bị vi phạm Time Window
    std::vector<int> satisfiedPositions_; // F: danh sách vị trí thỏa mãn Time Window

    RouteSolution createRandomTour(std::mt19937 &rng);
    int64_t recomputePenaltyIncremental(const std::vector<int> &tour) noexcept;
    void shiftAndMarkDirty(std::vector<int> &tour, int fromPos, int toPos) noexcept;
    void partitionPositions(const std::vector<int> &tour) noexcept;
    int64_t runPenaltyLocalSearch(std::vector<int> &tour,
                                  std::mt19937 &rng,
                                  const WallTimer &timer,
                                  double timeLimitSec) noexcept;
};

} // namespace baseline

#endif
