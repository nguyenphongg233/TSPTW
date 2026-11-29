#include "evaluator.hpp"
#include "heuristic.hpp"
#include "problem.hpp"
#include "spatio_temporal_graph.hpp"
#include "utils.hpp"
#include <cstdlib>
#include <iostream>
#include <random>
#include <sstream>

namespace {

void require(bool condition, const char *message) {
    if (!condition) {
        std::cerr << "[FAIL] " << message << "\n";
        std::exit(1);
    }
}

void testDenseVsCoordBitExact() {
    TestGenConfig cfg;
    cfg.seed = 4242;
    cfg.windowSlack = 180;

    Problem dense = generateTestCase(120, cfg, nullptr);
    Problem xl(120, true);
    xl.customers = dense.customers;

    std::mt19937 rng(cfg.seed);
    std::uniform_int_distribution<int> coordDist(0, cfg.maxCoord);
    for (int i = 0; i <= 120; i++) {
        xl.coordX[i] = coordDist(rng);
        xl.coordY[i] = coordDist(rng);
    }

    for (int u = 0; u <= 120; u++) {
        for (int v = 0; v <= 120; v++) {
            require(dense.getTravel(u, v) == xl.getTravel(u, v),
                    "Parametric XL_COORD_TW_V1 distance differs from dense generateTestCase");
        }
    }

    std::ostringstream oss;
    oss << "XL_COORD_TW_V1 " << xl.n << " 0 0 0\n";
    for (int i = 0; i <= xl.n; i++) {
        oss << xl.coordX[i] << " " << xl.coordY[i] << " "
            << xl.customers[i].e << " " << xl.customers[i].l << " " << xl.customers[i].s << "\n";
    }

    std::istringstream iss(oss.str());
    Problem loaded;
    require(loaded.loadFromStream(iss), "Failed to parse XL_COORD_TW_V1 stream");
    require(loaded.coordMode && loaded.n == 120 && loaded.travel.empty(),
            "Loaded XL problem should be in zero-matrix coordMode");
    for (int u = 0; u <= 120; u += 7) {
        for (int v = 0; v <= 120; v += 9) {
            require(loaded.getTravel(u, v) == dense.getTravel(u, v),
                    "Round-trip XL_COORD_TW_V1 getTravel mismatch");
        }
    }
}

void testXLGraphAndFastInit5000() {
    TestGenConfig cfg;
    cfg.seed = 202605;
    cfg.maxCoord = 5000;
    cfg.windowSlack = 120;
    cfg.waitChancePct = 20;

    Solution planted(5000);
    Problem xlProb = generateXLTestCase(5000, cfg, &planted);
    require(planted.feasible, "Planted XL N=5000 solution must be feasible");
    require(xlProb.travel.empty(), "XL N=5000 problem must not allocate O(N^2) matrix");

    Timer tGraph;
    SpatioTemporalGraph graph(xlProb, 48, 2500);
    const double graphSec = tGraph.elapsedSeconds();
    require(!graph.hasDenseCompatibility(), "N=5000 graph must use subquadratic sparse mode");
    require(graphSec < 1.0, "N=5000 SpatioTemporalGraph construction exceeded 1.0s");

    for (int u = 0; u <= 5000; u += 250) {
        require(!graph.outCandidates(u).empty(), "Sparse graph node has empty outCandidates");
        for (int v : graph.outCandidates(u)) {
            require(graph.isCompatible(u, v), "Incompatible arc inserted into outCandidates");
        }
    }

    Timer tInit;
    Solution initSol = buildInitialSolution(xlProb, 42, 1.5, &graph);
    const double initSec = tInit.elapsedSeconds();
    require(initSol.feasible, "Fast initializer + TimeWarp repair failed to find feasible N=5000 tour");
    require(evaluateSolution(xlProb, initSol, true), "Evaluator rejected N=5000 initial tour");
    require(initSec < 1.6, "N=5000 initialization exceeded budget");
    std::cout << "[INFO] XL N=5000 sparse graph built in " << graphSec
              << "s | feasible init cost=" << initSol.travelCost
              << " (planted=" << planted.travelCost << ") in " << initSec << "s\n";
}

}

int main() {
    testDenseVsCoordBitExact();
    testXLGraphAndFastInit5000();
    std::cout << "[PASS] XL SpatioTemporalGraph & Fast Initializer tests passed.\n";
    return 0;
}
