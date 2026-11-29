#include "utils.hpp"
#include "evaluator.hpp"
#include <algorithm>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <random>
#include <sstream>
#include <vector>

Problem generateTestCase(int n, const TestGenConfig &cfg, Solution *outPlantedSol) {
    Problem p(n, false);
    if (n <= 0) return p;

    std::mt19937 rng(cfg.seed);
    std::uniform_int_distribution<int> coordDist(0, std::max(1, cfg.maxCoord));
    std::uniform_int_distribution<int> serviceDist(std::max(0, cfg.minService),
                                                   std::max(cfg.minService, cfg.maxService));
    std::uniform_int_distribution<int> slackDist(0, std::max(0, cfg.windowSlack));
    std::uniform_int_distribution<int> waitDist(0, std::max(0, cfg.maxWaitTime));
    std::uniform_int_distribution<int> pctDist(1, 100);

    std::vector<int> x(static_cast<size_t>(n + 1));
    std::vector<int> y(static_cast<size_t>(n + 1));
    for (int i = 0; i <= n; i++) {
        x[i] = coordDist(rng);
        y[i] = coordDist(rng);
    }

    for (int i = 0; i <= n; i++) {
        for (int j = 0; j <= n; j++) {
            if (i == j) {
                p.travel[static_cast<size_t>(i) * (n + 1) + j] = 0;
            } else {
                const int64_t dx = static_cast<int64_t>(x[j]) - x[i];
                const int64_t dy = static_cast<int64_t>(y[j]) - y[i];
                const int dist = static_cast<int>(std::sqrt(static_cast<double>(dx * dx + dy * dy))) + 1;
                p.travel[static_cast<size_t>(i) * (n + 1) + j] = dist;
            }
        }
    }

    p.customers[0] = Customer(0, 0, 0);
    for (int i = 1; i <= n; i++) {
        p.customers[i].s = serviceDist(rng);
    }

    std::vector<int> plantedRoute;
    plantedRoute.reserve(static_cast<size_t>(n));
    std::vector<bool> visited(static_cast<size_t>(n + 1), false);
    int curr = 0;

    const int topK = std::max(1, cfg.nearestK);
    for (int step = 0; step < n; step++) {
        std::vector<std::pair<int, int>> candidates;
        candidates.reserve(static_cast<size_t>(n - step));
        for (int u = 1; u <= n; u++) {
            if (!visited[u]) {
                candidates.push_back({p.getTravel(curr, u), u});
            }
        }

        const int k = std::min(topK, static_cast<int>(candidates.size()));
        std::partial_sort(candidates.begin(), candidates.begin() + k, candidates.end());
        std::uniform_int_distribution<int> pickDist(0, k - 1);
        const int chosen = candidates[pickDist(rng)].second;

        visited[chosen] = true;
        plantedRoute.push_back(chosen);
        curr = chosen;
    }

    int64_t currentTime = 0;
    int prev = 0;
    for (int u : plantedRoute) {
        const int64_t arrival = currentTime + p.getTravel(prev, u);

        int64_t startService = arrival;
        if (pctDist(rng) <= cfg.waitChancePct) {
            startService = arrival + waitDist(rng);
            p.customers[u].e = static_cast<int>(startService);
        } else {
            const int earlySlack = slackDist(rng);
            p.customers[u].e = static_cast<int>(std::max<int64_t>(0, arrival - earlySlack));
        }

        const int64_t finishService = startService + p.customers[u].s;
        const int lateSlack = slackDist(rng);
        p.customers[u].l = static_cast<int>(finishService + lateSlack);

        currentTime = finishService;
        prev = u;
    }

    if (outPlantedSol != nullptr) {
        *outPlantedSol = Solution(n);
        outPlantedSol->route = std::move(plantedRoute);
        evaluateSolution(p, *outPlantedSol);
    }

    return p;
}

