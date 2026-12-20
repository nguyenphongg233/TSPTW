#include "alns.hpp"
#include "evaluator.hpp"
#include "heuristic.hpp"
#include "problem.hpp"
#include "spatio_temporal_graph.hpp"
#include "utils.hpp"
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <iomanip>
#include <iostream>
#include <limits>
#include <numeric>
#include <random>
#include <string>
#include <vector>

namespace {

constexpr int64_t INFEASIBLE_SLACK = -1000000000000000LL;

int updatePartialFinishEarlyStop(const Problem &prob, Solution &sol, int startIdx) {
    const int m = static_cast<int>(sol.route.size());
    sol.finishTime.resize(static_cast<size_t>(m));
    if (m == 0) {
        sol.completionTime = 0;
        sol.feasible = (prob.n == 0);
        return -1;
    }
    const int start = std::max(0, startIdx);
    int64_t currTime = (start == 0) ? 0 : sol.finishTime[start - 1];
    int prevNode = (start == 0) ? 0 : sol.route[start - 1];
    int lastChanged = start;
    for (int k = start; k < m; k++) {
        const int v = sol.route[k];
        const int64_t arr = currTime + prob.getTravel(prevNode, v);
        const int64_t st = std::max<int64_t>(arr, prob.customers[v].e);
        currTime = st + prob.customers[v].s;
        if (k > startIdx && currTime == sol.finishTime[k]) break;
        sol.finishTime[k] = currTime;
        lastChanged = k;
        prevNode = v;
    }
    sol.completionTime = sol.finishTime.back();
    sol.feasible = (m == prob.n);
    return lastChanged;
}

void updatePartialFinishFull(const Problem &prob, Solution &sol) {
    const int m = static_cast<int>(sol.route.size());
    sol.finishTime.resize(static_cast<size_t>(m));
    if (m == 0) {
        sol.completionTime = 0;
        sol.feasible = (prob.n == 0);
        return;
    }
    int64_t currTime = 0;
    int prevNode = 0;
    for (int k = 0; k < m; k++) {
        const int v = sol.route[k];
        const int64_t arr = currTime + prob.getTravel(prevNode, v);
        const int64_t st = std::max<int64_t>(arr, prob.customers[v].e);
        currTime = st + prob.customers[v].s;
        sol.finishTime[k] = currTime;
        prevNode = v;
    }
    sol.completionTime = sol.finishTime.back();
    sol.feasible = (m == prob.n);
}

void recomputeTotalTravelCost(const Problem &prob, Solution &sol) {
    int64_t cost = 0;
    int prevNode = 0;
    for (int u : sol.route) {
        cost += prob.getTravel(prevNode, u);
        prevNode = u;
    }
    sol.travelCost = cost;
}

void computeMaxLatestStart(const Problem &prob, const Solution &sol, std::vector<int64_t> &maxLatestStart) {
    const int m = static_cast<int>(sol.route.size());
    maxLatestStart.resize(static_cast<size_t>(m));
    if (m == 0) return;
    const int lastNode = sol.route[m - 1];
    const int64_t lastCap = static_cast<int64_t>(prob.customers[lastNode].l) - prob.customers[lastNode].s;
    maxLatestStart[m - 1] = (prob.customers[lastNode].e <= lastCap) ? lastCap : INFEASIBLE_SLACK;
    for (int k = m - 2; k >= 0; k--) {
        if (maxLatestStart[k + 1] <= INFEASIBLE_SLACK / 2) {
            maxLatestStart[k] = INFEASIBLE_SLACK;
            continue;
        }
        const int v = sol.route[k];
        const int w = sol.route[k + 1];
        const int64_t ownCap = static_cast<int64_t>(prob.customers[v].l) - prob.customers[v].s;
        const int64_t propCap = maxLatestStart[k + 1] - prob.getTravel(v, w) - prob.customers[v].s;
        const int64_t limitB = std::min(ownCap, propCap);
        maxLatestStart[k] = (prob.customers[v].e <= limitB) ? limitB : INFEASIBLE_SLACK;
    }
}

int updateMaxLatestAfterInsert(const Problem &prob, const Solution &sol, std::vector<int64_t> &maxLatestStart, int insertedPos) {
    const int m = static_cast<int>(sol.route.size());
    if (m == 0) return 0;
    int k = insertedPos;
    if (k == m - 1) {
        const int lastNode = sol.route[m - 1];
        const int64_t lastCap = static_cast<int64_t>(prob.customers[lastNode].l) - prob.customers[lastNode].s;
        maxLatestStart[m - 1] = (prob.customers[lastNode].e <= lastCap) ? lastCap : INFEASIBLE_SLACK;
        k--;
    } else {
        int64_t val = INFEASIBLE_SLACK;
        if (maxLatestStart[k + 1] > INFEASIBLE_SLACK / 2) {
            const int v = sol.route[k];
            const int w = sol.route[k + 1];
            const int64_t ownCap = static_cast<int64_t>(prob.customers[v].l) - prob.customers[v].s;
            const int64_t propCap = maxLatestStart[k + 1] - prob.getTravel(v, w) - prob.customers[v].s;
            const int64_t limitB = std::min(ownCap, propCap);
            if (prob.customers[v].e <= limitB) val = limitB;
        }
        maxLatestStart[k] = val;
        k--;
    }
    int firstChanged = insertedPos;
    for (; k >= 0; k--) {
        int64_t newVal = INFEASIBLE_SLACK;
        if (maxLatestStart[k + 1] > INFEASIBLE_SLACK / 2) {
            const int v = sol.route[k];
            const int w = sol.route[k + 1];
            const int64_t ownCap = static_cast<int64_t>(prob.customers[v].l) - prob.customers[v].s;
            const int64_t propCap = maxLatestStart[k + 1] - prob.getTravel(v, w) - prob.customers[v].s;
            const int64_t limitB = std::min(ownCap, propCap);
            if (prob.customers[v].e <= limitB) newVal = limitB;
        }
        if (newVal == maxLatestStart[k]) break;
        maxLatestStart[k] = newVal;
        firstChanged = k;
    }
    return firstChanged;
}

struct InsertionCandidate {
    int bestPos = -1, secondPos = -1, thirdPos = -1;
    int64_t bestScore = std::numeric_limits<int64_t>::max();
    int64_t secondScore = std::numeric_limits<int64_t>::max();
    int64_t thirdScore = std::numeric_limits<int64_t>::max();

