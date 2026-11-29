#ifndef PROBLEM_HPP
#define PROBLEM_HPP

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <istream>
#include <string>
#include <vector>

/**
 * Time-window and service parameters for a single customer in Open-TSPTW:
 * - `e` (earliest) : Earliest allowed service start time.
 * - `l` (latest)   : Latest allowed service completion time.
 * - `s` (service)  : Service duration at this customer.
 */
struct Customer {
    int e, l, s;

    explicit Customer(int e, int l, int s) : e(e), l(l), s(s) {}
    Customer() : Customer(0, 0, 0) {}
};

/**
 * Hybrid dense/parametric input instance model for Open- and XL-TSPTW:
 * - Node `0` represents the starting depot at time 0; nodes `1..n` are customers.
 * - In dense mode (`coordMode == false`), stores a contiguous `(n + 1) x (n + 1)` flat
 *   matrix `travel` for arbitrary explicit distance tables (`open_travel_v2`).
 * - In parametric coordinate mode (`coordMode == true`, `XL_COORD_TW_V1`), stores only
 *   `O(N)` 2D coordinates `(coordX, coordY)` and evaluates `getTravel(u, v)` on the fly
 *   in `O(1)` inside L1/L2 cache, scaling cleanly to `N = 20,000+` with `< 1 MB` RAM:
 *     - `metricMode == 0` : Open Euclidean (`int(sqrt(dx^2 + dy^2)) + 1`).
 *     - `metricMode == 1` : Closed-to-Open Euclidean with sink customer `n` returning to `0`.
 *     - `metricMode == 2` : Asymmetric Euclidean + directional wind/grade drift.
 */
struct Problem {
    int n              = 0;
    bool coordMode     = false;
    int metricMode     = 0;
    int windX          = 0;
    int windY          = 0;
    int sinkBigM       = 100000000;
    std::vector<Customer> customers;
    std::vector<int> travel;
    std::vector<int> coordX;
    std::vector<int> coordY;

    Problem() = default;
    explicit Problem(int n, bool useCoordMode = false) : n(n), coordMode(useCoordMode) {
        customers.resize(static_cast<size_t>(n + 1));
        if (useCoordMode) {
            coordX.assign(static_cast<size_t>(n + 1), 0);
            coordY.assign(static_cast<size_t>(n + 1), 0);
        } else {
            travel.resize(static_cast<size_t>(n + 1) * (n + 1));
        }
    }

    int computeCoordTravel(int u, int v) const noexcept {
        if (u == v) return 0;
        if (metricMode == 1) {
            if (u == n) return sinkBigM;
            if (v == n) v = 0;
            if (u == v) return 0;
        }
        const int64_t dx = static_cast<int64_t>(coordX[v]) - coordX[u];
        const int64_t dy = static_cast<int64_t>(coordY[v]) - coordY[u];
        const int base = static_cast<int>(std::sqrt(static_cast<double>(dx * dx + dy * dy))) + 1;
        if (metricMode == 2) {
            const int64_t drift = (dx * windX + dy * windY) / 100;
            return std::max(1, base + static_cast<int>(drift));
        }
        return base;
    }

    int getTravel(int u, int v) const noexcept {
        if (!coordMode) {
            return travel[static_cast<size_t>(u) * (n + 1) + v];
        }
        return computeCoordTravel(u, v);
    }

    bool loadFromStream(std::istream &in);
    bool loadFromFile(const std::string &filename);
};

#endif
