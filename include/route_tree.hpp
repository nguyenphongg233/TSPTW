#ifndef ROUTE_TREE_HPP
#define ROUTE_TREE_HPP

#include "problem.hpp"
#include "solution.hpp"
#include "time_warp_monoid.hpp"
#include <cstdint>
#include <vector>

/**
 * Dynamic `O(log N)` sequence container backed by a contiguous array-based Implicit Treap
 * augmented with `BiSegment` (Bidirectional 5-Tuple Time-Warp Monoid) and lazy reversal:
 * - Zero dynamic heap allocations after initialization: customer `u` (`1..n`) maps directly
 *   to `nodes_[u]`, allowing `O(log N)` lookup of `positionOf(u)` via parent pointers.
 * - Evaluates and applies arbitrary single-tour moves in `O(log N)` worst-case time even at
 *   `N = 20,000` on a single CPU thread:
 *     1. `insertCustomerAt` / `eraseAt` / `queryInsertAt`
 *     2. `queryRelocate` / `applyRelocate`
 *     3. `queryOrOpt` / `applyOrOpt` (both forward and reversed block orientation)
 *     4. `queryTwoOpt` / `applyTwoOpt` (`O(log N)` lazy segment reversal)
 *     5. `querySwapSegments` / `applySwapSegments` (generalized 2-block Cross-Exchange)
 */
class RouteTree {
public:
    RouteTree() = default;
    explicit RouteTree(const Problem &prob, uint32_t seed = 42);

    void init(const Problem &prob, uint32_t seed = 42);
    void clear() noexcept;
    void buildFromRoute(const std::vector<int> &route);
    void extractRoute(std::vector<int> &outRoute) const;
    void syncToSolution(Solution &sol) const;

    int size() const noexcept { return root_ == 0 ? 0 : nodes_[root_].sz; }
    bool empty() const noexcept { return root_ == 0; }
    bool contains(int customer) const noexcept {
        return customer >= 1 && customer <= n_ && nodes_[customer].inRoute != 0;
    }

    int customerAt(int pos) const noexcept;
    int positionOf(int customer) noexcept;
    void getContext(int customer, int &outPos, int &outPrev, int &outNext) noexcept;
    int lowerBoundFinishTime(int64_t targetTime) noexcept;

    TourMetrics metrics() const noexcept;
    const BiSegment &rootSegment() const noexcept { return nodes_[root_].seg; }

    TourMetrics queryInsertAt(int pos, int customer) noexcept;
    void insertCustomerAt(int pos, int customer) noexcept;
    int eraseAt(int pos) noexcept;
    bool eraseCustomer(int customer) noexcept;

    TourMetrics queryRelocate(int fromPos, int toPos) noexcept;
    void applyRelocate(int fromPos, int toPos) noexcept;

    TourMetrics queryOrOpt(int fromPos, int segLen, int insBefore, bool reverseBlock = false) noexcept;
    void applyOrOpt(int fromPos, int segLen, int insBefore, bool reverseBlock = false) noexcept;

    TourMetrics queryTwoOpt(int l, int r) noexcept;
    void applyTwoOpt(int l, int r) noexcept;

    TourMetrics querySwapSegments(int pos1, int len1, int pos2, int len2) noexcept;
    void applySwapSegments(int pos1, int len1, int pos2, int len2) noexcept;

private:
    struct Node {
        int left       = 0;
        int right      = 0;
        int parent     = 0;
        int sz         = 0;
        uint32_t prio  = 0;
        uint8_t rev    = 0;
        uint8_t inRoute = 0;
        BiSegment seg;
    };

    const Problem *prob_ = nullptr;
    int n_               = 0;
    int root_            = 0;
    std::vector<Node> nodes_;
    std::vector<BiSegment> singleSeg_;

    void applyRev(int x) noexcept;
    void pushDown(int x) noexcept;
    void pullUp(int x) noexcept;

    void splitBySize(int cur, int k, int &leftTree, int &rightTree) noexcept;
    int mergeTrees(int leftTree, int rightTree) noexcept;
    void collectInOrder(int cur, bool revFlag, std::vector<int> &out) const;
};

#endif
