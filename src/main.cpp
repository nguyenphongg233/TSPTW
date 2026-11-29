#include "alns.hpp"
#include "evaluator.hpp"
#include "heuristic.hpp"
#include "problem.hpp"
#include "solution.hpp"
#include "utils.hpp"
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

Solution solveInstance(const Problem &problem,
                       const std::string &solverName = "heuristic",
                       const std::string &logPath = "",
                       double customTimeLimit = -1.0,
                       const SolverConfig &baseCfg = SolverConfig{}) {
    if (solverName == "heuristic") {
        const double initLimit = (customTimeLimit > 0.0) ? customTimeLimit : 2.0;
        SpatioTemporalGraph graph(problem);
        return buildInitialSolution(problem, baseCfg.seed, initLimit, &graph);
    }
    SolverConfig cfg = baseCfg;
    if (customTimeLimit > 0.0) {
        cfg.timeLimitSec = customTimeLimit;
    } else if (problem.n <= 50) {
        cfg.timeLimitSec = 0.5;
    } else if (problem.n <= 200) {
        cfg.timeLimitSec = 2.0;
    } else {
        cfg.timeLimitSec = 5.0;
    }
    return solveALNS(problem, cfg, logPath);
}

bool generateXLDataset(const std::string &outputDir) {
    std::filesystem::create_directories(outputDir);
    std::ofstream refOut(outputDir + "/xl_reference_costs.csv");
    if (!refOut.is_open()) return false;
    refOut << "filename,n,type,window_slack,seed,planted_travel_cost,planted_completion_time\n";

    struct Profile {
        std::string name;
        int slackScale;
        int waitPct;
        uint32_t seedOffset;
    };
    const std::vector<Profile> profiles = {
        {"tight", 2,  25, 100},
        {"med",   8,  20, 200},
        {"wide",  35, 10, 300}
    };
    const std::vector<int> xlSizes = {1000, 2500, 5000, 10000, 20000};

    int count = 0;
    for (int n : xlSizes) {
        const int maxCoord = static_cast<int>(std::sqrt(static_cast<double>(n) / 1000.0) * 1000.0);
        const int avgHop = std::max(25, static_cast<int>(maxCoord / std::sqrt(static_cast<double>(n)) * 1.4));
        for (const auto &prof : profiles) {
            for (int idx = 1; idx <= 3; idx++) {
                TestGenConfig cfg;
                cfg.seed = static_cast<uint32_t>(n * 100 + prof.seedOffset + idx);
                cfg.maxCoord = maxCoord;
                cfg.windowSlack = avgHop * prof.slackScale;
                cfg.waitChancePct = prof.waitPct;
                cfg.metricMode = 0;

                std::ostringstream idOss;
                idOss << std::setw(2) << std::setfill('0') << idx;
                const std::string fname = "xl_n" + std::to_string(n) + "_" + prof.name + "_" + idOss.str() + ".inp";
                const std::string fullPath = outputDir + "/" + fname;

                Solution planted(n);
                Problem p = generateXLTestCase(n, cfg, &planted);
                if (!saveXLProblemToFile(p, fullPath)) return false;

                refOut << fname << "," << n << "," << prof.name << "," << cfg.windowSlack << ","
                       << cfg.seed << "," << planted.travelCost << "," << planted.completionTime << "\n";
                count++;
            }
        }
    }
    std::cout << "[XL-Dataset] Generated " << count << " single-thread XL-TSPTW instances in '" << outputDir << "'\n";
    return true;
}

