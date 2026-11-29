#include "spatio_temporal_graph.hpp"
#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>
#include <utility>

SpatioTemporalGraph::SpatioTemporalGraph(const Problem &prob, int candidateK, int denseLimit)
    : prob_(prob),
      candidateK_(std::max(12, candidateK)),
      useDenseCompat_(prob.n <= denseLimit),
      tightE_(static_cast<size_t>(prob.n + 1), 0),
      tightL_(static_cast<size_t>(prob.n + 1), 0),
      outCandidates_(static_cast<size_t>(prob.n + 1)),
      inCandidates_(static_cast<size_t>(prob.n + 1)),
      outScores_(static_cast<size_t>(prob.n + 1)),
      urgentOrder_(static_cast<size_t>(prob.n)) {
    for (int u = 1; u <= prob_.n; u++) {
        tightE_[u] = prob_.customers[u].e;
        tightL_[u] = prob_.customers[u].l;
    }

    if (useDenseCompat_) {
        buildDenseExact();
    } else {
        buildSparseSubquadratic();
    }

    std::iota(urgentOrder_.begin(), urgentOrder_.end(), 1);
    std::sort(urgentOrder_.begin(), urgentOrder_.end(), [&](int a, int b) {
        const int64_t capA = tightL_[a] - prob_.customers[a].s;
        const int64_t capB = tightL_[b] - prob_.customers[b].s;
        if (capA != capB) return capA < capB;
        return tightE_[a] < tightE_[b];
    });

    for (int u = 0; u <= prob_.n; u++) {
        outScores_[u].assign(outCandidates_[u].size(), 0.0f);
    }
}

