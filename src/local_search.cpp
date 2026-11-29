#include "local_search.hpp"
#include "evaluator.hpp"
#include "heuristic.hpp"
#include <algorithm>
#include <limits>
#include <utility>

namespace {
constexpr int64_t LS_INFEASIBLE_SLACK = -1000000000000000LL;
}

LocalSearchEngine::LocalSearchEngine(const Problem &prob,
                                     int candidateK,
                                     std::shared_ptr<SpatioTemporalGraph> sharedGraph)
    : prob_(prob),
      graph_(sharedGraph ? std::move(sharedGraph)
                         : std::make_shared<SpatioTemporalGraph>(prob, std::max(20, candidateK))),
      workTree_(prob, 1337U),
      dlb_(static_cast<size_t>(prob.n + 1), 0),
      lastPolishedPred_(static_cast<size_t>(prob.n + 1), -1),
      lastPolishedSucc_(static_cast<size_t>(prob.n + 1), -1),
      posOfNode_(static_cast<size_t>(prob.n + 1), -1),
      maxLatestStart_(static_cast<size_t>(std::max(1, prob.n)), 0) {
    activeIndices_.reserve(static_cast<size_t>(std::max(1, prob.n)));
}

void LocalSearchEngine::resetDontLookBits() noexcept {
    std::fill(dlb_.begin(), dlb_.end(), 0);
    hasPolishedSignature_ = false;
}

void LocalSearchEngine::initSelectiveDLB(const Solution &sol) noexcept {
    const int n = prob_.n;
    selectiveCallCounter_++;
    if (!hasPolishedSignature_ || n <= 1500 || (selectiveCallCounter_ % 20 == 0) ||
        static_cast<int>(sol.route.size()) != n) {
        std::fill(dlb_.begin(), dlb_.end(), 0);
        return;
    }

    std::fill(dlb_.begin(), dlb_.end(), 1);
    for (int k = 0; k < n; k++) {
        const int u = sol.route[k];
        const int pred = (k == 0) ? 0 : sol.route[k - 1];
        const int succ = (k + 1 < n) ? sol.route[k + 1] : 0;
        if (lastPolishedPred_[u] != pred || lastPolishedSucc_[u] != succ) {
            dlb_[u] = 0;
            if (pred >= 1) dlb_[pred] = 0;
            if (succ >= 1) dlb_[succ] = 0;
        }
    }
}

void LocalSearchEngine::recordPolishedSignature(const Solution &sol) noexcept {
    const int n = prob_.n;
    if (n <= 1500 || static_cast<int>(sol.route.size()) != n) return;
    for (int k = 0; k < n; k++) {
        const int u = sol.route[k];
        lastPolishedPred_[u] = (k == 0) ? 0 : sol.route[k - 1];
        lastPolishedSucc_[u] = (k + 1 < n) ? sol.route[k + 1] : 0;
    }
    hasPolishedSignature_ = true;
}

void LocalSearchEngine::markNeighborsActive(int u) noexcept {
    if (u >= 1 && u <= prob_.n) {
        dlb_[u] = 0;
    }
}

void LocalSearchEngine::rebuildMaxLatestStart(const Solution &sol) noexcept {
    const int n = prob_.n;
    maxLatestStart_.resize(static_cast<size_t>(n));
    if (n <= 0) return;

    const int lastNode = sol.route[n - 1];
    const int64_t lastCap = static_cast<int64_t>(prob_.customers[lastNode].l) - prob_.customers[lastNode].s;
    maxLatestStart_[n - 1] = (prob_.customers[lastNode].e <= lastCap) ? lastCap : LS_INFEASIBLE_SLACK;

    for (int k = n - 2; k >= 0; k--) {
        if (maxLatestStart_[k + 1] <= LS_INFEASIBLE_SLACK / 2) {
            maxLatestStart_[k] = LS_INFEASIBLE_SLACK;
            continue;
        }
        const int v = sol.route[k];
        const int w = sol.route[k + 1];
        const int64_t ownCap = static_cast<int64_t>(prob_.customers[v].l) - prob_.customers[v].s;
        const int64_t propCap = maxLatestStart_[k + 1] - prob_.getTravel(v, w) - prob_.customers[v].s;
        const int64_t limitB = std::min(ownCap, propCap);
        maxLatestStart_[k] = (prob_.customers[v].e <= limitB) ? limitB : LS_INFEASIBLE_SLACK;
    }
}

void LocalSearchEngine::updateMaxLatestStart(const Solution &sol, int minPos, int maxPos) noexcept {
    const int n = prob_.n;
    if (n <= 0) return;
    int k = std::min(n - 1, maxPos);

    if (k == n - 1) {
        const int lastNode = sol.route[n - 1];
        const int64_t lastCap = static_cast<int64_t>(prob_.customers[lastNode].l) - prob_.customers[lastNode].s;
        maxLatestStart_[n - 1] = (prob_.customers[lastNode].e <= lastCap) ? lastCap : LS_INFEASIBLE_SLACK;
        k--;
    }

    for (; k >= 0; k--) {
        int64_t newVal = LS_INFEASIBLE_SLACK;
        if (maxLatestStart_[k + 1] > LS_INFEASIBLE_SLACK / 2) {
            const int v = sol.route[k];
            const int w = sol.route[k + 1];
            const int64_t ownCap = static_cast<int64_t>(prob_.customers[v].l) - prob_.customers[v].s;
            const int64_t propCap = maxLatestStart_[k + 1] - prob_.getTravel(v, w) - prob_.customers[v].s;
            const int64_t limitB = std::min(ownCap, propCap);
            if (prob_.customers[v].e <= limitB) {
                newVal = limitB;
            }
        }
        if (k < minPos && newVal == maxLatestStart_[k]) {
            break;
        }
        maxLatestStart_[k] = newVal;
    }
}

bool LocalSearchEngine::isRelocateFeasible(const Solution &sol, int fromPos, int toPos) const noexcept {
    if (fromPos == toPos) return true;
    const int n = prob_.n;

    auto stepTo = [&](int prevNode, int nextNode, int64_t &currFinish) noexcept -> bool {
        const int64_t arr = currFinish + prob_.getTravel(prevNode, nextNode);
        const int64_t st = std::max<int64_t>(arr, prob_.customers[nextNode].e);
        currFinish = st + prob_.customers[nextNode].s;
        return currFinish <= prob_.customers[nextNode].l;
    };

    if (toPos < fromPos) {
        int64_t currFinish = (toPos == 0) ? 0 : sol.finishTime[toPos - 1];
        int prev = (toPos == 0) ? 0 : sol.route[toPos - 1];
        const int moved = sol.route[fromPos];

        if (!stepTo(prev, moved, currFinish)) return false;
        prev = moved;

        for (int k = toPos; k < fromPos; k++) {
            const int v = sol.route[k];
            if (!stepTo(prev, v, currFinish)) return false;
            prev = v;
        }

        if (fromPos + 1 < n) {
            return currFinish + prob_.getTravel(prev, sol.route[fromPos + 1]) <= maxLatestStart_[fromPos + 1];
        }
    } else {
        int64_t currFinish = (fromPos == 0) ? 0 : sol.finishTime[fromPos - 1];
        int prev = (fromPos == 0) ? 0 : sol.route[fromPos - 1];
        const int moved = sol.route[fromPos];

        for (int k = fromPos + 1; k <= toPos; k++) {
            const int v = sol.route[k];
            if (!stepTo(prev, v, currFinish)) return false;
            prev = v;
        }

        if (!stepTo(prev, moved, currFinish)) return false;
        prev = moved;

        if (toPos + 1 < n) {
            return currFinish + prob_.getTravel(prev, sol.route[toPos + 1]) <= maxLatestStart_[toPos + 1];
        }
    }

    return true;
}

