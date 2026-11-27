#ifndef BASELINE_GVNS_SOLVER_HPP
#define BASELINE_GVNS_SOLVER_HPP

#include "gvns_model.hpp"
#include <cstdint>
#include <string>

namespace baseline {

/**
 * Tham số cấu hình của thuật toán GVNS (da Silva & Urrutia, 2010):
 * - levelMax      : Bậc nhiễu tối đa của VNS Pha 2 (mặc định trong bài báo = 8).
 * - iterPerLevel  : Số lần lặp không cải thiện trước khi tăng `level` (mặc định bài báo = 30).
 * - maxStarts     : Số vòng Multi-start GVNS (bài báo dùng 30 vòng nếu không giới hạn thời gian;
 *                   nếu chạy theo ngân sách thời gian cố định `runUntilTimeLimit = true`,
 *                   thuật toán lặp Multi-start liên tục cho đến hết `timeLimitSec`).
 * - timeLimitSec  : Giới hạn thời gian tối đa cho 1 instance (mặc định 3.0 giây để so công bằng với ALNS).
 * - seed          : Hạt giống ngẫu nhiên (mặc định 42 để tái lập kết quả 100%).
 */
struct GVNSConfig {
    int levelMax = 8;
    int iterPerLevel = 30;
    int maxStarts = 30;
    double timeLimitSec = 3.0;
    bool runUntilTimeLimit = true;
    uint32_t seed = 42;
};

RouteSolution solveGVNS(const Instance &inst,
                        const GVNSConfig &cfg = GVNSConfig{},
                        const std::string &logFilePath = "");

} // namespace baseline

#endif
