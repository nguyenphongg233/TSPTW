#ifndef BASELINE_LOCAL_SEARCH_HPP
#define BASELINE_LOCAL_SEARCH_HPP

#include "gvns_model.hpp"
#include <random>

namespace baseline {

/**
 * Các toán tử Tìm kiếm Cục bộ (Pha 2 — giữ nguyên tính khả thi P(tour) == 0, tối ưu travelCost):
 * 1. `Local1Shift` (tương ứng `LocalGenius` trong `sashakh/TSPTW` — láng giềng 1-shift / relocate):
 *    - Chọn ngẫu nhiên không lặp một vị trí `fromPos` in {1..N}, thử chèn sang vị trí `toPos`
 *      sao cho giảm `travelCost` (deltaCost < 0) và giữ nguyên tính khả thi của hậu tố.
 * 2. `Local2Opt` (tương ứng `Local2Opt` trong `sashakh/TSPTW` — đảo đoạn `tour[i+1 .. j]`):
 *    - Đã hiệu chỉnh công thức deltaCost chuẩn xác cho Open-TSPTW và tách biệt hoàn toàn
 *      thời gian phục vụ `s_u` khỏi chi phí cạnh để tránh sai số (s_{n3} - s_{n2}) của code gốc,
 *      đồng thời hỗ trợ cả ma trận đối xứng lẫn bất đối xứng.
 * 3. `LocalVND` (Variable Neighborhood Descent):
 *    - Lặp `Local1Shift` -> `Local2Opt`; nếu `Local2Opt` cải thiện được nghiệm thì quay lại `Local1Shift`.
 */

class Local1Shift {
public:
    explicit Local1Shift(const Instance &inst);

    void improve(RouteSolution &sol,
                 std::mt19937 &rng,
                 const WallTimer &timer,
                 double timeLimitSec);

    // Dùng chung cho cả bước VNS Shaking (kiểm tra nhanh tính khả thi khi dịch từ fromPos sang toPos)
    static bool isShiftFeasible(const Instance &inst,
                                const RouteSolution &sol,
                                int fromPos,
                                int toPos) noexcept;

    // Thực hiện phép 1-shift và cập nhật finishTime + travelCost tương ứng
    static void applyFeasibleShift(const Instance &inst,
                                   RouteSolution &sol,
                                   int fromPos,
                                   int toPos,
                                   int64_t deltaCost) noexcept;

private:
    const Instance &inst_;
    std::vector<int> candidatePositions_;

    int tryImprovePosition(RouteSolution &sol, int fromPos) noexcept;
};

class Local2Opt {
public:
    explicit Local2Opt(const Instance &inst);

    void improve(RouteSolution &sol,
                 std::mt19937 &rng,
                 const WallTimer &timer,
                 double timeLimitSec);

private:
    const Instance &inst_;
    std::vector<int> candidateCuts_;
    std::vector<int64_t> fwdCostPrefix_; // fwdCostPrefix_[k] = sum_{m=1..k} t_{tour[m-1], tour[m]}
    std::vector<int64_t> revCostPrefix_; // revCostPrefix_[k] = sum_{m=1..k} t_{tour[m], tour[m-1]}

    void rebuildEdgeCostPrefixes(const RouteSolution &sol) noexcept;

    // Trả về:
    //   0  : khả thi
    //  -1  : vi phạm ngay cạnh nối đầu (tour[i] -> tour[j])
    //  -2  : vi phạm bên trong đoạn bị đảo ngược (cho phép cắt tỉa vòng lặp j giống code gốc)
    //  -3  : vi phạm tại cạnh nối ra hoặc hậu tố phía sau j
    int check2OptFeasibility(const RouteSolution &sol, int i, int j) const noexcept;

    void applyFeasible2Opt(RouteSolution &sol, int i, int j, int64_t deltaCost) noexcept;
};

class LocalVND {
public:
    explicit LocalVND(const Instance &inst);

    void improve(RouteSolution &sol,
                 std::mt19937 &rng,
                 const WallTimer &timer,
                 double timeLimitSec);

private:
    Local1Shift shiftSearch_;
    Local2Opt twoOptSearch_;
};

} // namespace baseline

#endif
