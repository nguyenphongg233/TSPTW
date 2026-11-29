#include "problem.hpp"
#include <algorithm>
#include <fstream>
#include <string>

bool Problem::loadFromFile(const std::string &filename) {
    std::ifstream file(filename);
    if (!file.is_open()) return false;
    return loadFromStream(file);
}

bool Problem::loadFromStream(std::istream &in) {
    std::string header;
    if (!(in >> header)) return false;

    if (header == "XL_COORD_TW_V1") {
        int tn = 0;
        int tMetric = 0;
        int tWindX = 0;
        int tWindY = 0;
        if (!(in >> tn >> tMetric >> tWindX >> tWindY) || tn < 0) return false;

        std::vector<Customer> tc(static_cast<size_t>(tn + 1));
        std::vector<int> tx(static_cast<size_t>(tn + 1), 0);
        std::vector<int> ty(static_cast<size_t>(tn + 1), 0);
        int maxL = 0;

        for (int i = 0; i <= tn; i++) {
            if (!(in >> tx[i] >> ty[i] >> tc[i].e >> tc[i].l >> tc[i].s)) return false;
            maxL = std::max(maxL, tc[i].l);
        }

        n = tn;
        coordMode = true;
        metricMode = tMetric;
        windX = tWindX;
        windY = tWindY;
        sinkBigM = std::max(10000000, maxL + 1000000);
        customers = std::move(tc);
        coordX = std::move(tx);
        coordY = std::move(ty);
        travel.clear();
        travel.shrink_to_fit();
        return true;
    }

    int tn = 0;
    try {
        tn = std::stoi(header);
    } catch (...) {
        return false;
    }
    if (tn < 0) return false;

    std::vector<Customer> tc(static_cast<size_t>(tn + 1));
    std::vector<int> tt(static_cast<size_t>(tn + 1) * (tn + 1));

    for (int i = 1; i <= tn; i++) {
        if (!(in >> tc[i].e >> tc[i].l >> tc[i].s)) return false;
    }
    for (int i = 0; i <= tn; i++) {
        for (int j = 0; j <= tn; j++) {
            if (!(in >> tt[static_cast<size_t>(i) * (tn + 1) + j])) return false;
        }
    }

    n = tn;
    coordMode = false;
    metricMode = 0;
    windX = 0;
    windY = 0;
    customers = std::move(tc);
    travel = std::move(tt);
    coordX.clear();
    coordY.clear();
    return true;
}