void benchmarkSingleThread(const std::string &mode = "all",
                           const std::string &solverName = "heuristic",
                           double customTimeLimit = -1.0,
                           const SolverConfig &baseCfg = SolverConfig{},
                           const std::string &customCsvTag = "") {
    const std::string inDir = "data/input/";
    const std::string outDir = "results/xl_v2/routes_" + solverName + "/";
    const std::string resDir = "results/xl_v2/";
    const std::string logDir = "results/xl_v2/logs/";

    std::filesystem::create_directories(outDir);
    std::filesystem::create_directories(resDir);
    if (solverName == "alns") {
        std::filesystem::create_directories(logDir);
    }

    const std::vector<int> nC = {10, 20, 50};
    const std::vector<std::string> nT = {"01", "02", "03", "04", "05", "06", "07", "08", "09", "10"};
    const std::vector<int> bnC = {200, 500, 1000};
    const std::vector<std::string> type = {"tight", "med", "wide"};
    const std::vector<std::string> bnT = {"01", "02", "03", "04", "05"};

    struct BenchCase {
        std::string name;
        std::string group;
    };
    std::vector<BenchCase> cases;

    if (mode == "all" || mode == "small") {
        for (int n : nC) {
            for (const auto &id : nT) {
                cases.push_back({"n" + std::to_string(n) + "_" + id, "small"});
            }
        }
    }
    if (mode == "all" || mode == "big") {
        for (int n : bnC) {
            for (const auto &tp : type) {
                for (const auto &id : bnT) {
                    cases.push_back({"n" + std::to_string(n) + "_" + tp + "_" + id, tp});
                }
            }
        }
    }

    std::cout << "[Benchmark] Solver: " << solverName
              << " | Mode: " << mode
              << " | Execution: Strictly Single-Thread (1 Core)";
    if (customTimeLimit > 0.0) {
        std::cout << " | TimeLimit: " << customTimeLimit << "s";
    }
    std::cout << "\n";
    std::cout << std::left
              << std::setw(22) << "Instance"
              << std::setw(8)  << "N"
              << std::setw(10) << "Group"
              << std::setw(10) << "Feasible"
              << std::setw(14) << "TravelCost"
              << std::setw(16) << "CompletionTime"
              << std::setw(12) << "Time(s)" << "\n";
    std::cout << std::string(92, '-') << "\n";

    const std::string csvName = customCsvTag.empty()
        ? (solverName + "_v2_benchmark_results.csv")
        : (customCsvTag + "_benchmark_results.csv");
    const std::string csvPath = resDir + csvName;
    std::ofstream csvOut(csvPath);
    csvOut << "instance,n,group,feasible,travel_cost,completion_time,runtime_sec\n";

    int totalCases = 0;
    int feasibleCases = 0;
    int64_t sumFeasibleCost = 0;
    Timer wallTimer;

    for (const auto &tc : cases) {
        const std::string inPath = inDir + tc.name + ".inp";
        const std::string outPath = outDir + tc.name + ".out";

        Problem problem;
        if (!problem.loadFromFile(inPath)) {
            std::cerr << "[Skip] Cannot load " << inPath << "\n";
            continue;
        }

        Timer timer;
        const std::string logPath = (solverName == "alns") ? (logDir + tc.name + ".log") : "";
        Solution sol = solveInstance(problem, solverName, logPath, customTimeLimit, baseCfg);
        const double elapsed = timer.elapsedSeconds();

        evaluateSolution(problem, sol, true);

        if (sol.feasible) {
            std::ofstream outFile(outPath);
            if (outFile.is_open()) {
                sol.print(outFile);
            }
            feasibleCases++;
            sumFeasibleCost += sol.travelCost;
        }
        totalCases++;

        csvOut << tc.name << ","
               << problem.n << ","
               << tc.group << ","
               << (sol.feasible ? 1 : 0) << ","
               << sol.travelCost << ","
               << sol.completionTime << ","
               << std::fixed << std::setprecision(6) << elapsed << "\n";

        std::cout << std::left
                  << std::setw(22) << tc.name
                  << std::setw(8)  << problem.n
                  << std::setw(10) << tc.group
                  << std::setw(10) << (sol.feasible ? "YES" : "NO")
                  << std::setw(14) << (sol.feasible ? std::to_string(sol.travelCost) : "-")
                  << std::setw(16) << (sol.feasible ? std::to_string(sol.completionTime) : "-")
                  << std::fixed << std::setprecision(4) << std::setw(12) << elapsed << "\n";
    }

    const double wallElapsed = wallTimer.elapsedSeconds();
    std::cout << std::string(92, '-') << "\n";
    std::cout << "[Summary] Feasible: " << feasibleCases << "/" << totalCases
              << " | Avg Feasible Cost: " << (feasibleCases > 0 ? sumFeasibleCost / feasibleCases : 0)
              << " | Single-Core Time: " << std::fixed << std::setprecision(4) << wallElapsed << "s\n";
    std::cout << "[Saved]   Routes  -> '" << outDir << "'\n";
    std::cout << "[Saved]   CSV     -> '" << csvPath << "'\n";
}