    void pushSlot(int pos, int64_t score) noexcept {
        if (pos == bestPos || pos == secondPos || pos == thirdPos) return;
        if (score < bestScore) {
            thirdScore = secondScore; thirdPos = secondPos;
            secondScore = bestScore; secondPos = bestPos;
            bestScore = score; bestPos = pos;
        } else if (score < secondScore) {
            thirdScore = secondScore; thirdPos = secondPos;
            secondScore = score; secondPos = pos;
        } else if (score < thirdScore) {
            thirdScore = score; thirdPos = pos;
        }
    }
    void shiftPositionsAfterInsert(int insertedPos) noexcept {
        if (bestPos >= insertedPos) bestPos++;
        if (secondPos >= insertedPos) secondPos++;
        if (thirdPos >= insertedPos) thirdPos++;
    }
    bool hitsInterval(int lo, int hi, bool trackThird) const noexcept {
        if (bestPos >= lo && bestPos <= hi) return true;
        if (secondPos >= lo && secondPos <= hi) return true;
        if (trackThird && thirdPos >= lo && thirdPos <= hi) return true;
        return false;
    }
};

void evaluateSlotRange(const Problem &prob, const Solution &sol, const std::vector<int64_t> &maxLatestStart,
                       int u, int fromPos, int toPos, bool preserveSlack, bool trackThird, InsertionCandidate &res) noexcept {
    const int m = static_cast<int>(sol.route.size());
    const int64_t latestStartU = static_cast<int64_t>(prob.customers[u].l) - prob.customers[u].s;
    const int hi = std::min(m, toPos);
    const int lo = std::max(0, fromPos);
    for (int pos = hi; pos >= lo; pos--) {
        const int prevNode = (pos == 0) ? 0 : sol.route[pos - 1];
        const int64_t prevTime = (pos == 0) ? 0 : sol.finishTime[pos - 1];
        if (prevTime > latestStartU) continue;
        const int64_t arrivalU = prevTime + prob.getTravel(prevNode, u);
        if (arrivalU > latestStartU) continue;
        const int64_t startU = std::max<int64_t>(arrivalU, prob.customers[u].e);
        const int64_t finishU = startU + prob.customers[u].s;
        int64_t deltaCost = 0, pushedDelay = 0;
        if (pos == m) {
            deltaCost = prob.getTravel(prevNode, u);
        } else {
            const int nextNode = sol.route[pos];
            const int64_t arrNext = finishU + prob.getTravel(u, nextNode);
            if (arrNext > maxLatestStart[pos]) continue;
            deltaCost = static_cast<int64_t>(prob.getTravel(prevNode, u)) + prob.getTravel(u, nextNode) - prob.getTravel(prevNode, nextNode);
            if (preserveSlack) {
                const int64_t newFinishNext = std::max<int64_t>(arrNext, prob.customers[nextNode].e) + prob.customers[nextNode].s;
                pushedDelay = std::max<int64_t>(0, newFinishNext - sol.finishTime[pos]);
            }
        }
        const int64_t cutoff = trackThird ? res.thirdScore : res.secondScore;
        if (!preserveSlack && deltaCost >= cutoff) continue;
        const int64_t waitU = startU - arrivalU;
        const int64_t score = preserveSlack ? (deltaCost + pushedDelay / 2 + waitU / 3) : deltaCost;
        res.pushSlot(pos, score);
    }
}

InsertionCandidate evaluateInsertionsForNodeExact(const Problem &prob, const Solution &sol, const std::vector<int64_t> &maxLatestStart,
                                                  int u, bool preserveSlack, bool trackThird) {
    InsertionCandidate res;
    const int m = static_cast<int>(sol.route.size());
    const int64_t latestStartU = static_cast<int64_t>(prob.customers[u].l) - prob.customers[u].s;
    if (prob.customers[u].e > latestStartU) return res;
    if (m == 0) {
        evaluateSlotRange(prob, sol, maxLatestStart, u, 0, 0, preserveSlack, trackThird, res);
        return res;
    }
    auto itMax = std::upper_bound(sol.finishTime.begin(), sol.finishTime.end(), latestStartU);
    const int maxPos = static_cast<int>(itMax - sol.finishTime.begin());
    const int64_t earliestFinU = static_cast<int64_t>(prob.customers[u].e) + prob.customers[u].s;
    auto itMinCap = std::lower_bound(maxLatestStart.begin(), maxLatestStart.end(), earliestFinU);
    const int minPos = static_cast<int>(itMinCap - maxLatestStart.begin());
    if (minPos > maxPos) return res;
    evaluateSlotRange(prob, sol, maxLatestStart, u, minPos, maxPos, preserveSlack, trackThird, res);
    return res;
}

InsertionCandidate evaluateInsertionsForNodeCached(const Problem &prob, const Solution &sol, const std::vector<int64_t> &maxLatestStart,
                                                   int u, bool preserveSlack, bool trackThird,
                                                   const SpatioTemporalGraph *graph, const std::vector<int> *posInRoute) {
    InsertionCandidate res;
    const int m = static_cast<int>(sol.route.size());
    const int64_t latestStartU = static_cast<int64_t>(prob.customers[u].l) - prob.customers[u].s;
    if (prob.customers[u].e > latestStartU) return res;
    if (m == 0) {
        evaluateSlotRange(prob, sol, maxLatestStart, u, 0, 0, preserveSlack, trackThird, res);
        return res;
    }
    auto itMax = std::upper_bound(sol.finishTime.begin(), sol.finishTime.end(), latestStartU);
    const int maxPos = static_cast<int>(itMax - sol.finishTime.begin());
    const int64_t earliestFinU = static_cast<int64_t>(prob.customers[u].e) + prob.customers[u].s;
    auto itMinCap = std::lower_bound(maxLatestStart.begin(), maxLatestStart.end(), earliestFinU);
    const int minPos = static_cast<int>(itMinCap - maxLatestStart.begin());
    if (minPos > maxPos) return res;
    if (m > 1600 && (maxPos - minPos) > 180 && graph != nullptr && posInRoute != nullptr) {
        for (int succ : graph->outCandidates(u)) {
            const int p = (*posInRoute)[succ];
            if (p >= minPos && p <= maxPos) evaluateSlotRange(prob, sol, maxLatestStart, u, p, p, preserveSlack, trackThird, res);
        }
        for (int pred : graph->inCandidates(u)) {
            const int p = (pred == 0) ? 0 : ((*posInRoute)[pred] + 1);
            if ((pred == 0 || (*posInRoute)[pred] >= 0) && p >= minPos && p <= maxPos)
                evaluateSlotRange(prob, sol, maxLatestStart, u, p, p, preserveSlack, trackThird, res);
        }
        const int64_t midT = (static_cast<int64_t>(prob.customers[u].e) + latestStartU) / 2;
        const int midPos = static_cast<int>(std::lower_bound(sol.finishTime.begin(), sol.finishTime.end(), midT) - sol.finishTime.begin());
        evaluateSlotRange(prob, sol, maxLatestStart, u, std::max(minPos, midPos - 36), std::min(maxPos, midPos + 36), preserveSlack, trackThird, res);
        evaluateSlotRange(prob, sol, maxLatestStart, u, std::max(minPos, maxPos - 24), maxPos, preserveSlack, trackThird, res);
        if (res.bestPos != -1) return res;
    }
    evaluateSlotRange(prob, sol, maxLatestStart, u, minPos, maxPos, preserveSlack, trackThird, res);
    return res;
}

struct Stats {
    int64_t totalPairs = 0;
    int64_t feasAgree = 0;
    int64_t bestAgree = 0;
    int64_t missedBetter = 0;
    int64_t top3Hits = 0;
    int64_t top3Total = 0;
    int64_t repairSteps = 0;
    int64_t cachedFeasTours = 0;
    int64_t fullFeasTours = 0;
    int64_t bothFeasTours = 0;
    double sumObjDegPct = 0.0;
    double cachedTimeUs = 0.0;
    double fullTimeUs = 0.0;
};

void benchmarkInstance(const std::string &name, const Problem &prob, uint32_t seed, const Solution *seedTour = nullptr) {
    SpatioTemporalGraph graph(prob);
    Solution baseSol;
    if (seedTour != nullptr && evaluateSolution(prob, const_cast<Solution&>(*seedTour), true)) {
        baseSol = *seedTour;
    } else {
        baseSol = buildInitialSolution(prob, seed, 0.40, &graph);
        if (!evaluateSolution(prob, baseSol, true)) {
            SolverConfig cfg;
            cfg.seed = seed;
            cfg.timeLimitSec = 1.5;
            baseSol = solveALNS(prob, cfg);
        }
    }
    if (!evaluateSolution(prob, baseSol, true)) {
        std::cout << name << " | INIT FAILED\n";
        return;
    }

    std::mt19937 rng(seed);
    Stats st;
    const int n = prob.n;
    const int qMax = std::min(75, std::max(10, (n * 8) / 100));
    const int numTrials = 25;

    for (int trial = 0; trial < numTrials; trial++) {
        Solution partial = baseSol;
        const int k = std::min(n - 5, qMax);
        std::vector<int> removed;
        if (trial % 2 == 0) {
            int start = static_cast<int>(rng() % static_cast<uint32_t>(n - k));
            removed.assign(partial.route.begin() + start, partial.route.begin() + start + k);
            partial.route.erase(partial.route.begin() + start, partial.route.begin() + start + k);
        } else {
            std::vector<int> idxs(n);
            std::iota(idxs.begin(), idxs.end(), 0);
            std::shuffle(idxs.begin(), idxs.end(), rng);
            idxs.resize(k);
            std::sort(idxs.begin(), idxs.end(), std::greater<int>());
            for (int idx : idxs) {
                removed.push_back(partial.route[idx]);
                partial.route.erase(partial.route.begin() + idx);
            }
        }
        updatePartialFinishFull(prob, partial);

        const bool preserveSlack = (trial % 2 == 0);
        const bool trackThird = true;

        // 1. Shadow step-by-step accuracy audit along exact cached insertion trajectory
        {
            Solution solShadow = partial;
            std::vector<int> pool = removed;
            std::vector<int64_t> maxLatestStart;
            computeMaxLatestStart(prob, solShadow, maxLatestStart);
            const bool usePosMap = (prob.n > 1600);
            std::vector<int> posInRoute(usePosMap ? static_cast<size_t>(prob.n + 1) : 0, -1);
            if (usePosMap) {
                for (int i = 0; i < static_cast<int>(solShadow.route.size()); i++) posInRoute[solShadow.route[i]] = i;
            }
            std::vector<InsertionCandidate> cache(pool.size());
            for (size_t i = 0; i < pool.size(); i++) {
                cache[i] = evaluateInsertionsForNodeCached(prob, solShadow, maxLatestStart, pool[i],
                                                            preserveSlack, trackThird, &graph, usePosMap ? &posInRoute : nullptr);
            }
            while (!pool.empty()) {
                // Compare EVERY cached item against exact recomputation on solShadow
                for (size_t i = 0; i < pool.size(); i++) {
                    InsertionCandidate exact = evaluateInsertionsForNodeExact(prob, solShadow, maxLatestStart, pool[i], preserveSlack, trackThird);
                    st.totalPairs++;
                    const bool cf = (cache[i].bestPos != -1);
                    const bool ef = (exact.bestPos != -1);
                    if (cf == ef) st.feasAgree++;
                    if (cf && ef) {
                        if (cache[i].bestScore == exact.bestScore) st.bestAgree++;
                        if (exact.bestScore < cache[i].bestScore) st.missedBetter++;
                    } else if (!cf && !ef) {
                        st.bestAgree++;
                    }
                    int eSlots[3] = {exact.bestPos, exact.secondPos, exact.thirdPos};
                    int cSlots[3] = {cache[i].bestPos, cache[i].secondPos, cache[i].thirdPos};
                    for (int es : eSlots) {
                        if (es == -1) continue;
                        st.top3Total++;
                        if (es == cSlots[0] || es == cSlots[1] || es == cSlots[2]) st.top3Hits++;
                    }
                }
                int bestIdx = -1, bestPos = -1;
                int64_t maxRegret = std::numeric_limits<int64_t>::min(), bestPrimary = std::numeric_limits<int64_t>::max();
                for (int i = 0; i < static_cast<int>(pool.size()); i++) {
                    const auto &cand = cache[i];
                    if (cand.bestPos == -1) continue;
                    int64_t reg = (cand.secondScore == std::numeric_limits<int64_t>::max()) ? (1000000000000LL - cand.bestScore) : (cand.secondScore - cand.bestScore);
                    reg += (cand.thirdScore == std::numeric_limits<int64_t>::max()) ? (1000000000000LL - cand.bestScore) : (cand.thirdScore - cand.bestScore);
                    if (bestIdx == -1 || reg > maxRegret || (reg == maxRegret && cand.bestScore < bestPrimary)) {
                        maxRegret = reg; bestPrimary = cand.bestScore; bestIdx = i; bestPos = cand.bestPos;
                    }
                }
                if (bestIdx == -1) break;
                int chosenU = pool[bestIdx];
                pool[bestIdx] = pool.back(); pool.pop_back();
                cache[bestIdx] = cache.back(); cache.pop_back();
                solShadow.route.insert(solShadow.route.begin() + bestPos, chosenU);
                solShadow.finishTime.insert(solShadow.finishTime.begin() + bestPos, 0);
                maxLatestStart.insert(maxLatestStart.begin() + bestPos, 0);
                int changedFwd = updatePartialFinishEarlyStop(prob, solShadow, bestPos);
                int changedBwd = updateMaxLatestAfterInsert(prob, solShadow, maxLatestStart, bestPos);
                int mNew = static_cast<int>(solShadow.route.size());
                if (usePosMap) {
                    for (int idx = bestPos; idx < mNew; idx++) posInRoute[solShadow.route[idx]] = idx;
                }
                int affectedLo = std::max(0, changedBwd);
                int affectedHi = std::min(mNew, changedFwd + 1);
                int64_t timeLo = (affectedLo == 0) ? 0 : solShadow.finishTime[affectedLo - 1];
                for (size_t i = 0; i < pool.size(); i++) {
                    int u = pool[i];
                    auto &c = cache[i];
                    if (c.bestPos == -1) {
                        c = evaluateInsertionsForNodeCached(prob, solShadow, maxLatestStart, u, preserveSlack, trackThird, &graph, usePosMap ? &posInRoute : nullptr);
                        continue;
                    }
                    c.shiftPositionsAfterInsert(bestPos);
                    if (c.hitsInterval(affectedLo, affectedHi, trackThird)) {
                        c = evaluateInsertionsForNodeCached(prob, solShadow, maxLatestStart, u, preserveSlack, trackThird, &graph, usePosMap ? &posInRoute : nullptr);
                    } else {
                        int64_t lsU = static_cast<int64_t>(prob.customers[u].l) - prob.customers[u].s;
                        if (timeLo <= lsU) {
                            evaluateSlotRange(prob, solShadow, maxLatestStart, u, affectedLo, affectedHi, preserveSlack, trackThird, c);
                        }
                    }
                }
            }
        }

        // 2. End-to-end timed comparison: Cached Repair vs Exact Full Recomputation Repair
        st.repairSteps++;
        Solution solC = partial;
        auto t0 = std::chrono::steady_clock::now();
        {
            std::vector<int> pool = removed;
            std::vector<int64_t> maxLatestStart;
            computeMaxLatestStart(prob, solC, maxLatestStart);
            const bool usePosMap = (prob.n > 1600);
            std::vector<int> posInRoute(usePosMap ? static_cast<size_t>(prob.n + 1) : 0, -1);
            if (usePosMap) for (int i = 0; i < static_cast<int>(solC.route.size()); i++) posInRoute[solC.route[i]] = i;
            std::vector<InsertionCandidate> cache(pool.size());
            for (size_t i = 0; i < pool.size(); i++)
                cache[i] = evaluateInsertionsForNodeCached(prob, solC, maxLatestStart, pool[i], preserveSlack, trackThird, &graph, usePosMap ? &posInRoute : nullptr);
            while (!pool.empty()) {
                int bestIdx = -1, bestPos = -1;
                int64_t maxRegret = std::numeric_limits<int64_t>::min(), bestPrimary = std::numeric_limits<int64_t>::max();
                for (int i = 0; i < static_cast<int>(pool.size()); i++) {
                    const auto &cand = cache[i];
                    if (cand.bestPos == -1) continue;
                    int64_t reg = (cand.secondScore == std::numeric_limits<int64_t>::max()) ? (1000000000000LL - cand.bestScore) : (cand.secondScore - cand.bestScore);
                    reg += (cand.thirdScore == std::numeric_limits<int64_t>::max()) ? (1000000000000LL - cand.bestScore) : (cand.thirdScore - cand.bestScore);
                    if (bestIdx == -1 || reg > maxRegret || (reg == maxRegret && cand.bestScore < bestPrimary)) {
                        maxRegret = reg; bestPrimary = cand.bestScore; bestIdx = i; bestPos = cand.bestPos;
                    }
                }
                if (bestIdx == -1) break;
                int chosenU = pool[bestIdx];
                pool[bestIdx] = pool.back(); pool.pop_back();
                cache[bestIdx] = cache.back(); cache.pop_back();
                solC.route.insert(solC.route.begin() + bestPos, chosenU);
                solC.finishTime.insert(solC.finishTime.begin() + bestPos, 0);
                maxLatestStart.insert(maxLatestStart.begin() + bestPos, 0);
                int changedFwd = updatePartialFinishEarlyStop(prob, solC, bestPos);
                int changedBwd = updateMaxLatestAfterInsert(prob, solC, maxLatestStart, bestPos);
                int mNew = static_cast<int>(solC.route.size());
                if (usePosMap) for (int idx = bestPos; idx < mNew; idx++) posInRoute[solC.route[idx]] = idx;
                int affectedLo = std::max(0, changedBwd), affectedHi = std::min(mNew, changedFwd + 1);
                int64_t timeLo = (affectedLo == 0) ? 0 : solC.finishTime[affectedLo - 1];
                for (size_t i = 0; i < pool.size(); i++) {
                    int u = pool[i];
                    auto &c = cache[i];
                    if (c.bestPos == -1) { c = evaluateInsertionsForNodeCached(prob, solC, maxLatestStart, u, preserveSlack, trackThird, &graph, usePosMap ? &posInRoute : nullptr); continue; }
                    c.shiftPositionsAfterInsert(bestPos);
                    if (c.hitsInterval(affectedLo, affectedHi, trackThird)) {
                        c = evaluateInsertionsForNodeCached(prob, solC, maxLatestStart, u, preserveSlack, trackThird, &graph, usePosMap ? &posInRoute : nullptr);
                    } else {
                        int64_t lsU = static_cast<int64_t>(prob.customers[u].l) - prob.customers[u].s;
                        if (timeLo <= lsU) evaluateSlotRange(prob, solC, maxLatestStart, u, affectedLo, affectedHi, preserveSlack, trackThird, c);
                    }
                }
            }
            recomputeTotalTravelCost(prob, solC);
        }
        auto t1 = std::chrono::steady_clock::now();
        st.cachedTimeUs += std::chrono::duration<double, std::micro>(t1 - t0).count();

        Solution solF = partial;
        auto t2 = std::chrono::steady_clock::now();
        {
            std::vector<int> pool = removed;
            std::vector<int64_t> maxLatestStart;
            while (!pool.empty()) {
                computeMaxLatestStart(prob, solF, maxLatestStart);
                int bestIdx = -1, bestPos = -1;
                int64_t maxRegret = -1, bestPrimary = std::numeric_limits<int64_t>::max();
                for (int i = 0; i < static_cast<int>(pool.size()); i++) {
                    auto cand = evaluateInsertionsForNodeExact(prob, solF, maxLatestStart, pool[i], preserveSlack, trackThird);
                    if (cand.bestPos == -1) continue;
                    int64_t reg = (cand.secondScore == std::numeric_limits<int64_t>::max()) ? (1000000LL - cand.bestScore) : (cand.secondScore - cand.bestScore);
                    reg += (cand.thirdScore == std::numeric_limits<int64_t>::max()) ? (1000000LL - cand.bestScore) : (cand.thirdScore - cand.bestScore);
                    if (reg > maxRegret || (reg == maxRegret && cand.bestScore < bestPrimary)) {
                        maxRegret = reg; bestPrimary = cand.bestScore; bestIdx = i; bestPos = cand.bestPos;
                    }
                }
                if (bestIdx == -1) break;
                int chosenU = pool[bestIdx];
                pool[bestIdx] = pool.back(); pool.pop_back();
                solF.route.insert(solF.route.begin() + bestPos, chosenU);
                updatePartialFinishFull(prob, solF);
            }
            recomputeTotalTravelCost(prob, solF);
        }
        auto t3 = std::chrono::steady_clock::now();
        st.fullTimeUs += std::chrono::duration<double, std::micro>(t3 - t2).count();

        bool fc = evaluateSolution(prob, solC, true);
        bool ff = evaluateSolution(prob, solF, true);
        if (fc) st.cachedFeasTours++;
        if (ff) st.fullFeasTours++;
        if (fc && ff) {
            st.bothFeasTours++;
            st.sumObjDegPct += 100.0 * static_cast<double>(solC.travelCost - solF.travelCost) / static_cast<double>(solF.travelCost);
        }
    }

    double feasAgr = 100.0 * st.feasAgree / std::max<int64_t>(1, st.totalPairs);
    double bestAgr = 100.0 * st.bestAgree / std::max<int64_t>(1, st.totalPairs);
    double missPct = 100.0 * st.missedBetter / std::max<int64_t>(1, st.totalPairs);
    double top3Rec = 100.0 * st.top3Hits / std::max<int64_t>(1, st.top3Total);
    double speedup = st.fullTimeUs / std::max(1.0, st.cachedTimeUs);
    double objDeg = (st.bothFeasTours > 0) ? (st.sumObjDegPct / st.bothFeasTours) : 0.0;
    std::cout << std::left << std::setw(18) << name
              << " | pairs=" << std::setw(6) << st.totalPairs
              << " | feasAgr=" << std::fixed << std::setprecision(2) << feasAgr << "%"
              << " | bestAgr=" << bestAgr << "%"
              << " | missed=" << missPct << "%"
              << " | top3Rec=" << top3Rec << "%"
              << " | feasTours(C/F)=" << st.cachedFeasTours << "/" << st.fullFeasTours
              << " | objDeg=" << std::setprecision(4) << objDeg << "%"
              << " | speedup=" << std::setprecision(2) << speedup << "x\n";
}

} // namespace

int main() {
    std::vector<std::string> files = {
        "data/input/n500_tight_01.inp",
        "data/input/n500_wide_01.inp",
        "data/input/n1000_tight_01.inp",
        "data/input/n1000_wide_01.inp",
    };
    for (const auto &path : files) {
        Problem p;
        if (!p.loadFromFile(path)) {
            std::cerr << "Failed to load " << path << "\n";
            return 1;
        }
        std::string shortName = path.substr(path.find_last_of('/') + 1);
        benchmarkInstance(shortName, p, 42);
    }

    TestGenConfig cfg1600;
    cfg1600.seed = 101;
    cfg1600.windowSlack = 8000;
    Solution planted1600;
    Problem p1600 = generateTestCase(1650, cfg1600, &planted1600);
    benchmarkInstance("gen_n1650_wide", p1600, 42, &planted1600);

    TestGenConfig cfg2000;
    cfg2000.seed = 202;
    cfg2000.windowSlack = 12000;
    Solution planted2000;
    Problem p2000 = generateTestCase(2000, cfg2000, &planted2000);
    benchmarkInstance("gen_n2000_wide", p2000, 42, &planted2000);
    return 0;
}