void SpatioTemporalGraph::buildDenseExact() {
    const int n = prob_.n;
    const int stride = n + 1;
    compatible_.assign(static_cast<size_t>(stride) * stride, 1);

    bool nonNegative = true;
    for (int u = 1; u <= n; u++) {
        if (prob_.customers[u].s < 0) nonNegative = false;
    }

    for (int u = 0; u <= n; u++) {
        compatible_[static_cast<size_t>(u) * stride + u] = 0;
        const int64_t leaveU = (u == 0) ? 0 : (tightE_[u] + prob_.customers[u].s);
        for (int v = 1; v <= n; v++) {
            if (u == v) continue;
            const int d = prob_.getTravel(u, v);
            if (d < 0) nonNegative = false;
            const int64_t finV = std::max<int64_t>(leaveU + d, tightE_[v]) + prob_.customers[v].s;
            if (finV > tightL_[v]) {
                compatible_[static_cast<size_t>(u) * stride + v] = 0;
            }
        }
    }

    if (nonNegative && n > 1) {
        for (int pass = 0; pass < 3; pass++) {
            bool changed = false;

            for (int v = 1; v <= n; v++) {
                int64_t minArr = std::numeric_limits<int64_t>::max();
                for (int u = 0; u <= n; u++) {
                    if (u == v || !isCompatible(u, v)) continue;
                    const int64_t leaveU = (u == 0) ? 0 : (tightE_[u] + prob_.customers[u].s);
                    minArr = std::min(minArr, leaveU + prob_.getTravel(u, v));
                }
                if (minArr < std::numeric_limits<int64_t>::max() &&
                    minArr > tightE_[v] &&
                    minArr + prob_.customers[v].s <= tightL_[v]) {
                    tightE_[v] = minArr;
                    changed = true;
                }
            }

            int64_t max1MinFin = -1;
            int64_t max2MinFin = -1;
            int max1Node = -1;
            for (int w = 1; w <= n; w++) {
                const int64_t minFinW = tightE_[w] + prob_.customers[w].s;
                if (minFinW > max1MinFin) {
                    max2MinFin = max1MinFin;
                    max1MinFin = minFinW;
                    max1Node = w;
                } else if (minFinW > max2MinFin) {
                    max2MinFin = minFinW;
                }
            }

            for (int u = 1; u <= n; u++) {
                const int64_t otherMaxMinFin = (u == max1Node) ? max2MinFin : max1MinFin;
                if (otherMaxMinFin <= tightL_[u] - prob_.customers[u].s) continue;

                int64_t maxAllowedFinishU = -1;
                for (int q = 1; q <= n; q++) {
                    if (q == u || !isCompatible(u, q)) continue;
                    const int64_t latestLeave = tightL_[q] - prob_.customers[q].s - prob_.getTravel(u, q);
                    maxAllowedFinishU = std::max(maxAllowedFinishU, latestLeave);
                }
                if (maxAllowedFinishU >= tightE_[u] + prob_.customers[u].s && maxAllowedFinishU < tightL_[u]) {
                    tightL_[u] = maxAllowedFinishU;
                    changed = true;
                }
            }

            if (!changed) break;

            for (int u = 0; u <= n; u++) {
                const int64_t leaveU = (u == 0) ? 0 : (tightE_[u] + prob_.customers[u].s);
                for (int v = 1; v <= n; v++) {
                    if (u == v || !isCompatible(u, v)) continue;
                    const int64_t finV = std::max<int64_t>(leaveU + prob_.getTravel(u, v), tightE_[v])
                                       + prob_.customers[v].s;
                    if (finV > tightL_[v]) {
                        compatible_[static_cast<size_t>(u) * stride + v] = 0;
                    }
                }
            }
        }
    }

    if (n <= 0) return;

    const int kDist = std::min(n, (candidateK_ * 3) / 4);
    const int kTemp = std::min(n, candidateK_ - kDist + 8);
    std::vector<std::pair<int64_t, int>> byDist;
    std::vector<std::pair<int64_t, int>> byTemp;
    std::vector<int> seenStamp(static_cast<size_t>(n + 1), 0);
    int stamp = 1;

    byDist.reserve(static_cast<size_t>(n + 1));
    byTemp.reserve(static_cast<size_t>(n + 1));

    for (int u = 0; u <= n; u++) {
        byDist.clear();
        byTemp.clear();
        const int64_t leaveU = (u == 0) ? 0 : (tightE_[u] + prob_.customers[u].s);

        for (int v = 1; v <= n; v++) {
            if (u == v || !isCompatible(u, v)) continue;
            const int d = prob_.getTravel(u, v);
            const int64_t minWait = std::max<int64_t>(0, tightE_[v] - (leaveU + d));
            const int64_t slackGap = std::max<int64_t>(0, (tightL_[v] - prob_.customers[v].s) - (leaveU + d));
            byDist.push_back({d, v});
            byTemp.push_back({static_cast<int64_t>(d) * 4 + minWait + slackGap / 8, v});
        }

        const int m1 = std::min(kDist, static_cast<int>(byDist.size()));
        if (m1 < static_cast<int>(byDist.size())) {
            std::partial_sort(byDist.begin(), byDist.begin() + m1, byDist.end());
        } else {
            std::sort(byDist.begin(), byDist.end());
        }

        const int m2 = std::min(kTemp, static_cast<int>(byTemp.size()));
        if (m2 < static_cast<int>(byTemp.size())) {
            std::partial_sort(byTemp.begin(), byTemp.begin() + m2, byTemp.end());
        } else {
            std::sort(byTemp.begin(), byTemp.end());
        }

        stamp++;
        outCandidates_[u].reserve(static_cast<size_t>(std::min(n, candidateK_)));
        for (int i = 0; i < m1 && static_cast<int>(outCandidates_[u].size()) < candidateK_; i++) {
            const int v = byDist[i].second;
            if (seenStamp[v] != stamp) {
                seenStamp[v] = stamp;
                outCandidates_[u].push_back(v);
            }
        }
        for (int i = 0; i < m2 && static_cast<int>(outCandidates_[u].size()) < candidateK_; i++) {
            const int v = byTemp[i].second;
            if (seenStamp[v] != stamp) {
                seenStamp[v] = stamp;
                outCandidates_[u].push_back(v);
            }
        }
    }

    for (int v = 1; v <= n; v++) {
        byDist.clear();
        byTemp.clear();
        const int64_t maxStartV = tightL_[v] - prob_.customers[v].s;

        for (int u = 0; u <= n; u++) {
            if (u == v || !isCompatible(u, v)) continue;
            const int d = prob_.getTravel(u, v);
            const int64_t leaveU = (u == 0) ? 0 : (tightE_[u] + prob_.customers[u].s);
            const int64_t gap = std::max<int64_t>(0, maxStartV - (leaveU + d));
            byDist.push_back({d, u});
            byTemp.push_back({static_cast<int64_t>(d) * 4 + gap / 8, u});
        }

        const int m1 = std::min(kDist, static_cast<int>(byDist.size()));
        if (m1 < static_cast<int>(byDist.size())) {
            std::partial_sort(byDist.begin(), byDist.begin() + m1, byDist.end());
        } else {
            std::sort(byDist.begin(), byDist.end());
        }

        const int m2 = std::min(kTemp, static_cast<int>(byTemp.size()));
        if (m2 < static_cast<int>(byTemp.size())) {
            std::partial_sort(byTemp.begin(), byTemp.begin() + m2, byTemp.end());
        } else {
            std::sort(byTemp.begin(), byTemp.end());
        }

        stamp++;
        inCandidates_[v].reserve(static_cast<size_t>(std::min(n + 1, candidateK_)));
        for (int i = 0; i < m1 && static_cast<int>(inCandidates_[v].size()) < candidateK_; i++) {
            const int u = byDist[i].second;
            if (seenStamp[u] != stamp) {
                seenStamp[u] = stamp;
                inCandidates_[v].push_back(u);
            }
        }
        for (int i = 0; i < m2 && static_cast<int>(inCandidates_[v].size()) < candidateK_; i++) {
            const int u = byTemp[i].second;
            if (seenStamp[u] != stamp) {
                seenStamp[u] = stamp;
                inCandidates_[v].push_back(u);
            }
        }
    }
}

