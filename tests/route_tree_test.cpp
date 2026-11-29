#include "route_tree.hpp"
#include "evaluator.hpp"
#include "problem.hpp"
#include "utils.hpp"
#include <algorithm>
#include <cstdlib>
#include <iostream>
#include <numeric>
#include <random>
#include <vector>

namespace {

void require(bool condition, const char *message) {
    if (!condition) {
        std::cerr << "[FAIL] " << message << "\n";
        std::exit(1);
    }
}

TourMetrics bruteForceEval(const Problem &prob, const std::vector<int> &route) {
    TourMetrics m;
    if (route.empty()) return m;

    int64_t currFinish = 0;
    int prev = 0;
    int64_t cost = 0;
    int64_t tw = 0;

    for (int u : route) {
        const int d = prob.getTravel(prev, u);
        cost += d;
        const int64_t arr = currFinish + d;
        const int64_t a = prob.customers[u].e;
        const int64_t b = static_cast<int64_t>(prob.customers[u].l) - prob.customers[u].s;

        if (a <= b) {
            if (arr > b) {
                tw += (arr - b);
                currFinish = prob.customers[u].l;
            } else {
                currFinish = std::max<int64_t>(arr, a) + prob.customers[u].s;
            }
        } else {
            tw += (std::max<int64_t>(arr, a) - b);
            currFinish = prob.customers[u].l;
        }
        prev = u;
    }

    m.travelCost = cost;
    m.timeWarp = tw;
    m.completionTime = currFinish;
    m.feasible = (tw == 0);
    return m;
}

Problem buildRandomAsymmetricProblem(int n, uint32_t seed, int tightMode) {
    Problem p(n);
    std::mt19937 rng(seed);
    std::uniform_int_distribution<int> dDist(0, 120);
    std::uniform_int_distribution<int> sDist(0, 25);

    p.customers[0] = Customer(0, 0, 0);
    for (int i = 0; i <= n; i++) {
        for (int j = 0; j <= n; j++) {
            p.travel[static_cast<size_t>(i) * (n + 1) + j] = (i == j) ? 0 : dDist(rng);
        }
    }

    int curT = 0;
    for (int u = 1; u <= n; u++) {
        const int s = sDist(rng);
        int e = 0;
        int l = 0;
        if (tightMode == 0) {
            e = std::max(0, curT - static_cast<int>(rng() % 80));
            l = e + s + static_cast<int>(rng() % 120);
        } else if (tightMode == 1) {
            e = static_cast<int>(rng() % 500);
            l = e + s + static_cast<int>(rng() % 40);
        } else {
            e = static_cast<int>(rng() % 800);
            l = e + s;
        }
        p.customers[u] = Customer(e, l, s);
        curT += 35;
    }
    return p;
}

void verifyTreeMatchesVector(const Problem &prob, RouteTree &tree, const std::vector<int> &ref) {
    require(tree.size() == static_cast<int>(ref.size()), "Tree size mismatch");

    std::vector<int> extracted;
    tree.extractRoute(extracted);
    require(extracted == ref, "Extracted route differs from reference vector");

    const TourMetrics tm = tree.metrics();
    const TourMetrics bm = bruteForceEval(prob, ref);
    require(tm.travelCost == bm.travelCost, "Monoid travelCost mismatch vs brute force");
    require(tm.timeWarp == bm.timeWarp, "Monoid timeWarp mismatch vs brute force");
    require(tm.completionTime == bm.completionTime, "Monoid completionTime mismatch vs brute force");
    require(tm.feasible == bm.feasible, "Monoid feasibility flag mismatch");

    if (static_cast<int>(ref.size()) == prob.n) {
        const EvalResult er = evaluateRoute(prob, ref, true, nullptr);
        require(er.feasible == tm.feasible, "Time-Warp zero-violation disagrees with evaluateRoute");
        if (er.feasible) {
            require(er.travelCost == tm.travelCost, "Feasible travelCost disagrees with evaluateRoute");
            require(er.completionTime == tm.completionTime, "Feasible completionTime disagrees with evaluateRoute");
        }
    }

    for (int i = 0; i < static_cast<int>(ref.size()); i++) {
        require(tree.customerAt(i) == ref[i], "customerAt(i) mismatch");
        require(tree.positionOf(ref[i]) == i, "positionOf(ref[i]) mismatch");
        int ctxPos = -1, ctxPrev = -1, ctxNext = -1;
        tree.getContext(ref[i], ctxPos, ctxPrev, ctxNext);
        const int expPrev = (i == 0) ? 0 : ref[i - 1];
        const int expNext = (i + 1 < static_cast<int>(ref.size())) ? ref[i + 1] : 0;
        require(ctxPos == i && ctxPrev == expPrev && ctxNext == expNext, "getContext mismatch");
    }
}

void testFuzzAllOperations() {
    for (int mode = 0; mode < 3; mode++) {
        const int n = 45;
        Problem prob = buildRandomAsymmetricProblem(n, static_cast<uint32_t>(1001 + mode * 97), mode);

        RouteTree tree(prob, static_cast<uint32_t>(42 + mode));
        std::vector<int> ref(n);
        std::iota(ref.begin(), ref.end(), 1);
        std::mt19937 rng(static_cast<uint32_t>(7777 + mode));
        std::shuffle(ref.begin(), ref.end(), rng);

        tree.buildFromRoute(ref);
        verifyTreeMatchesVector(prob, tree, ref);

        std::vector<int> removedPool;

        for (int step = 0; step < 6000; step++) {
            const int op = static_cast<int>(rng() % 7);
            const int m = static_cast<int>(ref.size());

            if (op == 0 && m > 2) {
                const int pos = static_cast<int>(rng() % m);
                const int u = ref[pos];
                const int erased = tree.eraseAt(pos);
                require(erased == u, "eraseAt returned wrong customer");
                ref.erase(ref.begin() + pos);
                removedPool.push_back(u);
            } else if (op == 1 && !removedPool.empty()) {
                const int idx = static_cast<int>(rng() % removedPool.size());
                const int u = removedPool[idx];
                const int pos = static_cast<int>(rng() % (m + 1));

                std::vector<int> trial = ref;
                trial.insert(trial.begin() + pos, u);
                const TourMetrics qm = tree.queryInsertAt(pos, u);
                const TourMetrics bm = bruteForceEval(prob, trial);
                require(qm.travelCost == bm.travelCost && qm.timeWarp == bm.timeWarp && qm.completionTime == bm.completionTime,
                        "queryInsertAt mismatch");

                tree.insertCustomerAt(pos, u);
                ref = std::move(trial);
                removedPool.erase(removedPool.begin() + idx);
            } else if (op == 2 && m >= 2) {
                const int fromPos = static_cast<int>(rng() % m);
                const int toPos = static_cast<int>(rng() % m);

                std::vector<int> trial = ref;
                const int moved = trial[fromPos];
                trial.erase(trial.begin() + fromPos);
                trial.insert(trial.begin() + toPos, moved);

                const TourMetrics qm = tree.queryRelocate(fromPos, toPos);
                const TourMetrics bm = bruteForceEval(prob, trial);
                require(qm.travelCost == bm.travelCost && qm.timeWarp == bm.timeWarp && qm.completionTime == bm.completionTime,
                        "queryRelocate mismatch");

                tree.applyRelocate(fromPos, toPos);
                ref = std::move(trial);
            } else if (op == 3 && m >= 5) {
                const int segLen = 1 + static_cast<int>(rng() % 3);
                const int fromPos = static_cast<int>(rng() % (m - segLen + 1));
                const int insBefore = static_cast<int>(rng() % (m + 1));
                const bool revBlock = (rng() % 2 == 1);

                if (insBefore < fromPos || insBefore > fromPos + segLen) {
                    std::vector<int> block(ref.begin() + fromPos, ref.begin() + fromPos + segLen);
                    if (revBlock) std::reverse(block.begin(), block.end());

                    std::vector<int> trial;
                    trial.reserve(m);
                    if (insBefore < fromPos) {
                        trial.insert(trial.end(), ref.begin(), ref.begin() + insBefore);
                        trial.insert(trial.end(), block.begin(), block.end());
                        trial.insert(trial.end(), ref.begin() + insBefore, ref.begin() + fromPos);
                        trial.insert(trial.end(), ref.begin() + fromPos + segLen, ref.end());
                    } else {
                        trial.insert(trial.end(), ref.begin(), ref.begin() + fromPos);
                        trial.insert(trial.end(), ref.begin() + fromPos + segLen, ref.begin() + insBefore);
                        trial.insert(trial.end(), block.begin(), block.end());
                        trial.insert(trial.end(), ref.begin() + insBefore, ref.end());
                    }

                    const TourMetrics qm = tree.queryOrOpt(fromPos, segLen, insBefore, revBlock);
                    const TourMetrics bm = bruteForceEval(prob, trial);
                    require(qm.travelCost == bm.travelCost && qm.timeWarp == bm.timeWarp && qm.completionTime == bm.completionTime,
                            "queryOrOpt mismatch");

                    tree.applyOrOpt(fromPos, segLen, insBefore, revBlock);
                    ref = std::move(trial);
                }
            } else if (op == 4 && m >= 3) {
                int l = static_cast<int>(rng() % m);
                int r = static_cast<int>(rng() % m);
                if (l > r) std::swap(l, r);
                if (l < r) {
                    std::vector<int> trial = ref;
                    std::reverse(trial.begin() + l, trial.begin() + r + 1);

                    const TourMetrics qm = tree.queryTwoOpt(l, r);
                    const TourMetrics bm = bruteForceEval(prob, trial);
                    require(qm.travelCost == bm.travelCost && qm.timeWarp == bm.timeWarp && qm.completionTime == bm.completionTime,
                            "queryTwoOpt mismatch");

                    tree.applyTwoOpt(l, r);
                    ref = std::move(trial);
                }
            } else if (op == 5 && m >= 6) {
                const int len1 = 1 + static_cast<int>(rng() % 2);
                const int len2 = 1 + static_cast<int>(rng() % 2);
                const int pos1 = static_cast<int>(rng() % (m - len1 - len2 + 1));
                const int remSpan = m - (pos1 + len1) - len2 + 1;
                const int pos2 = pos1 + len1 + static_cast<int>(rng() % remSpan);

                std::vector<int> trial;
                trial.reserve(m);
                trial.insert(trial.end(), ref.begin(), ref.begin() + pos1);
                trial.insert(trial.end(), ref.begin() + pos2, ref.begin() + pos2 + len2);
                trial.insert(trial.end(), ref.begin() + pos1 + len1, ref.begin() + pos2);
                trial.insert(trial.end(), ref.begin() + pos1, ref.begin() + pos1 + len1);
                trial.insert(trial.end(), ref.begin() + pos2 + len2, ref.end());

                const TourMetrics qm = tree.querySwapSegments(pos1, len1, pos2, len2);
                const TourMetrics bm = bruteForceEval(prob, trial);
                require(qm.travelCost == bm.travelCost && qm.timeWarp == bm.timeWarp && qm.completionTime == bm.completionTime,
                        "querySwapSegments mismatch");

                tree.applySwapSegments(pos1, len1, pos2, len2);
                ref = std::move(trial);
            } else if (op == 6 && m > 2) {
                const int u = ref[rng() % m];
                const int pos = tree.positionOf(u);
                require(pos >= 0 && ref[pos] == u, "positionOf before eraseCustomer mismatch");
                require(tree.eraseCustomer(u), "eraseCustomer returned false");
                ref.erase(ref.begin() + pos);
                removedPool.push_back(u);
            }

            if (step % 25 == 0) {
                verifyTreeMatchesVector(prob, tree, ref);
            }
        }

        while (!removedPool.empty()) {
            const int u = removedPool.back();
            removedPool.pop_back();
            const int pos = static_cast<int>(rng() % (ref.size() + 1));
            tree.insertCustomerAt(pos, u);
            ref.insert(ref.begin() + pos, u);
        }
        verifyTreeMatchesVector(prob, tree, ref);
    }
}

void testPlantedExactMatch() {
    TestGenConfig cfg;
    cfg.seed = 2026;
    cfg.windowSlack = 120;
    Solution planted(200);
    Problem prob = generateTestCase(200, cfg, &planted);
    require(planted.feasible, "Planted N=200 solution must be feasible");

    RouteTree tree(prob, 99);
    tree.buildFromRoute(planted.route);
    verifyTreeMatchesVector(prob, tree, planted.route);

    Solution synced(200);
    tree.syncToSolution(synced);
    require(synced.feasible, "Synced solution must be feasible");
    require(synced.travelCost == planted.travelCost, "Synced travelCost mismatch");
    require(synced.completionTime == planted.completionTime, "Synced completionTime mismatch");
    require(synced.finishTime == planted.finishTime, "Synced finishTime mismatch");
}

}

int main() {
    testPlantedExactMatch();
    testFuzzAllOperations();
    std::cout << "[PASS] All RouteTree & TimeWarpMonoid unit tests passed (18,000+ fuzz ops).\n";
    return 0;
}