int main(int argc, char *argv[]) {
    double customTimeLimit = -1.0;
    std::string customLogPath;
    std::string customCsvTag;
    SolverConfig baseCfg;
    std::vector<std::string> args;

    for (int i = 1; i < argc; i++) {
        const std::string a = argv[i];
        if ((a == "-t" || a == "--time") && i + 1 < argc) {
            customTimeLimit = std::stod(argv[++i]);
        } else if ((a == "-j" || a == "--threads") && i + 1 < argc) {
            ++i;
        } else if (a == "--log" && i + 1 < argc) {
            customLogPath = argv[++i];
        } else if (a == "--tag" && i + 1 < argc) {
            customCsvTag = argv[++i];
        } else if (a == "--seed" && i + 1 < argc) {
            baseCfg.seed = static_cast<uint32_t>(std::stoul(argv[++i]));
        } else if (a == "--no-ls") {
            baseCfg.useLocalSearch = false;
        } else if (a == "--no-adaptive") {
            baseCfg.useAdaptiveWeights = false;
        } else if (a == "--no-random") {
            baseCfg.enableRandomRemoval = false;
        } else if (a == "--no-worst") {
            baseCfg.enableWorstRemoval = false;
        } else if (a == "--with-worst") {
            baseCfg.enableWorstRemoval = true;
        } else if (a == "--no-segment") {
            baseCfg.enableSegmentRemoval = false;
        } else if (a == "--no-related") {
            baseCfg.enableRelatedRemoval = false;
        } else if (a == "--no-elite-edge") {
            baseCfg.enableEliteEdgeRemoval = false;
        } else if (a == "--no-elite") {
            baseCfg.useElitePool = false;
            baseCfg.enableEliteEdgeRemoval = false;
        } else if (a == "--no-waiting") {
            baseCfg.enableWaitingRemoval = false;
        } else if (a == "--with-waiting") {
            baseCfg.enableWaitingRemoval = true;
        } else if (a == "--no-corridor") {
            baseCfg.enableCorridorRemoval = false;
        } else if (a == "--no-greedy") {
            baseCfg.enableGreedyInsertion = false;
        } else if (a == "--no-regret2") {
            baseCfg.enableTwoRegret = false;
        } else if (a == "--no-regret3") {
            baseCfg.enableThreeRegret = false;
        } else if (a == "--no-tw") {
            baseCfg.enableTimeWarp = false;
        } else if (a == "--no-twpx") {
            baseCfg.enablePartitionCrossover = false;
        } else if (a == "--no-edgeq") {
            baseCfg.enableEdgeQ = false;
        } else {
            args.push_back(a);
        }
    }

    if (!args.empty() && args[0] == "--gen") {
        const std::string outDir = (args.size() >= 2) ? args[1] : "data/input";
        Timer timer;
        if (!generateDataset(outDir)) {
            std::cerr << "Error: Failed to generate dataset in " << outDir << "\n";
            return 1;
        }
        std::cout << "[Dataset] Done in " << timer.elapsedSeconds() << "s\n";
        return 0;
    }

    if (!args.empty() && args[0] == "--gen-xl") {
        const std::string outDir = (args.size() >= 2) ? args[1] : "data/xl_inp";
        Timer timer;
        if (!generateXLDataset(outDir)) {
            std::cerr << "Error: Failed to generate XL dataset in " << outDir << "\n";
            return 1;
        }
        std::cout << "[XL-Dataset] Done in " << timer.elapsedSeconds() << "s\n";
        return 0;
    }

    if (!args.empty() && args[0] == "--bench") {
        const std::string mode = (args.size() >= 2) ? args[1] : "all";
        const std::string solverName = (args.size() >= 3) ? args[2] : "heuristic";
        if (args.size() >= 4 && customTimeLimit < 0.0) {
            customTimeLimit = std::stod(args[3]);
        }
        benchmarkSingleThread(mode, solverName, customTimeLimit, baseCfg, customCsvTag);
        return 0;
    }

    if (args.empty()) {
        std::cerr << "Usage:\n"
                  << "  1. Generate dataset:    " << argv[0] << " --gen [output_dir]\n"
                  << "  2. Generate XL dataset: " << argv[0] << " --gen-xl [output_dir]\n"
                  << "  3. Run benchmark (1T):  " << argv[0] << " --bench [all|small|big] [heuristic|alns] [-t <sec>] [--seed <u32>]\n"
                  << "  4. Solve instance (1T): " << argv[0] << " <input.inp> [output.out] [heuristic|alns] [-t <sec>] [--log <file.log>] [--seed <u32>]\n";
        return 1;
    }

    const std::string inputFile = args[0];
    const std::string outputFile = (args.size() >= 2 && args[1] != "heuristic" && args[1] != "alns") ? args[1] : "";
    std::string solverName = "heuristic";
    for (size_t i = 1; i < args.size(); i++) {
        if (args[i] == "heuristic" || args[i] == "alns") {
            solverName = args[i];
        }
    }

    Timer timer;
    Problem problem;
    if (!problem.loadFromFile(inputFile)) {
        std::cerr << "Error: Cannot load input file '" << inputFile << "'\n";
        return 1;
    }
    std::cerr << "[Info] Loaded N = " << problem.n << " from '" << inputFile
              << "' in " << timer.elapsedSeconds() << "s\n";

    std::string singleLog;
    if (solverName == "alns") {
        if (!customLogPath.empty()) {
            auto parentDir = std::filesystem::path(customLogPath).parent_path();
            if (!parentDir.empty()) {
                std::filesystem::create_directories(parentDir);
            }
            singleLog = customLogPath;
        } else {
            std::filesystem::create_directories("results/xl_v2/logs");
            singleLog = "results/xl_v2/logs/last_run.log";
        }
    }
    Solution sol = solveInstance(problem, solverName, singleLog, customTimeLimit, baseCfg);
    sol.debug();

    if (!outputFile.empty()) {
        std::ofstream outFile(outputFile);
        if (!outFile.is_open()) {
            std::cerr << "Error: Cannot open output file '" << outputFile << "'\n";
            return 1;
        }
        sol.print(outFile);
    } else {
        sol.print(std::cout);
    }

    return 0;
}