Problem generateXLTestCase(int n, const TestGenConfig &cfg, Solution *outPlantedSol) {
    Problem p(n, true);
    if (n <= 0) return p;

    p.metricMode = cfg.metricMode;
    p.windX = cfg.windX;
    p.windY = cfg.windY;

    std::mt19937 rng(cfg.seed);
    std::uniform_int_distribution<int> coordDist(0, std::max(1, cfg.maxCoord));
    std::uniform_int_distribution<int> serviceDist(std::max(0, cfg.minService),
                                                   std::max(cfg.minService, cfg.maxService));
    std::uniform_int_distribution<int> slackDist(0, std::max(0, cfg.windowSlack));
    std::uniform_int_distribution<int> waitDist(0, std::max(0, cfg.maxWaitTime));
    std::uniform_int_distribution<int> pctDist(1, 100);

    for (int i = 0; i <= n; i++) {
        p.coordX[i] = coordDist(rng);
        p.coordY[i] = coordDist(rng);
    }

    p.customers[0] = Customer(0, 0, 0);
    for (int i = 1; i <= n; i++) {
        p.customers[i].s = serviceDist(rng);
    }
    if (p.metricMode == 1 && n >= 1) {
        p.coordX[n] = p.coordX[0];
        p.coordY[n] = p.coordY[0];
        p.customers[n].s = 0;
    }

    const int routeCustomers = (p.metricMode == 1) ? (n - 1) : n;
    const int gridDim = std::max(4, static_cast<int>(std::sqrt(static_cast<double>(std::max(1, routeCustomers)) / 4.0)));
    const int span = std::max(1, cfg.maxCoord + 1);
    std::vector<std::vector<int>> cells(static_cast<size_t>(gridDim * gridDim));
    for (int u = 1; u <= routeCustomers; u++) {
        const int gx = std::clamp(static_cast<int>((static_cast<int64_t>(p.coordX[u]) * gridDim) / span), 0, gridDim - 1);
        const int gy = std::clamp(static_cast<int>((static_cast<int64_t>(p.coordY[u]) * gridDim) / span), 0, gridDim - 1);
        cells[static_cast<size_t>(gy * gridDim + gx)].push_back(u);
    }

    std::vector<int> plantedRoute;
    plantedRoute.reserve(static_cast<size_t>(n));
    std::vector<uint8_t> visited(static_cast<size_t>(n + 1), 0);
    int curr = 0;
    const int topK = std::max(1, cfg.nearestK);
    std::vector<std::pair<int, int>> candidates;
    candidates.reserve(256);

    for (int step = 0; step < routeCustomers; step++) {
        candidates.clear();
        const int cx = std::clamp(static_cast<int>((static_cast<int64_t>(p.coordX[curr]) * gridDim) / span), 0, gridDim - 1);
        const int cy = std::clamp(static_cast<int>((static_cast<int64_t>(p.coordY[curr]) * gridDim) / span), 0, gridDim - 1);

        for (int rad = 0; rad < gridDim && static_cast<int>(candidates.size()) < topK * 6; rad++) {
            const int y0 = std::max(0, cy - rad);
            const int y1 = std::min(gridDim - 1, cy + rad);
            const int x0 = std::max(0, cx - rad);
            const int x1 = std::min(gridDim - 1, cx + rad);

            for (int gy = y0; gy <= y1; gy++) {
                for (int gx = x0; gx <= x1; gx++) {
                    if (rad > 0 && gy > y0 && gy < y1 && gx > x0 && gx < x1) continue;
                    for (int u : cells[static_cast<size_t>(gy * gridDim + gx)]) {
                        if (!visited[u]) {
                            candidates.push_back({p.getTravel(curr, u), u});
                        }
                    }
                }
            }
        }

        if (candidates.empty()) {
            for (int u = 1; u <= routeCustomers; u++) {
                if (!visited[u]) candidates.push_back({p.getTravel(curr, u), u});
            }
        }

        const int k = std::min(topK, static_cast<int>(candidates.size()));
        std::partial_sort(candidates.begin(), candidates.begin() + k, candidates.end());
        std::uniform_int_distribution<int> pickDist(0, k - 1);
        const int chosen = candidates[pickDist(rng)].second;

        visited[chosen] = 1;
        plantedRoute.push_back(chosen);
        curr = chosen;
    }

    if (p.metricMode == 1 && n >= 1) {
        plantedRoute.push_back(n);
    }

    int64_t currentTime = 0;
    int prev = 0;
    int maxL = 0;
    for (int u : plantedRoute) {
        const int64_t arrival = currentTime + p.getTravel(prev, u);
        if (p.metricMode == 1 && u == n) {
            p.customers[u].e = 0;
            p.customers[u].l = static_cast<int>(arrival + cfg.windowSlack * 2 + 500);
            currentTime = arrival;
            maxL = std::max(maxL, p.customers[u].l);
            prev = u;
            continue;
        }

        int64_t startService = arrival;
        if (pctDist(rng) <= cfg.waitChancePct) {
            startService = arrival + waitDist(rng);
            p.customers[u].e = static_cast<int>(startService);
        } else {
            const int earlySlack = slackDist(rng);
            p.customers[u].e = static_cast<int>(std::max<int64_t>(0, arrival - earlySlack));
        }

        const int64_t finishService = startService + p.customers[u].s;
        const int lateSlack = slackDist(rng);
        p.customers[u].l = static_cast<int>(finishService + lateSlack);
        maxL = std::max(maxL, p.customers[u].l);

        currentTime = finishService;
        prev = u;
    }
    p.sinkBigM = std::max(10000000, maxL + 1000000);

    if (outPlantedSol != nullptr) {
        *outPlantedSol = Solution(n);
        outPlantedSol->route = std::move(plantedRoute);
        evaluateSolution(p, *outPlantedSol);
    }

    return p;
}

