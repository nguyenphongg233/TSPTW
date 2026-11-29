#ifndef SPATIO_TEMPORAL_GRAPH_HPP
#define SPATIO_TEMPORAL_GRAPH_HPP

#include "problem.hpp"
#include "solution.hpp"
#include <cstdint>
#include <vector>

/**
 * Sparse directed Spatio-Temporal Candidate Graph and Online Edge-Q learner:
 * - For `N <= denseLimit` (default 2,500), performs exact 3-pass Open-TSPTW constraint
 *   propagation (`[tightE, tightL]`) and builds full `O(N^2)` compatibility + exact
 *   directed outgoing (`outCandidates`) and incoming (`inCandidates`) candidate lists.
 * - For `N > denseLimit` (`XL-TSPTW` up to `N = 20,000+`), avoids any `O(N^2)` allocation
 *   by combining a 2D spatial grid index with temporal sliding windows (`O(N log N)` time
 *   and `O(K * N)` memory), evaluating `isCompatible(u, v)` on the fly in `O(1)`.
 * - Maintains an Online Edge-Q table over candidate arcs, rewarding edges that appear
 *   in newly discovered elite/improving tours and periodically re-ranking candidate lists.
 */
class SpatioTemporalGraph {
public:
    explicit SpatioTemporalGraph(const Problem &prob, int candidateK = 48, int denseLimit = 2500);

    int n() const noexcept { return prob_.n; }
    int candidateK() const noexcept { return candidateK_; }
    bool hasDenseCompatibility() const noexcept { return useDenseCompat_; }

    int64_t tightenedEarliest(int u) const noexcept { return tightE_[u]; }
    int64_t tightenedLatest(int u) const noexcept { return tightL_[u]; }

    bool isCompatible(int u, int v) const noexcept {
        if (u == v || v <= 0 || u < 0 || u > prob_.n || v > prob_.n) return false;
        if (useDenseCompat_) {
            return compatible_[static_cast<size_t>(u) * (prob_.n + 1) + v] != 0;
        }
        const int64_t leaveU = (u == 0) ? 0 : (tightE_[u] + prob_.customers[u].s);
        const int64_t finV = std::max<int64_t>(leaveU + prob_.getTravel(u, v), tightE_[v])
                           + prob_.customers[v].s;
        return finV <= tightL_[v];
    }

    const std::vector<int> &outCandidates(int u) const noexcept { return outCandidates_[u]; }
    const std::vector<int> &inCandidates(int v) const noexcept { return inCandidates_[v]; }
    const std::vector<int> &urgentOrder() const noexcept { return urgentOrder_; }

    void reinforceSolution(const Solution &sol, double rewardWeight = 1.0) noexcept;
    void decayAndReorder(double decayFactor = 0.90) noexcept;
    double edgeBonus(int u, int v) const noexcept;

private:
    const Problem &prob_;
    int candidateK_       = 48;
    bool useDenseCompat_  = true;
    std::vector<int64_t> tightE_;
    std::vector<int64_t> tightL_;
    std::vector<uint8_t> compatible_;
    std::vector<std::vector<int>> outCandidates_;
    std::vector<std::vector<int>> inCandidates_;
    std::vector<std::vector<float>> outScores_;
    std::vector<int> urgentOrder_;

    void buildDenseExact();
    void buildSparseSubquadratic();
};

#endif