void LocalSearchEngine::applyRelocate(Solution &sol, int fromPos, int toPos, int64_t deltaCost) noexcept {
    if (fromPos == toPos) return;
    const int n = prob_.n;
    const int minPos = std::min(fromPos, toPos);
    const int maxPos = std::max(fromPos, toPos);

    const int u = sol.route[fromPos];
    if (fromPos > 0) markNeighborsActive(sol.route[fromPos - 1]);
    if (fromPos + 1 < n) markNeighborsActive(sol.route[fromPos + 1]);
    markNeighborsActive(u);
    markNeighborsActive(sol.route[toPos]);
    if (toPos > 0) markNeighborsActive(sol.route[toPos - 1]);
    if (toPos + 1 < n) markNeighborsActive(sol.route[toPos + 1]);

    if (toPos > fromPos) {
        for (int k = fromPos; k < toPos; k++) {
            sol.route[k] = sol.route[k + 1];
        }
    } else {
        for (int k = fromPos; k > toPos; k--) {
            sol.route[k] = sol.route[k - 1];
        }
    }
    sol.route[toPos] = u;
    sol.travelCost += deltaCost;

    int64_t currFinish = (minPos == 0) ? 0 : sol.finishTime[minPos - 1];
    int prev = (minPos == 0) ? 0 : sol.route[minPos - 1];
    for (int k = minPos; k < n; k++) {
        const int v = sol.route[k];
        const int64_t arr = currFinish + prob_.getTravel(prev, v);
        currFinish = std::max<int64_t>(arr, prob_.customers[v].e) + prob_.customers[v].s;
        if (k > maxPos && currFinish == sol.finishTime[k]) {
            break;
        }
        sol.finishTime[k] = currFinish;
        prev = v;
    }
    sol.completionTime = sol.finishTime[n - 1];
    updateMaxLatestStart(sol, minPos, maxPos);
}