bool saveProblemToFile(const Problem &problem, const std::string &filename) {
    if (problem.coordMode) {
        return saveXLProblemToFile(problem, filename);
    }
    std::ofstream out(filename);
    if (!out.is_open()) return false;

    out << problem.n << "\n";
    for (int i = 1; i <= problem.n; i++) {
        out << problem.customers[i].e << " "
            << problem.customers[i].l << " "
            << problem.customers[i].s << "\n";
    }

    for (int i = 0; i <= problem.n; i++) {
        for (int j = 0; j <= problem.n; j++) {
            out << problem.getTravel(i, j) << (j < problem.n ? " " : "");
        }
        out << "\n";
    }

    return out.good();
}

bool saveXLProblemToFile(const Problem &problem, const std::string &filename) {
    std::ofstream out(filename);
    if (!out.is_open()) return false;

    out << "XL_COORD_TW_V1 " << problem.n << " " << problem.metricMode << " "
        << problem.windX << " " << problem.windY << "\n";
    for (int i = 0; i <= problem.n; i++) {
        const int cx = problem.coordMode ? problem.coordX[i] : 0;
        const int cy = problem.coordMode ? problem.coordY[i] : 0;
        out << cx << " " << cy << " "
            << problem.customers[i].e << " "
            << problem.customers[i].l << " "
            << problem.customers[i].s << "\n";
    }
    return out.good();
}

bool generateDataset(const std::string &outputDir) {
    std::filesystem::create_directories(outputDir);

    std::ofstream refOut(outputDir + "/reference_costs.csv");
    if (!refOut.is_open()) return false;
    refOut << "filename,n,type,window_slack,seed,planted_travel_cost,planted_completion_time\n";

    auto formatIndex = [](int idx) {
        std::ostringstream oss;
        oss << std::setw(2) << std::setfill('0') << idx;
        return oss.str();
    };

    int totalFiles = 0;

    const std::vector<int> smallSizes = {10, 20, 50};
    for (int n : smallSizes) {
        for (int idx = 1; idx <= 10; idx++) {
            TestGenConfig cfg;
            cfg.seed = static_cast<uint32_t>(1000 * n + idx);
            if (idx <= 3) {
                cfg.windowSlack = 50;
                cfg.waitChancePct = 30;
            } else if (idx <= 7) {
                cfg.windowSlack = 250;
                cfg.waitChancePct = 20;
            } else {
                cfg.windowSlack = 1000;
                cfg.waitChancePct = 10;
            }

            const std::string fname = "n" + std::to_string(n) + "_" + formatIndex(idx) + ".inp";
            const std::string fullPath = outputDir + "/" + fname;

            Solution planted(n);
            Problem p = generateTestCase(n, cfg, &planted);
            if (!saveProblemToFile(p, fullPath)) return false;

            refOut << fname << "," << n << ",small," << cfg.windowSlack << ","
                   << cfg.seed << "," << planted.travelCost << "," << planted.completionTime << "\n";
            totalFiles++;
        }
    }

    struct Profile {
        std::string name;
        int slack;
        int waitPct;
        uint32_t seedOffset;
    };
    const std::vector<Profile> profiles = {
        {"tight", 60,   25, 100},
        {"med",   350,  20, 200},
        {"wide",  2000, 10, 300}
    };
    const std::vector<int> largeSizes = {200, 500, 1000};

    for (int n : largeSizes) {
        for (const auto &prof : profiles) {
            for (int idx = 1; idx <= 5; idx++) {
                TestGenConfig cfg;
                cfg.seed = static_cast<uint32_t>(n * 1000 + prof.seedOffset + idx);
                cfg.windowSlack = prof.slack;
                cfg.waitChancePct = prof.waitPct;

                const std::string fname = "n" + std::to_string(n) + "_" + prof.name + "_" + formatIndex(idx) + ".inp";
                const std::string fullPath = outputDir + "/" + fname;

                Solution planted(n);
                Problem p = generateTestCase(n, cfg, &planted);
                if (!saveProblemToFile(p, fullPath)) return false;

                refOut << fname << "," << n << "," << prof.name << "," << cfg.windowSlack << ","
                       << cfg.seed << "," << planted.travelCost << "," << planted.completionTime << "\n";
                totalFiles++;
            }
        }
    }

    std::cout << "[Dataset] Generated " << totalFiles << " testcases in '" << outputDir
              << "' (reference saved to " << outputDir << "/reference_costs.csv)\n";
    return true;
}
