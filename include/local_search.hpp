#ifndef LOCAL_SEARCH_HPP
#define LOCAL_SEARCH_HPP

#include "problem.hpp"
#include "route_tree.hpp"
#include "solution.hpp"
#include "spatio_temporal_graph.hpp"
#include "utils.hpp"
#include <cstdint>
#include <memory>
#include <random>
#include <vector>

/**
 * Single-threaded Directed VND + Guided Time-Warp Local Search Engine for Open- and XL-TSPTW:
 * - Backed by `SpatioTemporalGraph` (separate directed `outCandidates` & `inCandidates` plus
 *   Online Edge-Q scoring) and Lin-Kernighan `Don't-Look Bits` (`dlb_`) to prune inactive regions.
 * - Explores five neighborhoods on asymmetric and large-scale instances:
 *     1. `relocate`       (1-shift)        : Relocates a single customer across directed candidates.
 *     2. `orOpt`          (Or-opt-2/3/4)   : Relocates contiguous blocks (forward & reversed).
 *     3. `twoOpt`         (2-opt)          : Reverses a contiguous route subsegment.
 *     4. `swapMoves`      (2-exchange)     : Exchanges two single customers.
 *     5. `crossExchange`  (2-block swap)   : Exchanges short crane/corridor blocks `(1,2), (2,1), (2,2)`.
 * - Supports both `O(log N)` Implicit-Treap VND (`runTreeVND`) for `XL-TSPTW` (`N` up to `20,000+`)
 *   and Guided Time-Warp Tunneling (`tunnelWithTimeWarp`) across narrow infeasible ridges.
 */
class LocalSearchEngine {
public:
    explicit LocalSearchEngine(const Problem &prob,
                               int candidateK = 48,
                               std::shared_ptr<SpatioTemporalGraph> sharedGraph = nullptr);

    const SpatioTemporalGraph &graph() const noexcept { return *graph_; }
    SpatioTemporalGraph &mutableGraph() noexcept { return *graph_; }

    bool isCompatible(int u, int v) const noexcept { return graph_->isCompatible(u, v); }
    int64_t tightenedEarliest(int u) const noexcept { return graph_->tightenedEarliest(u); }
    int64_t tightenedLatest(int u) const noexcept { return graph_->tightenedLatest(u); }

    void resetDontLookBits() noexcept;

    bool relocate(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec);
    bool orOpt(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec);
    bool swapMoves(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec);
    bool twoOpt(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec);
    bool crossExchange(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec);

    bool runVND(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec);

    bool runTreeVND(RouteTree &tree,
                    std::mt19937 &rng,
                    const Timer &timer,
                    double timeLimitSec,
                    double lambdaTW = 0.0);

    bool tunnelWithTimeWarp(Solution &sol,
                            std::mt19937 &rng,
                            const Timer &timer,
                            double timeLimitSec,
                            double baseLambdaTW = 0.35);

private:
    const Problem &prob_;
    std::shared_ptr<SpatioTemporalGraph> graph_;
    RouteTree workTree_;

    std::vector<uint8_t> dlb_;
    bool hasPolishedSignature_ = false;
    int selectiveCallCounter_  = 0;
    std::vector<int> lastPolishedPred_;
    std::vector<int> lastPolishedSucc_;
    std::vector<int> activeIndices_;
    std::vector<int> posOfNode_;
    std::vector<int64_t> maxLatestStart_;

    void markNeighborsActive(int u) noexcept;
    void initSelectiveDLB(const Solution &sol) noexcept;
    void recordPolishedSignature(const Solution &sol) noexcept;
    void rebuildMaxLatestStart(const Solution &sol) noexcept;
    void updateMaxLatestStart(const Solution &sol, int minPos, int maxPos) noexcept;

    bool isRelocateFeasible(const Solution &sol, int fromPos, int toPos) const noexcept;
    void applyRelocate(Solution &sol, int fromPos, int toPos, int64_t deltaCost) noexcept;

    bool isOrOptFeasible(const Solution &sol, int fromPos, int segLen, int insBefore, bool revBlock = false) const noexcept;
    void applyOrOpt(Solution &sol, int fromPos, int segLen, int insBefore, int64_t deltaCost, bool revBlock = false) noexcept;
    bool runOrOptPass(Solution &sol, int segLen, bool allowReverse, std::mt19937 &rng, const Timer &timer, double timeLimitSec);

    bool isSwapFeasible(const Solution &sol, int i, int j) const noexcept;
    void applySwap(Solution &sol, int i, int j, int64_t deltaCost) noexcept;

    bool isCrossExchangeFeasible(const Solution &sol, int pos1, int len1, int pos2, int len2) const noexcept;
    void applyCrossExchange(Solution &sol, int pos1, int len1, int pos2, int len2, int64_t deltaCost) noexcept;

    int check2OptFeasibility(const Solution &sol, int l, int r) const noexcept;
    void apply2Opt(Solution &sol, int l, int r, int64_t deltaCost) noexcept;

    bool treeRelocatePass(RouteTree &tree, std::mt19937 &rng, const Timer &timer, double timeLimitSec, double lambdaTW);
    bool treeOrOptPass(RouteTree &tree, int segLen, std::mt19937 &rng, const Timer &timer, double timeLimitSec, double lambdaTW);
    bool treeTwoOptPass(RouteTree &tree, std::mt19937 &rng, const Timer &timer, double timeLimitSec, double lambdaTW);
    bool treeSwapPass(RouteTree &tree, std::mt19937 &rng, const Timer &timer, double timeLimitSec, double lambdaTW);
};

bool improveWithLocalSearch(const Problem &prob,
                            Solution &sol,
                            uint32_t seed = 42,
                            double timeLimitSec = 1.0);

#endif