bool LocalSearchEngine::relocate(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec) {
    const int n = prob_.n;
    if (n <= 1 || static_cast<int>(sol.route.size()) != n) return false;

    rebuildMaxLatestStart(sol);

    const bool useCandidateFilter = (n > 350);
    if (useCandidateFilter) {
        for (int i = 0; i < n; i++) posOfNode_[sol.route[i]] = i;
    }

    activeIndices_.clear();
    for (int i = 0; i < n; i++) {
        if (!useCandidateFilter || dlb_[sol.route[i]] == 0) {
            activeIndices_.push_back(i);
        }
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int fromPos = activeIndices_[pick];
        const int u = sol.route[fromPos];
        const int uPrev = (fromPos == 0) ? 0 : sol.route[fromPos - 1];

        const int64_t savingRemove = (fromPos == n - 1)
            ? static_cast<int64_t>(prob_.getTravel(uPrev, u))
            : (static_cast<int64_t>(prob_.getTravel(uPrev, u))
               + prob_.getTravel(u, sol.route[fromPos + 1])
               - prob_.getTravel(uPrev, sol.route[fromPos + 1]));

        bool moved = false;

        if (!useCandidateFilter) {
            const int64_t minLeaveU = tightenedEarliest(u) + prob_.customers[u].s;
            const int64_t maxStartU = tightenedLatest(u) - prob_.customers[u].s;

            for (int toPos = fromPos - 1; toPos >= 0; toPos--) {
                const int v = sol.route[toPos];
                if (minLeaveU > tightenedLatest(v) - prob_.customers[v].s) break;
                if (!isCompatible(u, v)) continue;
                const int vPrev = (toPos == 0) ? 0 : sol.route[toPos - 1];
                if (!isCompatible(vPrev, u)) continue;

                const int64_t addedInsert = static_cast<int64_t>(prob_.getTravel(vPrev, u))
                                          + prob_.getTravel(u, v)
                                          - prob_.getTravel(vPrev, v);
                const int64_t delta = addedInsert - savingRemove;
                if (delta < 0 && isRelocateFeasible(sol, fromPos, toPos)) {
                    applyRelocate(sol, fromPos, toPos, delta);
                    moved = true;
                    break;
                }
            }

            if (!moved) {
                for (int toPos = fromPos + 1; toPos < n; toPos++) {
                    const int v = sol.route[toPos];
                    if (tightenedEarliest(v) + prob_.customers[v].s > maxStartU) break;
                    if (!isCompatible(v, u)) continue;
                    if (toPos + 1 < n && !isCompatible(u, sol.route[toPos + 1])) continue;

                    const int64_t addedInsert = (toPos == n - 1)
                        ? static_cast<int64_t>(prob_.getTravel(v, u))
                        : (static_cast<int64_t>(prob_.getTravel(v, u))
                           + prob_.getTravel(u, sol.route[toPos + 1])
                           - prob_.getTravel(v, sol.route[toPos + 1]));
                    const int64_t delta = addedInsert - savingRemove;
                    if (delta < 0 && isRelocateFeasible(sol, fromPos, toPos)) {
                        applyRelocate(sol, fromPos, toPos, delta);
                        moved = true;
                        break;
                    }
                }
            }
        } else {
            auto tryTargetPos = [&](int toPos) -> bool {
                if (toPos == fromPos || toPos < 0 || toPos >= n) return false;
                int64_t addedInsert = 0;
                if (toPos < fromPos) {
                    const int v = sol.route[toPos];
                    const int vPrev = (toPos == 0) ? 0 : sol.route[toPos - 1];
                    if (!isCompatible(vPrev, u) || !isCompatible(u, v)) return false;
                    addedInsert = static_cast<int64_t>(prob_.getTravel(vPrev, u))
                                + prob_.getTravel(u, v)
                                - prob_.getTravel(vPrev, v);
                } else {
                    const int v = sol.route[toPos];
                    if (!isCompatible(v, u)) return false;
                    if (toPos + 1 < n && !isCompatible(u, sol.route[toPos + 1])) return false;
                    addedInsert = (toPos == n - 1)
                        ? static_cast<int64_t>(prob_.getTravel(v, u))
                        : (static_cast<int64_t>(prob_.getTravel(v, u))
                           + prob_.getTravel(u, sol.route[toPos + 1])
                           - prob_.getTravel(v, sol.route[toPos + 1]));
                }
                const int64_t delta = addedInsert - savingRemove;
                if (delta < 0 && isRelocateFeasible(sol, fromPos, toPos)) {
                    const int minP = std::min(fromPos, toPos);
                    const int maxP = std::max(fromPos, toPos);
                    applyRelocate(sol, fromPos, toPos, delta);
                    for (int k = minP; k <= maxP; k++) {
                        posOfNode_[sol.route[k]] = k;
                    }
                    return true;
                }
                return false;
            };

            for (int succ : graph_->outCandidates(u)) {
                const int nbPos = posOfNode_[succ];
                if (nbPos < 0 || nbPos == fromPos) continue;
                const int toPos = (nbPos < fromPos) ? nbPos : (nbPos - 1);
                if (tryTargetPos(toPos)) {
                    moved = true;
                    break;
                }
            }

            if (!moved) {
                for (int pred : graph_->inCandidates(u)) {
                    const int nbPos = (pred == 0) ? -1 : posOfNode_[pred];
                    if (pred != 0 && nbPos < 0) continue;
                    const int toPos = (nbPos < fromPos) ? (nbPos + 1) : nbPos;
                    if (tryTargetPos(toPos)) {
                        moved = true;
                        break;
                    }
                }
            }
        }

        if (moved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int i = 0; i < n; i++) {
                if (!useCandidateFilter || dlb_[sol.route[i]] == 0) {
                    activeIndices_.push_back(i);
                }
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            dlb_[u] = 1;
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }

    return anyImproved;
}

bool LocalSearchEngine::isOrOptFeasible(const Solution &sol, int fromPos, int segLen, int insBefore, bool revBlock) const noexcept {
    const int n = prob_.n;
    auto stepTo = [&](int &prevNode, int nextNode, int64_t &currFinish) noexcept -> bool {
        const int64_t arr = currFinish + prob_.getTravel(prevNode, nextNode);
        currFinish = std::max<int64_t>(arr, prob_.customers[nextNode].e) + prob_.customers[nextNode].s;
        prevNode = nextNode;
        return currFinish <= prob_.customers[nextNode].l;
    };

    auto stepBlock = [&](int &prevNode, int64_t &currFinish) noexcept -> bool {
        if (!revBlock) {
            for (int k = fromPos; k < fromPos + segLen; k++) {
                if (!stepTo(prevNode, sol.route[k], currFinish)) return false;
            }
        } else {
            for (int k = fromPos + segLen - 1; k >= fromPos; k--) {
                if (!stepTo(prevNode, sol.route[k], currFinish)) return false;
            }
        }
        return true;
    };

    if (insBefore < fromPos) {
        int64_t currFinish = (insBefore == 0) ? 0 : sol.finishTime[insBefore - 1];
        int prev = (insBefore == 0) ? 0 : sol.route[insBefore - 1];

        if (!stepBlock(prev, currFinish)) return false;
        for (int k = insBefore; k < fromPos; k++) {
            if (!stepTo(prev, sol.route[k], currFinish)) return false;
        }
        if (fromPos + segLen < n) {
            return currFinish + prob_.getTravel(prev, sol.route[fromPos + segLen]) <= maxLatestStart_[fromPos + segLen];
        }
    } else {
        int64_t currFinish = (fromPos == 0) ? 0 : sol.finishTime[fromPos - 1];
        int prev = (fromPos == 0) ? 0 : sol.route[fromPos - 1];

        for (int k = fromPos + segLen; k < insBefore; k++) {
            if (!stepTo(prev, sol.route[k], currFinish)) return false;
        }
        if (!stepBlock(prev, currFinish)) return false;
        if (insBefore < n) {
            return currFinish + prob_.getTravel(prev, sol.route[insBefore]) <= maxLatestStart_[insBefore];
        }
    }
    return true;
}

void LocalSearchEngine::applyOrOpt(Solution &sol, int fromPos, int segLen, int insBefore, int64_t deltaCost, bool revBlock) noexcept {
    const int n = prob_.n;
    if (fromPos > 0) markNeighborsActive(sol.route[fromPos - 1]);
    if (fromPos + segLen < n) markNeighborsActive(sol.route[fromPos + segLen]);
    markNeighborsActive(sol.route[fromPos]);
    markNeighborsActive(sol.route[fromPos + segLen - 1]);
    if (insBefore > 0) markNeighborsActive(sol.route[insBefore - 1]);
    if (insBefore < n) markNeighborsActive(sol.route[insBefore]);

    if (revBlock) {
        std::reverse(sol.route.begin() + fromPos, sol.route.begin() + fromPos + segLen);
    }

    int minPos = 0;
    int maxPos = 0;
    if (insBefore < fromPos) {
        minPos = insBefore;
        maxPos = fromPos + segLen - 1;
        std::rotate(sol.route.begin() + insBefore,
                    sol.route.begin() + fromPos,
                    sol.route.begin() + fromPos + segLen);
    } else {
        minPos = fromPos;
        maxPos = insBefore - 1;
        std::rotate(sol.route.begin() + fromPos,
                    sol.route.begin() + fromPos + segLen,
                    sol.route.begin() + insBefore);
    }

    sol.travelCost += deltaCost;

    int64_t currFinish = (minPos == 0) ? 0 : sol.finishTime[minPos - 1];
    int prev = (minPos == 0) ? 0 : sol.route[minPos - 1];
    for (int k = minPos; k < n; k++) {
        const int v = sol.route[k];
        const int64_t arr = currFinish + prob_.getTravel(prev, v);
        currFinish = std::max<int64_t>(arr, prob_.customers[v].e) + prob_.customers[v].s;
        if (k > maxPos && currFinish == sol.finishTime[k]) {
            break;
        }
        sol.finishTime[k] = currFinish;
        prev = v;
    }
    sol.completionTime = sol.finishTime[n - 1];
    updateMaxLatestStart(sol, minPos, maxPos);
}

bool LocalSearchEngine::runOrOptPass(Solution &sol,
                                     int segLen,
                                     bool allowReverse,
                                     std::mt19937 &rng,
                                     const Timer &timer,
                                     double timeLimitSec) {
    const int n = prob_.n;
    if (n <= segLen || static_cast<int>(sol.route.size()) != n) return false;

    rebuildMaxLatestStart(sol);

    const bool useCandidateFilter = (n > 350);
    if (useCandidateFilter) {
        for (int i = 0; i < n; i++) posOfNode_[sol.route[i]] = i;
    }

    const int numStarts = n - segLen + 1;
    activeIndices_.clear();
    for (int i = 0; i < numStarts; i++) {
        if (!useCandidateFilter || dlb_[sol.route[i]] == 0 || dlb_[sol.route[i + segLen - 1]] == 0) {
            activeIndices_.push_back(i);
        }
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int fromPos = activeIndices_[pick];
        const int rawFirst = sol.route[fromPos];
        const int rawLast = sol.route[fromPos + segLen - 1];
        const int uPrev = (fromPos == 0) ? 0 : sol.route[fromPos - 1];

        int64_t fwdInternal = 0;
        int64_t revInternal = 0;
        bool revInternalCompat = allowReverse && (segLen <= 3);
        for (int k = fromPos; k + 1 < fromPos + segLen; k++) {
            fwdInternal += prob_.getTravel(sol.route[k], sol.route[k + 1]);
            if (revInternalCompat) {
                if (!isCompatible(sol.route[k + 1], sol.route[k])) {
                    revInternalCompat = false;
                } else {
                    revInternal += prob_.getTravel(sol.route[k + 1], sol.route[k]);
                }
            }
        }

        const int64_t savingCut = (fromPos + segLen == n)
            ? static_cast<int64_t>(prob_.getTravel(uPrev, rawFirst))
            : (static_cast<int64_t>(prob_.getTravel(uPrev, rawFirst))
               + prob_.getTravel(rawLast, sol.route[fromPos + segLen])
               - prob_.getTravel(uPrev, sol.route[fromPos + segLen]));

        bool moved = false;

        for (int orient = 0; orient < (revInternalCompat ? 2 : 1) && !moved; orient++) {
            const bool revB = (orient == 1);
            const int bFirst = revB ? rawLast : rawFirst;
            const int bLast = revB ? rawFirst : rawLast;
            const int64_t internalDelta = revB ? (revInternal - fwdInternal) : 0;

            if (!useCandidateFilter) {
                const int64_t minLeaveBLast = tightenedEarliest(bLast) + prob_.customers[bLast].s;
                const int64_t maxStartBFirst = tightenedLatest(bFirst) - prob_.customers[bFirst].s;

                for (int insBefore = fromPos - 1; insBefore >= 0; insBefore--) {
                    const int v = sol.route[insBefore];
                    if (minLeaveBLast > tightenedLatest(v) - prob_.customers[v].s) break;
                    if (!isCompatible(bLast, v)) continue;
                    const int vPrev = (insBefore == 0) ? 0 : sol.route[insBefore - 1];
                    if (!isCompatible(vPrev, bFirst)) continue;

                    const int64_t addedIns = static_cast<int64_t>(prob_.getTravel(vPrev, bFirst))
                                           + prob_.getTravel(bLast, v)
                                           - prob_.getTravel(vPrev, v);
                    const int64_t delta = addedIns + internalDelta - savingCut;
                    if (delta < 0 && isOrOptFeasible(sol, fromPos, segLen, insBefore, revB)) {
                        applyOrOpt(sol, fromPos, segLen, insBefore, delta, revB);
                        moved = true;
                        break;
                    }
                }

                if (!moved) {
                    for (int insBefore = fromPos + segLen + 1; insBefore <= n; insBefore++) {
                        const int vPrev = sol.route[insBefore - 1];
                        if (tightenedEarliest(vPrev) + prob_.customers[vPrev].s > maxStartBFirst) break;
                        if (!isCompatible(vPrev, bFirst)) continue;
                        if (insBefore < n && !isCompatible(bLast, sol.route[insBefore])) continue;

                        const int64_t addedIns = (insBefore == n)
                            ? static_cast<int64_t>(prob_.getTravel(vPrev, bFirst))
                            : (static_cast<int64_t>(prob_.getTravel(vPrev, bFirst))
                               + prob_.getTravel(bLast, sol.route[insBefore])
                               - prob_.getTravel(vPrev, sol.route[insBefore]));
                        const int64_t delta = addedIns + internalDelta - savingCut;
                        if (delta < 0 && isOrOptFeasible(sol, fromPos, segLen, insBefore, revB)) {
                            applyOrOpt(sol, fromPos, segLen, insBefore, delta, revB);
                            moved = true;
                            break;
                        }
                    }
                }
            } else {
                auto trySlot = [&](int insBefore) -> bool {
                    if (insBefore < 0 || insBefore > n) return false;
                    if (insBefore >= fromPos && insBefore <= fromPos + segLen) return false;

                    int64_t addedIns = 0;
                    if (insBefore < fromPos) {
                        const int v = sol.route[insBefore];
                        const int vPrev = (insBefore == 0) ? 0 : sol.route[insBefore - 1];
                        if (!isCompatible(vPrev, bFirst) || !isCompatible(bLast, v)) return false;
                        addedIns = static_cast<int64_t>(prob_.getTravel(vPrev, bFirst))
                                 + prob_.getTravel(bLast, v)
                                 - prob_.getTravel(vPrev, v);
                    } else {
                        const int vPrev = sol.route[insBefore - 1];
                        if (!isCompatible(vPrev, bFirst)) return false;
                        if (insBefore < n && !isCompatible(bLast, sol.route[insBefore])) return false;
                        addedIns = (insBefore == n)
                            ? static_cast<int64_t>(prob_.getTravel(vPrev, bFirst))
                            : (static_cast<int64_t>(prob_.getTravel(vPrev, bFirst))
                               + prob_.getTravel(bLast, sol.route[insBefore])
                               - prob_.getTravel(vPrev, sol.route[insBefore]));
                    }

                    const int64_t delta = addedIns + internalDelta - savingCut;
                    if (delta < 0 && isOrOptFeasible(sol, fromPos, segLen, insBefore, revB)) {
                        const int minP = (insBefore < fromPos) ? insBefore : fromPos;
                        const int maxP = (insBefore < fromPos) ? (fromPos + segLen - 1) : (insBefore - 1);
                        applyOrOpt(sol, fromPos, segLen, insBefore, delta, revB);
                        for (int k = minP; k <= maxP; k++) {
                            posOfNode_[sol.route[k]] = k;
                        }
                        return true;
                    }
                    return false;
                };

                for (int succ : graph_->outCandidates(bLast)) {
                    const int nbPos = posOfNode_[succ];
                    if (nbPos < 0) continue;
                    if (trySlot(nbPos)) {
                        moved = true;
                        break;
                    }
                }
                if (!moved) {
                    for (int pred : graph_->inCandidates(bFirst)) {
                        const int nbPos = (pred == 0) ? -1 : posOfNode_[pred];
                        if (pred != 0 && nbPos < 0) continue;
                        if (trySlot(nbPos + 1)) {
                            moved = true;
                            break;
                        }
                    }
                }
            }
        }

        if (moved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int i = 0; i < numStarts; i++) {
                if (!useCandidateFilter || dlb_[sol.route[i]] == 0 || dlb_[sol.route[i + segLen - 1]] == 0) {
                    activeIndices_.push_back(i);
                }
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }

    return anyImproved;
}

bool LocalSearchEngine::orOpt(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec) {
    const bool allowRev = (prob_.n <= 350);
    bool imp2 = runOrOptPass(sol, 2, allowRev, rng, timer, timeLimitSec);
    if (timer.isTimeUp(timeLimitSec)) return imp2;
    bool imp3 = runOrOptPass(sol, 3, allowRev, rng, timer, timeLimitSec);
    if (timer.isTimeUp(timeLimitSec)) return imp2 || imp3;
    bool imp4 = false;
    if (prob_.n <= 450) {
        imp4 = runOrOptPass(sol, 4, false, rng, timer, timeLimitSec);
    }
    return imp2 || imp3 || imp4;
}

bool LocalSearchEngine::isSwapFeasible(const Solution &sol, int i, int j) const noexcept {
    if (i == j) return true;
    if (i > j) std::swap(i, j);
    const int n = prob_.n;

    int64_t currFinish = (i == 0) ? 0 : sol.finishTime[i - 1];
    int prev = (i == 0) ? 0 : sol.route[i - 1];

    auto stepTo = [&](int nextNode) noexcept -> bool {
        const int64_t arr = currFinish + prob_.getTravel(prev, nextNode);
        currFinish = std::max<int64_t>(arr, prob_.customers[nextNode].e) + prob_.customers[nextNode].s;
        prev = nextNode;
        return currFinish <= prob_.customers[nextNode].l;
    };

    if (!stepTo(sol.route[j])) return false;
    for (int k = i + 1; k < j; k++) {
        if (!stepTo(sol.route[k])) return false;
    }
    if (!stepTo(sol.route[i])) return false;

    if (j + 1 < n) {
        return currFinish + prob_.getTravel(prev, sol.route[j + 1]) <= maxLatestStart_[j + 1];
    }
    return true;
}

void LocalSearchEngine::applySwap(Solution &sol, int i, int j, int64_t deltaCost) noexcept {
    if (i == j) return;
    if (i > j) std::swap(i, j);
    const int n = prob_.n;

    markNeighborsActive(sol.route[i]);
    markNeighborsActive(sol.route[j]);
    if (i > 0) markNeighborsActive(sol.route[i - 1]);
    if (i + 1 < n) markNeighborsActive(sol.route[i + 1]);
    if (j > 0) markNeighborsActive(sol.route[j - 1]);
    if (j + 1 < n) markNeighborsActive(sol.route[j + 1]);

    std::swap(sol.route[i], sol.route[j]);
    sol.travelCost += deltaCost;

    int64_t currFinish = (i == 0) ? 0 : sol.finishTime[i - 1];
    int prev = (i == 0) ? 0 : sol.route[i - 1];
    for (int k = i; k < n; k++) {
        const int v = sol.route[k];
        const int64_t arr = currFinish + prob_.getTravel(prev, v);
        currFinish = std::max<int64_t>(arr, prob_.customers[v].e) + prob_.customers[v].s;
        if (k > j && currFinish == sol.finishTime[k]) {
            break;
        }
        sol.finishTime[k] = currFinish;
        prev = v;
    }
    sol.completionTime = sol.finishTime[n - 1];
    updateMaxLatestStart(sol, i, j);
}

bool LocalSearchEngine::swapMoves(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec) {
    const int n = prob_.n;
    if (n <= 2 || static_cast<int>(sol.route.size()) != n) return false;

    rebuildMaxLatestStart(sol);

    const bool useCandidateFilter = (n > 350);
    if (useCandidateFilter) {
        for (int i = 0; i < n; i++) posOfNode_[sol.route[i]] = i;
    }

    activeIndices_.clear();
    for (int i = 0; i < n - 1; i++) {
        if (!useCandidateFilter || dlb_[sol.route[i]] == 0) {
            activeIndices_.push_back(i);
        }
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int i = activeIndices_[pick];
        const int u = sol.route[i];
        const int prevI = (i == 0) ? 0 : sol.route[i - 1];

        bool improved = false;
        if (i + 1 < n && isCompatible(sol.route[i + 1], u)) {
            const int nextI = sol.route[i + 1];
            const int64_t oldI = static_cast<int64_t>(prob_.getTravel(prevI, u)) + prob_.getTravel(u, nextI);
            const int64_t maxStartU = tightenedLatest(u) - prob_.customers[u].s;

            auto trySwapWithJ = [&](int j) -> bool {
                if (j <= i + 1 || j >= n) return false;
                const int prevJ = sol.route[j - 1];
                if (!isCompatible(prevJ, u)) return false;

                const int v = sol.route[j];
                if (!isCompatible(prevI, v) || !isCompatible(v, nextI)) return false;
                if (j + 1 < n && !isCompatible(u, sol.route[j + 1])) return false;

                const int64_t oldJ = static_cast<int64_t>(prob_.getTravel(prevJ, v))
                                   + ((j + 1 < n) ? prob_.getTravel(v, sol.route[j + 1]) : 0);
                const int64_t newI = static_cast<int64_t>(prob_.getTravel(prevI, v)) + prob_.getTravel(v, nextI);
                const int64_t newJ = static_cast<int64_t>(prob_.getTravel(prevJ, u))
                                   + ((j + 1 < n) ? prob_.getTravel(u, sol.route[j + 1]) : 0);

                const int64_t delta = (newI + newJ) - (oldI + oldJ);
                if (delta < 0 && isSwapFeasible(sol, i, j)) {
                    applySwap(sol, i, j, delta);
                    if (useCandidateFilter) {
                        posOfNode_[sol.route[i]] = i;
                        posOfNode_[sol.route[j]] = j;
                    }
                    return true;
                }
                return false;
            };

            if (!useCandidateFilter) {
                for (int j = i + 2; j < n; j++) {
                    const int prevJ = sol.route[j - 1];
                    if (tightenedEarliest(prevJ) + prob_.customers[prevJ].s > maxStartU) break;
                    if (trySwapWithJ(j)) {
                        improved = true;
                        break;
                    }
                }
            } else {
                for (int nb : graph_->outCandidates(prevI)) {
                    if (trySwapWithJ(posOfNode_[nb])) {
                        improved = true;
                        break;
                    }
                }
                if (!improved) {
                    for (int nb : graph_->outCandidates(u)) {
                        const int nbPos = posOfNode_[nb];
                        if (nbPos > 0 && trySwapWithJ(nbPos - 1)) {
                            improved = true;
                            break;
                        }
                    }
                }
            }
        }

        if (improved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int k = 0; k < n - 1; k++) {
                if (!useCandidateFilter || dlb_[sol.route[k]] == 0) {
                    activeIndices_.push_back(k);
                }
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }

    return anyImproved;
}

bool LocalSearchEngine::isCrossExchangeFeasible(const Solution &sol, int pos1, int len1, int pos2, int len2) const noexcept {
    const int n = prob_.n;
    int64_t currFinish = (pos1 == 0) ? 0 : sol.finishTime[pos1 - 1];
    int prev = (pos1 == 0) ? 0 : sol.route[pos1 - 1];

    auto stepTo = [&](int nextNode) noexcept -> bool {
        const int64_t arr = currFinish + prob_.getTravel(prev, nextNode);
        currFinish = std::max<int64_t>(arr, prob_.customers[nextNode].e) + prob_.customers[nextNode].s;
        prev = nextNode;
        return currFinish <= prob_.customers[nextNode].l;
    };

    for (int k = pos2; k < pos2 + len2; k++) {
        if (!stepTo(sol.route[k])) return false;
    }
    for (int k = pos1 + len1; k < pos2; k++) {
        if (!stepTo(sol.route[k])) return false;
    }
    for (int k = pos1; k < pos1 + len1; k++) {
        if (!stepTo(sol.route[k])) return false;
    }

    if (pos2 + len2 < n) {
        return currFinish + prob_.getTravel(prev, sol.route[pos2 + len2]) <= maxLatestStart_[pos2 + len2];
    }
    return true;
}

void LocalSearchEngine::applyCrossExchange(Solution &sol, int pos1, int len1, int pos2, int len2, int64_t deltaCost) noexcept {
    const int n = prob_.n;
    std::vector<int> mid;
    mid.reserve(static_cast<size_t>(pos2 + len2 - pos1));
    mid.insert(mid.end(), sol.route.begin() + pos2, sol.route.begin() + pos2 + len2);
    mid.insert(mid.end(), sol.route.begin() + pos1 + len1, sol.route.begin() + pos2);
    mid.insert(mid.end(), sol.route.begin() + pos1, sol.route.begin() + pos1 + len1);
    std::copy(mid.begin(), mid.end(), sol.route.begin() + pos1);

    sol.travelCost += deltaCost;
    int64_t currFinish = (pos1 == 0) ? 0 : sol.finishTime[pos1 - 1];
    int prev = (pos1 == 0) ? 0 : sol.route[pos1 - 1];
    for (int k = pos1; k < n; k++) {
        const int v = sol.route[k];
        const int64_t arr = currFinish + prob_.getTravel(prev, v);
        currFinish = std::max<int64_t>(arr, prob_.customers[v].e) + prob_.customers[v].s;
        if (k >= pos2 + len2 && currFinish == sol.finishTime[k]) {
            break;
        }
        sol.finishTime[k] = currFinish;
        prev = v;
    }
    sol.completionTime = sol.finishTime[n - 1];
    updateMaxLatestStart(sol, pos1, pos2 + len2 - 1);
}

bool LocalSearchEngine::crossExchange(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec) {
    const int n = prob_.n;
    if (n < 5 || n > 350 || static_cast<int>(sol.route.size()) != n) return false;

    rebuildMaxLatestStart(sol);

    activeIndices_.resize(static_cast<size_t>(n - 2));
    for (int i = 0; i < n - 2; i++) activeIndices_[i] = i;

    bool anyImproved = false;
    int activeSize = n - 2;
    int stepCount = 0;

    constexpr int pairs[3][2] = {{1, 2}, {2, 1}, {2, 2}};

    while (activeSize > 0) {
        if ((++stepCount & 15) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int pos1 = activeIndices_[pick];
        bool improved = false;

        for (int pIdx = 0; pIdx < 3 && !improved; pIdx++) {
            const int len1 = pairs[pIdx][0];
            const int len2 = pairs[pIdx][1];
            if (pos1 + len1 + len2 > n) continue;

            const int prev1 = (pos1 == 0) ? 0 : sol.route[pos1 - 1];
            const int first1 = sol.route[pos1];
            const int last1 = sol.route[pos1 + len1 - 1];
            const int after1 = sol.route[pos1 + len1];
            const int64_t maxStartFirst1 = tightenedLatest(first1) - prob_.customers[first1].s;

            for (int pos2 = pos1 + len1 + 1; pos2 + len2 <= n; pos2++) {
                const int prev2 = sol.route[pos2 - 1];
                if (tightenedEarliest(prev2) + prob_.customers[prev2].s > maxStartFirst1) break;
                if (!isCompatible(prev2, first1)) continue;

                const int first2 = sol.route[pos2];
                const int last2 = sol.route[pos2 + len2 - 1];
                if (!isCompatible(prev1, first2) || !isCompatible(last2, after1)) continue;
                if (pos2 + len2 < n && !isCompatible(last1, sol.route[pos2 + len2])) continue;

                const int64_t oldEdges = static_cast<int64_t>(prob_.getTravel(prev1, first1))
                                       + prob_.getTravel(last1, after1)
                                       + prob_.getTravel(prev2, first2)
                                       + ((pos2 + len2 < n) ? prob_.getTravel(last2, sol.route[pos2 + len2]) : 0);
                const int64_t newEdges = static_cast<int64_t>(prob_.getTravel(prev1, first2))
                                       + prob_.getTravel(last2, after1)
                                       + prob_.getTravel(prev2, first1)
                                       + ((pos2 + len2 < n) ? prob_.getTravel(last1, sol.route[pos2 + len2]) : 0);

                const int64_t delta = newEdges - oldEdges;
                if (delta < 0 && isCrossExchangeFeasible(sol, pos1, len1, pos2, len2)) {
                    applyCrossExchange(sol, pos1, len1, pos2, len2, delta);
                    improved = true;
                    break;
                }
            }
        }

        if (improved) {
            anyImproved = true;
            activeSize = n - 2;
            for (int i = 0; i < n - 2; i++) activeIndices_[i] = i;
        } else {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }

    return anyImproved;
}

int LocalSearchEngine::check2OptFeasibility(const Solution &sol, int l, int r) const noexcept {
    const int n = prob_.n;
    int64_t currFinish = (l == 0) ? 0 : sol.finishTime[l - 1];
    int prev = (l == 0) ? 0 : sol.route[l - 1];

    {
        const int v = sol.route[r];
        const int64_t arr = currFinish + prob_.getTravel(prev, v);
        currFinish = std::max<int64_t>(arr, prob_.customers[v].e) + prob_.customers[v].s;
        if (currFinish > prob_.customers[v].l) return -1;
        prev = v;
    }

    for (int k = r - 1; k >= l; k--) {
        const int v = sol.route[k];
        const int64_t arr = currFinish + prob_.getTravel(prev, v);
        currFinish = std::max<int64_t>(arr, prob_.customers[v].e) + prob_.customers[v].s;
        if (currFinish > prob_.customers[v].l) return -2;
        prev = v;
    }

    if (r + 1 < n && currFinish + prob_.getTravel(prev, sol.route[r + 1]) > maxLatestStart_[r + 1]) {
        return -3;
    }

    return 0;
}

void LocalSearchEngine::apply2Opt(Solution &sol, int l, int r, int64_t deltaCost) noexcept {
    const int n = prob_.n;
    markNeighborsActive(sol.route[l]);
    markNeighborsActive(sol.route[r]);
    if (l > 0) markNeighborsActive(sol.route[l - 1]);
    if (r + 1 < n) markNeighborsActive(sol.route[r + 1]);

    std::reverse(sol.route.begin() + l, sol.route.begin() + (r + 1));
    sol.travelCost += deltaCost;

    int64_t currFinish = (l == 0) ? 0 : sol.finishTime[l - 1];
    int prev = (l == 0) ? 0 : sol.route[l - 1];
    for (int k = l; k < n; k++) {
        const int v = sol.route[k];
        const int64_t arr = currFinish + prob_.getTravel(prev, v);
        currFinish = std::max<int64_t>(arr, prob_.customers[v].e) + prob_.customers[v].s;
        if (k > r && currFinish == sol.finishTime[k]) {
            break;
        }
        sol.finishTime[k] = currFinish;
        prev = v;
    }
    sol.completionTime = sol.finishTime[n - 1];
    updateMaxLatestStart(sol, l, r);
}

bool LocalSearchEngine::twoOpt(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec) {
    const int n = prob_.n;
    if (n <= 2 || static_cast<int>(sol.route.size()) != n) return false;

    rebuildMaxLatestStart(sol);
    const bool useSelective = (n > 350);

    activeIndices_.clear();
    for (int l = 0; l < n - 1; l++) {
        if (!useSelective || dlb_[sol.route[l]] == 0) {
            activeIndices_.push_back(l);
        }
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int l = activeIndices_[pick];
        const int prevL = (l == 0) ? 0 : sol.route[l - 1];
        const int first = sol.route[l];
        const int64_t oldLeft = prob_.getTravel(prevL, first);

        int64_t oldInternal = 0;
        int64_t newInternal = 0;
        bool improved = false;

        for (int r = l + 1; r < n; r++) {
            const int prevR = sol.route[r - 1];
            const int last = sol.route[r];
            if (!isCompatible(last, prevR)) {
                break;
            }
            oldInternal += prob_.getTravel(prevR, last);
            newInternal += prob_.getTravel(last, prevR);

            if (!isCompatible(prevL, last) || !isCompatible(last, first)) {
                continue;
            }
            if (r + 1 < n && !isCompatible(first, sol.route[r + 1])) {
                continue;
            }

            const int64_t newLeft = prob_.getTravel(prevL, last);
            const int64_t oldRight = (r + 1 < n) ? prob_.getTravel(last, sol.route[r + 1]) : 0;
            const int64_t newRight = (r + 1 < n) ? prob_.getTravel(first, sol.route[r + 1]) : 0;

            const int64_t delta = (newLeft + newInternal + newRight)
                                - (oldLeft + oldInternal + oldRight);
            if (delta < 0) {
                if (check2OptFeasibility(sol, l, r) == 0) {
                    apply2Opt(sol, l, r, delta);
                    improved = true;
                    break;
                }
            }
        }

        if (improved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int k = 0; k < n - 1; k++) {
                if (!useSelective || dlb_[sol.route[k]] == 0) {
                    activeIndices_.push_back(k);
                }
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }

    return anyImproved;
}

bool LocalSearchEngine::treeRelocatePass(RouteTree &tree,
                                         std::mt19937 &rng,
                                         const Timer &timer,
                                         double timeLimitSec,
                                         double lambdaTW) {
    const int n = tree.size();
    if (n <= 1) return false;

    activeIndices_.clear();
    for (int u = 1; u <= prob_.n; u++) {
        if (tree.contains(u) && dlb_[u] == 0) activeIndices_.push_back(u);
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int u = activeIndices_[pick];

        int fromPos = -1, uPrev = 0, uNext = 0;
        tree.getContext(u, fromPos, uPrev, uNext);
        if (fromPos < 0) {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
            continue;
        }

        const TourMetrics curM = tree.metrics();
        const int64_t curObj = (lambdaTW > 0.0) ? curM.penalizedCost(lambdaTW) : curM.travelCost;

        const int64_t savingRemove = (uNext == 0)
            ? static_cast<int64_t>(prob_.getTravel(uPrev, u))
            : (static_cast<int64_t>(prob_.getTravel(uPrev, u))
               + prob_.getTravel(u, uNext)
               - prob_.getTravel(uPrev, uNext));

        bool moved = false;

        auto tryRelocBefore = [&](int nb) -> bool {
            if (nb == u || !tree.contains(nb)) return false;
            int nbPos = -1, nbPrev = 0, nbNext = 0;
            tree.getContext(nb, nbPos, nbPrev, nbNext);
            (void)nbNext;
            const int toPos = (nbPos < fromPos) ? nbPos : (nbPos - 1);
            if (toPos == fromPos || toPos < 0 || toPos >= n) return false;

            const int64_t added = static_cast<int64_t>(prob_.getTravel(nbPrev, u))
                                + prob_.getTravel(u, nb)
                                - prob_.getTravel(nbPrev, nb);
            const int64_t deltaTravel = added - savingRemove;
            if (lambdaTW <= 0.0 && deltaTravel >= 0) return false;
            if (lambdaTW > 0.0 && curM.timeWarp == 0 && deltaTravel >= 0) return false;

            const TourMetrics qm = tree.queryRelocate(fromPos, toPos);
            if (lambdaTW <= 0.0) {
                if (!qm.feasible || qm.travelCost >= curM.travelCost) return false;
            } else {
                if (qm.penalizedCost(lambdaTW) >= curObj) return false;
            }

            tree.applyRelocate(fromPos, toPos);
            markNeighborsActive(u);
            markNeighborsActive(uPrev);
            markNeighborsActive(uNext);
            markNeighborsActive(nbPrev);
            markNeighborsActive(nb);
            return true;
        };

        for (int succ : graph_->outCandidates(u)) {
            if (tryRelocBefore(succ)) {
                moved = true;
                break;
            }
        }

        if (!moved) {
            for (int pred : graph_->inCandidates(u)) {
                if (pred == u || (pred != 0 && !tree.contains(pred))) continue;
                int predPos = -1, pPrev = 0, pNext = 0;
                if (pred == 0) {
                    predPos = -1;
                    pNext = tree.customerAt(0);
                } else {
                    tree.getContext(pred, predPos, pPrev, pNext);
                }
                (void)pPrev;
                const int toPos = (predPos < fromPos) ? (predPos + 1) : predPos;
                if (toPos == fromPos || toPos < 0 || toPos >= n) continue;

                const int64_t added = (pNext == 0)
                    ? static_cast<int64_t>(prob_.getTravel(pred, u))
                    : (static_cast<int64_t>(prob_.getTravel(pred, u))
                       + prob_.getTravel(u, pNext)
                       - prob_.getTravel(pred, pNext));
                const int64_t deltaTravel = added - savingRemove;
                if (lambdaTW <= 0.0 && deltaTravel >= 0) continue;
                if (lambdaTW > 0.0 && curM.timeWarp == 0 && deltaTravel >= 0) continue;

                const TourMetrics qm = tree.queryRelocate(fromPos, toPos);
                const bool accept = (lambdaTW <= 0.0)
                    ? (qm.feasible && qm.travelCost < curM.travelCost)
                    : (qm.penalizedCost(lambdaTW) < curObj);
                if (accept) {
                    tree.applyRelocate(fromPos, toPos);
                    markNeighborsActive(u);
                    markNeighborsActive(uPrev);
                    markNeighborsActive(uNext);
                    markNeighborsActive(pred);
                    markNeighborsActive(pNext);
                    moved = true;
                    break;
                }
            }
        }

        if (moved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int v = 1; v <= prob_.n; v++) {
                if (tree.contains(v) && dlb_[v] == 0) activeIndices_.push_back(v);
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            dlb_[u] = 1;
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }
    return anyImproved;
}

bool LocalSearchEngine::treeOrOptPass(RouteTree &tree,
                                      int segLen,
                                      std::mt19937 &rng,
                                      const Timer &timer,
                                      double timeLimitSec,
                                      double lambdaTW) {
    const int n = tree.size();
    if (n <= segLen) return false;

    activeIndices_.clear();
    for (int u = 1; u <= prob_.n; u++) {
        if (tree.contains(u) && dlb_[u] == 0) activeIndices_.push_back(u);
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int bFirst = activeIndices_[pick];

        int fromPos = -1, uPrev = 0, secondNode = 0;
        tree.getContext(bFirst, fromPos, uPrev, secondNode);
        (void)secondNode;
        if (fromPos < 0 || fromPos + segLen > n) {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
            continue;
        }

        const int bLast = tree.customerAt(fromPos + segLen - 1);
        int lastPos = -1, lPrev = 0, afterBlock = 0;
        tree.getContext(bLast, lastPos, lPrev, afterBlock);
        (void)lastPos;
        (void)lPrev;

        const TourMetrics curM = tree.metrics();
        const int64_t curObj = (lambdaTW > 0.0) ? curM.penalizedCost(lambdaTW) : curM.travelCost;

        const int64_t savingCut = (afterBlock == 0)
            ? static_cast<int64_t>(prob_.getTravel(uPrev, bFirst))
            : (static_cast<int64_t>(prob_.getTravel(uPrev, bFirst))
               + prob_.getTravel(bLast, afterBlock)
               - prob_.getTravel(uPrev, afterBlock));

        bool moved = false;

        for (int succ : graph_->outCandidates(bLast)) {
            if (!tree.contains(succ)) continue;
            int nbPos = -1, nbPrev = 0, nbNext = 0;
            tree.getContext(succ, nbPos, nbPrev, nbNext);
            (void)nbNext;
            if (nbPos >= fromPos && nbPos <= fromPos + segLen) continue;

            const int64_t added = static_cast<int64_t>(prob_.getTravel(nbPrev, bFirst))
                                + prob_.getTravel(bLast, succ)
                                - prob_.getTravel(nbPrev, succ);
            const int64_t deltaTravel = added - savingCut;
            if (lambdaTW <= 0.0 && deltaTravel >= 0) continue;
            if (lambdaTW > 0.0 && curM.timeWarp == 0 && deltaTravel >= 0) continue;

            const TourMetrics qm = tree.queryOrOpt(fromPos, segLen, nbPos, false);
            const bool accept = (lambdaTW <= 0.0)
                ? (qm.feasible && qm.travelCost < curM.travelCost)
                : (qm.penalizedCost(lambdaTW) < curObj);
            if (accept) {
                tree.applyOrOpt(fromPos, segLen, nbPos, false);
                markNeighborsActive(bFirst);
                markNeighborsActive(bLast);
                markNeighborsActive(uPrev);
                markNeighborsActive(afterBlock);
                markNeighborsActive(nbPrev);
                markNeighborsActive(succ);
                moved = true;
                break;
            }
        }

        if (!moved) {
            for (int pred : graph_->inCandidates(bFirst)) {
                if (pred != 0 && !tree.contains(pred)) continue;
                int predPos = -1, pPrev = 0, pNext = 0;
                if (pred == 0) {
                    predPos = -1;
                    pNext = tree.customerAt(0);
                } else {
                    tree.getContext(pred, predPos, pPrev, pNext);
                }
                (void)pPrev;
                const int insBefore = predPos + 1;
                if (insBefore >= fromPos && insBefore <= fromPos + segLen) continue;

                const int64_t added = (pNext == 0)
                    ? static_cast<int64_t>(prob_.getTravel(pred, bFirst))
                    : (static_cast<int64_t>(prob_.getTravel(pred, bFirst))
                       + prob_.getTravel(bLast, pNext)
                       - prob_.getTravel(pred, pNext));
                const int64_t deltaTravel = added - savingCut;
                if (lambdaTW <= 0.0 && deltaTravel >= 0) continue;
                if (lambdaTW > 0.0 && curM.timeWarp == 0 && deltaTravel >= 0) continue;

                const TourMetrics qm = tree.queryOrOpt(fromPos, segLen, insBefore, false);
                const bool accept = (lambdaTW <= 0.0)
                    ? (qm.feasible && qm.travelCost < curM.travelCost)
                    : (qm.penalizedCost(lambdaTW) < curObj);
                if (accept) {
                    tree.applyOrOpt(fromPos, segLen, insBefore, false);
                    markNeighborsActive(bFirst);
                    markNeighborsActive(bLast);
                    markNeighborsActive(uPrev);
                    markNeighborsActive(afterBlock);
                    markNeighborsActive(pred);
                    markNeighborsActive(pNext);
                    moved = true;
                    break;
                }
            }
        }

        if (moved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int v = 1; v <= prob_.n; v++) {
                if (tree.contains(v) && dlb_[v] == 0) activeIndices_.push_back(v);
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }
    return anyImproved;
}

bool LocalSearchEngine::treeTwoOptPass(RouteTree &tree,
                                       std::mt19937 &rng,
                                       const Timer &timer,
                                       double timeLimitSec,
                                       double lambdaTW) {
    const int n = tree.size();
    if (n <= 2) return false;

    activeIndices_.clear();
    for (int u = 1; u <= prob_.n; u++) {
        if (tree.contains(u) && dlb_[u] == 0) activeIndices_.push_back(u);
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int first = activeIndices_[pick];

        int l = -1, prevL = 0, nextL = 0;
        tree.getContext(first, l, prevL, nextL);
        (void)nextL;
        if (l < 0 || l >= n - 1) {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
            continue;
        }

        const TourMetrics curM = tree.metrics();
        const int64_t curObj = (lambdaTW > 0.0) ? curM.penalizedCost(lambdaTW) : curM.travelCost;

        bool improved = false;
        for (int last : graph_->outCandidates(prevL)) {
            if (!tree.contains(last)) continue;
            int r = -1, prevR = 0, afterR = 0;
            tree.getContext(last, r, prevR, afterR);
            (void)prevR;
            if (r <= l || r - l > 64) continue;
            if (!isCompatible(last, first)) continue;
            if (afterR != 0 && !isCompatible(first, afterR)) continue;

            const TourMetrics qm = tree.queryTwoOpt(l, r);
            const bool accept = (lambdaTW <= 0.0)
                ? (qm.feasible && qm.travelCost < curM.travelCost)
                : (qm.penalizedCost(lambdaTW) < curObj);
            if (accept) {
                tree.applyTwoOpt(l, r);
                markNeighborsActive(first);
                markNeighborsActive(last);
                markNeighborsActive(prevL);
                markNeighborsActive(afterR);
                improved = true;
                break;
            }
        }

        if (improved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int v = 1; v <= prob_.n; v++) {
                if (tree.contains(v) && dlb_[v] == 0) activeIndices_.push_back(v);
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }
    return anyImproved;
}

bool LocalSearchEngine::treeSwapPass(RouteTree &tree,
                                     std::mt19937 &rng,
                                     const Timer &timer,
                                     double timeLimitSec,
                                     double lambdaTW) {
    const int n = tree.size();
    if (n <= 2) return false;

    activeIndices_.clear();
    for (int u = 1; u <= prob_.n; u++) {
        if (tree.contains(u) && dlb_[u] == 0) activeIndices_.push_back(u);
    }

    bool anyImproved = false;
    int activeSize = static_cast<int>(activeIndices_.size());
    int stepCount = 0;

    while (activeSize > 0) {
        if ((++stepCount & 31) == 0 && timer.isTimeUp(timeLimitSec)) break;

        const int pick = static_cast<int>(rng() % static_cast<uint32_t>(activeSize));
        const int u = activeIndices_[pick];

        int i = -1, prevI = 0, nextI = 0;
        tree.getContext(u, i, prevI, nextI);
        if (i < 0 || nextI == 0) {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
            continue;
        }

        const TourMetrics curM = tree.metrics();
        const int64_t curObj = (lambdaTW > 0.0) ? curM.penalizedCost(lambdaTW) : curM.travelCost;
        const int64_t oldI = static_cast<int64_t>(prob_.getTravel(prevI, u)) + prob_.getTravel(u, nextI);

        bool improved = false;
        for (int v : graph_->outCandidates(prevI)) {
            if (v == u || !tree.contains(v)) continue;
            int j = -1, prevJ = 0, nextJ = 0;
            tree.getContext(v, j, prevJ, nextJ);
            if (j <= i + 1) continue;
            if (!isCompatible(v, nextI) || !isCompatible(prevJ, u)) continue;
            if (nextJ != 0 && !isCompatible(u, nextJ)) continue;

            const int64_t oldJ = static_cast<int64_t>(prob_.getTravel(prevJ, v))
                               + ((nextJ != 0) ? prob_.getTravel(v, nextJ) : 0);
            const int64_t newI = static_cast<int64_t>(prob_.getTravel(prevI, v)) + prob_.getTravel(v, nextI);
            const int64_t newJ = static_cast<int64_t>(prob_.getTravel(prevJ, u))
                               + ((nextJ != 0) ? prob_.getTravel(u, nextJ) : 0);
            const int64_t deltaTravel = (newI + newJ) - (oldI + oldJ);
            if (lambdaTW <= 0.0 && deltaTravel >= 0) continue;
            if (lambdaTW > 0.0 && curM.timeWarp == 0 && deltaTravel >= 0) continue;

            const TourMetrics qm = tree.querySwapSegments(i, 1, j, 1);
            const bool accept = (lambdaTW <= 0.0)
                ? (qm.feasible && qm.travelCost < curM.travelCost)
                : (qm.penalizedCost(lambdaTW) < curObj);
            if (accept) {
                tree.applySwapSegments(i, 1, j, 1);
                markNeighborsActive(u);
                markNeighborsActive(v);
                markNeighborsActive(prevI);
                markNeighborsActive(nextI);
                markNeighborsActive(prevJ);
                markNeighborsActive(nextJ);
                improved = true;
                break;
            }
        }

        if (improved) {
            anyImproved = true;
            activeIndices_.clear();
            for (int w = 1; w <= prob_.n; w++) {
                if (tree.contains(w) && dlb_[w] == 0) activeIndices_.push_back(w);
            }
            activeSize = static_cast<int>(activeIndices_.size());
        } else {
            activeSize--;
            std::swap(activeIndices_[pick], activeIndices_[activeSize]);
        }
    }
    return anyImproved;
}

bool LocalSearchEngine::runTreeVND(RouteTree &tree,
                                   std::mt19937 &rng,
                                   const Timer &timer,
                                   double timeLimitSec,
                                   double lambdaTW) {
    if (tree.size() <= 1) return false;
    resetDontLookBits();

    const TourMetrics initM = tree.metrics();
    const int64_t initObj = (lambdaTW > 0.0) ? initM.penalizedCost(lambdaTW) : initM.travelCost;

    bool keepGoing = true;
    while (keepGoing && !timer.isTimeUp(timeLimitSec)) {
        keepGoing = false;

        treeRelocatePass(tree, rng, timer, timeLimitSec, lambdaTW);
        if (timer.isTimeUp(timeLimitSec)) break;

        if (treeOrOptPass(tree, 2, rng, timer, timeLimitSec, lambdaTW)) {
            keepGoing = true;
        }
        if (timer.isTimeUp(timeLimitSec)) break;

        if (treeOrOptPass(tree, 3, rng, timer, timeLimitSec, lambdaTW)) {
            keepGoing = true;
        }
        if (timer.isTimeUp(timeLimitSec)) break;

        if (treeTwoOptPass(tree, rng, timer, timeLimitSec, lambdaTW)) {
            keepGoing = true;
            continue;
        }
        if (timer.isTimeUp(timeLimitSec)) break;

        if (treeSwapPass(tree, rng, timer, timeLimitSec, lambdaTW)) {
            keepGoing = true;
        }
    }

    const TourMetrics endM = tree.metrics();
    const int64_t endObj = (lambdaTW > 0.0) ? endM.penalizedCost(lambdaTW) : endM.travelCost;
    return endObj < initObj;
}

bool LocalSearchEngine::tunnelWithTimeWarp(Solution &sol,
                                           std::mt19937 &rng,
                                           const Timer &timer,
                                           double timeLimitSec,
                                           double baseLambdaTW) {
    if (prob_.n <= 2 || static_cast<int>(sol.route.size()) != prob_.n) return false;

    const int64_t origCost = sol.feasible ? sol.travelCost : std::numeric_limits<int64_t>::max();
    workTree_.buildFromRoute(sol.route);

    const double stages[4] = {baseLambdaTW, baseLambdaTW * 3.0, baseLambdaTW * 12.0, baseLambdaTW * 80.0};
    for (double lam : stages) {
        if (timer.isTimeUp(timeLimitSec)) break;
        runTreeVND(workTree_, rng, timer, timeLimitSec, lam);
    }

    if (!workTree_.metrics().feasible && !timer.isTimeUp(timeLimitSec)) {
        Solution cand = sol;
        workTree_.extractRoute(cand.route);
        cand.feasible = false;
        const double rem = std::max(0.01, timeLimitSec - timer.elapsedSeconds());
        if (repairFeasibilityWithTimeWarp(prob_, *graph_, cand, rng(), std::min(0.15, rem))) {
            runVND(cand, rng, timer, timeLimitSec);
            if (cand.feasible && cand.travelCost < origCost) {
                sol = std::move(cand);
                return true;
            }
        }
        return false;
    }

    if (workTree_.metrics().feasible) {
        Solution cand(prob_.n);
        workTree_.syncToSolution(cand);
        if (!timer.isTimeUp(timeLimitSec)) {
            runVND(cand, rng, timer, timeLimitSec);
        }
        if (cand.feasible && cand.travelCost < origCost) {
            sol = std::move(cand);
            return true;
        }
    }
    return false;
}

bool LocalSearchEngine::runVND(Solution &sol, std::mt19937 &rng, const Timer &timer, double timeLimitSec) {
    if (!sol.feasible || prob_.n <= 1) return false;
    if (static_cast<int>(sol.finishTime.size()) != prob_.n) {
        evaluateSolution(prob_, sol, false);
        if (!sol.feasible) return false;
    }

    initSelectiveDLB(sol);
    const int64_t initialCost = sol.travelCost;
    bool keepGoing = true;

    while (keepGoing && !timer.isTimeUp(timeLimitSec)) {
        keepGoing = false;

        relocate(sol, rng, timer, timeLimitSec);
        if (timer.isTimeUp(timeLimitSec)) break;

        if (orOpt(sol, rng, timer, timeLimitSec)) {
            keepGoing = true;
        }
        if (timer.isTimeUp(timeLimitSec)) break;

        if (twoOpt(sol, rng, timer, timeLimitSec)) {
            keepGoing = true;
            continue;
        }
        if (timer.isTimeUp(timeLimitSec)) break;

        if (swapMoves(sol, rng, timer, timeLimitSec)) {
            keepGoing = true;
        }
        if (timer.isTimeUp(timeLimitSec)) break;

        if (prob_.n <= 350 && crossExchange(sol, rng, timer, timeLimitSec)) {
            keepGoing = true;
        }
    }

    if (!timer.isTimeUp(timeLimitSec)) {
        recordPolishedSignature(sol);
    }
    return sol.travelCost < initialCost;
}

bool improveWithLocalSearch(const Problem &prob, Solution &sol, uint32_t seed, double timeLimitSec) {
    if (!sol.feasible) {
        evaluateSolution(prob, sol, true);
        if (!sol.feasible) return false;
    }
    Timer timer;
    std::mt19937 rng(seed);
    LocalSearchEngine engine(prob);
    return engine.runVND(sol, rng, timer, timeLimitSec);
}