void SpatioTemporalGraph::buildSparseSubquadratic() {
    const int n = prob_.n;
    if (n <= 0) return;

    for (int v = 1; v <= n; v++) {
        const int64_t d0 = prob_.getTravel(0, v);
        if (d0 > tightE_[v] && d0 + prob_.customers[v].s <= tightL_[v]) {
            tightE_[v] = d0;
        }
    }

    std::vector<int> orderByE(static_cast<size_t>(n));
    std::vector<int> orderByCap(static_cast<size_t>(n));
    std::vector<int> orderByMid(static_cast<size_t>(n));
    std::iota(orderByE.begin(), orderByE.end(), 1);
    std::iota(orderByCap.begin(), orderByCap.end(), 1);
    std::iota(orderByMid.begin(), orderByMid.end(), 1);

    std::sort(orderByE.begin(), orderByE.end(), [&](int a, int b) {
        if (tightE_[a] != tightE_[b]) return tightE_[a] < tightE_[b];
        return tightL_[a] < tightL_[b];
    });
    std::sort(orderByCap.begin(), orderByCap.end(), [&](int a, int b) {
        const int64_t cA = tightL_[a] - prob_.customers[a].s;
        const int64_t cB = tightL_[b] - prob_.customers[b].s;
        if (cA != cB) return cA < cB;
        return tightE_[a] < tightE_[b];
    });
    std::sort(orderByMid.begin(), orderByMid.end(), [&](int a, int b) {
        const int64_t mA = tightE_[a] + tightL_[a];
        const int64_t mB = tightE_[b] + tightL_[b];
        if (mA != mB) return mA < mB;
        return tightL_[a] < tightL_[b];
    });

    std::vector<int64_t> sortedE(static_cast<size_t>(n));
    std::vector<int64_t> sortedCap(static_cast<size_t>(n));
    std::vector<int64_t> sortedMid(static_cast<size_t>(n));
    for (int i = 0; i < n; i++) {
        sortedE[i] = tightE_[orderByE[i]];
        sortedCap[i] = tightL_[orderByCap[i]] - prob_.customers[orderByCap[i]].s;
        sortedMid[i] = (tightE_[orderByMid[i]] + tightL_[orderByMid[i]]) / 2;
    }

    int gridDim = 1;
    int minX = 0, maxX = 1, minY = 0, maxY = 1;
    std::vector<std::vector<int>> cells;

    if (prob_.coordMode) {
        minX = prob_.coordX[0];
        maxX = prob_.coordX[0];
        minY = prob_.coordY[0];
        maxY = prob_.coordY[0];
        for (int u = 1; u <= n; u++) {
            minX = std::min(minX, prob_.coordX[u]);
            maxX = std::max(maxX, prob_.coordX[u]);
            minY = std::min(minY, prob_.coordY[u]);
            maxY = std::max(maxY, prob_.coordY[u]);
        }
        gridDim = std::max(4, static_cast<int>(std::sqrt(static_cast<double>(n) / 4.0)));
        cells.resize(static_cast<size_t>(gridDim * gridDim));
        const int spanX = std::max(1, maxX - minX + 1);
        const int spanY = std::max(1, maxY - minY + 1);
        for (int v = 1; v <= n; v++) {
            const int gx = std::clamp(static_cast<int>((static_cast<int64_t>(prob_.coordX[v] - minX) * gridDim) / spanX), 0, gridDim - 1);
            const int gy = std::clamp(static_cast<int>((static_cast<int64_t>(prob_.coordY[v] - minY) * gridDim) / spanY), 0, gridDim - 1);
            cells[static_cast<size_t>(gy * gridDim + gx)].push_back(v);
        }
    }

    std::vector<int> seenStamp(static_cast<size_t>(n + 1), 0);
    int stamp = 1;
    std::vector<std::pair<int64_t, int>> scored;
    scored.reserve(512);

    const int spanX = std::max(1, maxX - minX + 1);
    const int spanY = std::max(1, maxY - minY + 1);

    for (int u = 0; u <= n; u++) {
        stamp++;
        scored.clear();
        const int64_t leaveU = (u == 0) ? 0 : (tightE_[u] + prob_.customers[u].s);
        const int64_t midU = (u == 0) ? 0 : ((tightE_[u] + tightL_[u]) / 2);

        auto considerTarget = [&](int v) {
            if (v <= 0 || v == u || seenStamp[v] == stamp) return;
            seenStamp[v] = stamp;
            if (!isCompatible(u, v)) return;
            const int d = prob_.getTravel(u, v);
            const int64_t midV = (tightE_[v] + tightL_[v]) / 2;
            const int64_t tempGap = std::abs(midV - (midU + d));
            const int64_t waitV = std::max<int64_t>(0, tightE_[v] - (leaveU + d));
            const int64_t score = static_cast<int64_t>(d) * 4 + waitV / 2 + tempGap / 4;
            scored.push_back({score, v});
        };

        if (prob_.coordMode) {
            const int ux = std::clamp(static_cast<int>((static_cast<int64_t>(prob_.coordX[u] - minX) * gridDim) / spanX), 0, gridDim - 1);
            const int uy = std::clamp(static_cast<int>((static_cast<int64_t>(prob_.coordY[u] - minY) * gridDim) / spanY), 0, gridDim - 1);

            for (int radius = 0; radius <= 4 && static_cast<int>(scored.size()) < candidateK_ * 2; radius++) {
                const int y0 = std::max(0, uy - radius);
                const int y1 = std::min(gridDim - 1, uy + radius);
                const int x0 = std::max(0, ux - radius);
                const int x1 = std::min(gridDim - 1, ux + radius);

                for (int gy = y0; gy <= y1; gy++) {
                    for (int gx = x0; gx <= x1; gx++) {
                        if (radius > 0 && gy > y0 && gy < y1 && gx > x0 && gx < x1) continue;
                        for (int v : cells[static_cast<size_t>(gy * gridDim + gx)]) {
                            considerTarget(v);
                        }
                    }
                }
            }
        }

        const int posCap = static_cast<int>(std::lower_bound(sortedCap.begin(), sortedCap.end(), leaveU) - sortedCap.begin());
        const int capEnd = std::min(n, posCap + 140);
        for (int idx = posCap; idx < capEnd; idx++) {
            considerTarget(orderByCap[idx]);
        }

        const int posE = static_cast<int>(std::lower_bound(sortedE.begin(), sortedE.end(), leaveU) - sortedE.begin());
        const int eStart = std::max(0, posE - 40);
        const int eEnd = std::min(n, posE + 100);
        for (int idx = eStart; idx < eEnd; idx++) {
            considerTarget(orderByE[idx]);
        }

        const int posMid = static_cast<int>(std::lower_bound(sortedMid.begin(), sortedMid.end(), midU) - sortedMid.begin());
        const int mStart = std::max(0, posMid - 50);
        const int mEnd = std::min(n, posMid + 120);
        for (int idx = mStart; idx < mEnd; idx++) {
            considerTarget(orderByMid[idx]);
        }

        if (prob_.metricMode == 1 && u != n) {
            considerTarget(n);
        }

        const int keep = std::min(candidateK_, static_cast<int>(scored.size()));
        if (keep < static_cast<int>(scored.size())) {
            std::partial_sort(scored.begin(), scored.begin() + keep, scored.end());
        } else {
            std::sort(scored.begin(), scored.end());
        }

        outCandidates_[u].reserve(static_cast<size_t>(keep));
        for (int i = 0; i < keep; i++) {
            const int v = scored[i].second;
            outCandidates_[u].push_back(v);
            inCandidates_[v].push_back(u);
        }
    }

    for (int v = 1; v <= n; v++) {
        auto &inList = inCandidates_[v];
        if (static_cast<int>(inList.size()) > candidateK_) {
            std::partial_sort(inList.begin(), inList.begin() + candidateK_, inList.end(), [&](int a, int b) {
                return prob_.getTravel(a, v) < prob_.getTravel(b, v);
            });
            inList.resize(static_cast<size_t>(candidateK_));
        } else {
            std::sort(inList.begin(), inList.end(), [&](int a, int b) {
                return prob_.getTravel(a, v) < prob_.getTravel(b, v);
            });
        }
    }
}

