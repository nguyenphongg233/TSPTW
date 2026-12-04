#include "alns.hpp"
#include "evaluator.hpp"
#include "heuristic.hpp"
#include "problem.hpp"
#include "solution.hpp"
#include "telemetry.hpp"
#include "utils.hpp"
#include <algorithm>
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace {

volatile std::sig_atomic_t gStopRequested = 0;

void handleTerminationSignal(int) {
    gStopRequested = 1;
}

bool parseStrictInt(const std::string &text, int &outVal) {
    if (text.empty()) return false;
    char *endPtr = nullptr;
    const long parsed = std::strtol(text.c_str(), &endPtr, 10);
    if (endPtr == nullptr || *endPtr != '\0') return false;
    outVal = static_cast<int>(parsed);
    return true;
}

bool parseStrictDouble(const std::string &text, double &outVal) {
    if (text.empty()) return false;
    char *endPtr = nullptr;
    const double parsed = std::strtod(text.c_str(), &endPtr);
    if (endPtr == nullptr || *endPtr != '\0') return false;
    outVal = parsed;
    return true;
}

}

Solution solveInstance(const Problem &problem,
                       const std::string &solverName = "heuristic",
                       const std::string &logPath = "",
                       double customTimeLimit = -1.0,
                       const SolverConfig &baseCfg = SolverConfig{},
                       TelemetrySink *telemetry = nullptr,
                       const volatile std::sig_atomic_t *stopFlag = nullptr) {
    if (solverName == "heuristic") {
        const double initLimit = (customTimeLimit > 0.0) ? customTimeLimit : 2.0;
        Timer timer;
        TelemetrySink *activeTelemetry = (telemetry != nullptr && telemetry->isEnabled()) ? telemetry : nullptr;
        if (activeTelemetry != nullptr) {
            activeTelemetry->emitInit("heuristic", problem.n, baseCfg.seed, initLimit, {}, {}, baseCfg);
        }
        SpatioTemporalGraph graph(problem);
        Solution sol = buildInitialSolution(problem, baseCfg.seed, initLimit, &graph);
        if (activeTelemetry != nullptr) {
            if (sol.feasible) {
                evaluateSolution(problem, sol, true);
            }
            const double elapsedMs = timer.elapsedSeconds() * 1000.0;
            BestSolutionSnapshot snap;
            bool hasBest = false;
            if (sol.feasible) {
                int64_t totalServiceTime = 0;
                for (int i = 1; i <= problem.n; i++) {
                    totalServiceTime += problem.customers[i].s;
                }
                const int64_t waitingTime = sol.completionTime - sol.travelCost - totalServiceTime;
                snap = activeTelemetry->emitBestSolution(0, elapsedMs, sol, waitingTime, "initial_heuristic", "", "");
                hasBest = true;
            }
            const std::string status = (stopFlag != nullptr && *stopFlag != 0)
                ? "cancelled"
                : (sol.feasible ? "completed" : "infeasible");
            activeTelemetry->emitSummary(status,
                                         0,
                                         elapsedMs,
                                         sol.feasible ? elapsedMs : 0.0,
                                         0,
                                         sol.feasible,
                                         0,
                                         0,
                                         0,
                                         {},
                                         {},
                                         hasBest ? &snap : nullptr);
        }
        return sol;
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
    return solveALNS(problem, cfg, logPath, telemetry, stopFlag);
}

void benchmarkSingleThread(const std::string &mode = "all",
                           const std::string &solverName = "heuristic",
                           double customTimeLimit = -1.0,
                           const SolverConfig &baseCfg = SolverConfig{},
                           const std::string &customCsvTag = "") {
    const std::string inDir = "data/input/";
    const std::string outDir = "results/routes_" + solverName + "/";
    const std::string resDir = "results/";
    const std::string logDir = "results/logs/";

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
    TelemetryConfig telemetryCfg;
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
        } else if (a == "--stream-json") {
            telemetryCfg.streamStdout = true;
        } else if (a == "--trace-jsonl") {
            if (i + 1 >= argc) {
                std::cerr << "Error: Missing path argument for --trace-jsonl\n";
                return 1;
            }
            telemetryCfg.tracePath = argv[++i];
        } else if (a == "--telemetry-ms") {
            if (i + 1 >= argc) {
                std::cerr << "Error: Missing integer argument for --telemetry-ms\n";
                return 1;
            }
            int parsedMs = 0;
            if (!parseStrictInt(argv[++i], parsedMs)) {
                std::cerr << "Error: Invalid integer for --telemetry-ms\n";
                return 1;
            }
            telemetryCfg.intervalMs = std::clamp(parsedMs, 20, 5000);
        } else if (a == "--no-ls") {
            baseCfg.useLocalSearch = false;
        } else if (a == "--no-adaptive") {
            baseCfg.useAdaptiveWeights = false;
        } else if (a == "--no-random") {
            baseCfg.enableRandomRemoval = false;
        } else if (a == "--no-segment") {
            baseCfg.enableSegmentRemoval = false;
        } else if (a == "--no-related") {
            baseCfg.enableRelatedRemoval = false;
        } else if (a == "--no-elite-edge") {
            baseCfg.enableEliteEdgeRemoval = false;
        } else if (a == "--no-elite") {
            baseCfg.useElitePool = false;
            baseCfg.enableEliteEdgeRemoval = false;
        } else if (a == "--no-greedy") {
            baseCfg.enableGreedyInsertion = false;
        } else if (a == "--no-regret2") {
            baseCfg.enableTwoRegret = false;
        } else if (a == "--no-regret3") {
            baseCfg.enableThreeRegret = false;
        } else if (a == "--no-twpx") {
            baseCfg.enablePartitionCrossover = false;
        } else if (a == "--elite-pool-size" && i + 1 < argc) {
            int val = 0;
            if (!parseStrictInt(argv[++i], val)) {
                std::cerr << "Error: Invalid integer for --elite-pool-size\n";
                return 1;
            }
            baseCfg.elitePoolSize = std::clamp(val, 1, 200);
        } else if (a == "--candidate-k" && i + 1 < argc) {
            int val = 0;
            if (!parseStrictInt(argv[++i], val)) {
                std::cerr << "Error: Invalid integer for --candidate-k\n";
                return 1;
            }
            baseCfg.candidateListSize = std::clamp(val, 4, 128);
        } else if (a == "--initial-temp" && i + 1 < argc) {
            double val = 0.0;
            if (!parseStrictDouble(argv[++i], val)) {
                std::cerr << "Error: Invalid number for --initial-temp\n";
                return 1;
            }
            baseCfg.initialTemp = std::clamp(val, 1.0, 100000.0);
        } else if (a == "--cooling-rate" && i + 1 < argc) {
            double val = 0.0;
            if (!parseStrictDouble(argv[++i], val)) {
                std::cerr << "Error: Invalid number for --cooling-rate\n";
                return 1;
            }
            baseCfg.coolingRate = std::clamp(val, 0.9, 0.99999);
        } else if (a == "--min-destroy" && i + 1 < argc) {
            double val = 0.0;
            if (!parseStrictDouble(argv[++i], val)) {
                std::cerr << "Error: Invalid number for --min-destroy\n";
                return 1;
            }
            baseCfg.minDestroyRatio = std::clamp(val, 0.01, 0.5);
        } else if (a == "--max-destroy" && i + 1 < argc) {
            double val = 0.0;
            if (!parseStrictDouble(argv[++i], val)) {
                std::cerr << "Error: Invalid number for --max-destroy\n";
                return 1;
            }
            baseCfg.maxDestroyRatio = std::clamp(val, 0.02, 0.6);
        } else if (a == "--elite-restart-prob" && i + 1 < argc) {
            double val = 0.0;
            if (!parseStrictDouble(argv[++i], val)) {
                std::cerr << "Error: Invalid number for --elite-restart-prob\n";
                return 1;
            }
            baseCfg.eliteRestartProb = std::clamp(val, 0.0, 1.0);
        } else {
            args.push_back(a);
        }
    }

    if (baseCfg.minDestroyRatio > baseCfg.maxDestroyRatio) {
        baseCfg.minDestroyRatio = baseCfg.maxDestroyRatio;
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
                  << "  2. Run benchmark (1T):  " << argv[0] << " --bench [all|small|big] [heuristic|alns] [-t <sec>] [--seed <u32>]\n"
                  << "  3. Solve instance (1T): " << argv[0] << " <input.inp> [output.out] [heuristic|alns] [-t <sec>] [--log <file.log>] [--seed <u32>]\n";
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
        } else if (!telemetryCfg.streamStdout && telemetryCfg.tracePath.empty()) {
            std::filesystem::create_directories("results/logs");
            singleLog = "results/logs/last_run.log";
        }
    }

    gStopRequested = 0;
    std::signal(SIGINT, handleTerminationSignal);
    std::signal(SIGTERM, handleTerminationSignal);

    TelemetrySink telemetrySink(telemetryCfg);
    TelemetrySink *sinkPtr = telemetrySink.isEnabled() ? &telemetrySink : nullptr;

    Solution sol = solveInstance(problem, solverName, singleLog, customTimeLimit, baseCfg, sinkPtr, &gStopRequested);

    if (!telemetryCfg.streamStdout) {
        sol.debug();
    }

    if (!outputFile.empty()) {
        std::ofstream outFile(outputFile);
        if (!outFile.is_open()) {
            std::cerr << "Error: Cannot open output file '" << outputFile << "'\n";
            return 1;
        }
        sol.print(outFile);
    } else if (!telemetryCfg.streamStdout) {
        sol.print(std::cout);
    }

    return 0;
}