void SpatioTemporalGraph::reinforceSolution(const Solution &sol, double rewardWeight) noexcept {
    if (sol.route.empty()) return;
    const float bonus = static_cast<float>(rewardWeight);
    int prev = 0;
    for (int v : sol.route) {
        if (prev >= 0 && prev <= prob_.n) {
            const auto &cands = outCandidates_[prev];
            auto &scores = outScores_[prev];
            for (size_t i = 0; i < cands.size(); i++) {
                if (cands[i] == v) {
                    scores[i] += bonus;
                    break;
                }
            }
        }
        prev = v;
    }
}

void SpatioTemporalGraph::decayAndReorder(double decayFactor) noexcept {
    const float decay = static_cast<float>(decayFactor);
    std::vector<std::pair<float, int>> orderBuf;
    orderBuf.reserve(static_cast<size_t>(candidateK_));

    for (int u = 0; u <= prob_.n; u++) {
        auto &cands = outCandidates_[u];
        auto &scores = outScores_[u];
        const int m = static_cast<int>(cands.size());
        if (m <= 1) continue;

        orderBuf.clear();
        for (int i = 0; i < m; i++) {
            scores[i] *= decay;
            const float effKey = static_cast<float>(prob_.getTravel(u, cands[i])) - scores[i] * 4.0f;
            orderBuf.push_back({effKey, i});
        }
        std::sort(orderBuf.begin(), orderBuf.end());

        std::vector<int> newCands(static_cast<size_t>(m));
        std::vector<float> newScores(static_cast<size_t>(m));
        for (int i = 0; i < m; i++) {
            const int oldIdx = orderBuf[i].second;
            newCands[i] = cands[oldIdx];
            newScores[i] = scores[oldIdx];
        }
        cands = std::move(newCands);
        scores = std::move(newScores);
    }
}

double SpatioTemporalGraph::edgeBonus(int u, int v) const noexcept {
    if (u < 0 || u > prob_.n) return 0.0;
    const auto &cands = outCandidates_[u];
    const auto &scores = outScores_[u];
    for (size_t i = 0; i < cands.size(); i++) {
        if (cands[i] == v) return static_cast<double>(scores[i]);
    }
    return 0.0;
}
