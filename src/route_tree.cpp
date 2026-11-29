#include "route_tree.hpp"
#include "evaluator.hpp"
#include <algorithm>
#include <utility>

namespace {

uint32_t splitMix32(uint64_t x) noexcept {
    x += 0x9e3779b97f4a7c15ULL;
    x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
    x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
    x = x ^ (x >> 31);
    return static_cast<uint32_t>(x ^ (x >> 32));
}

}

RouteTree::RouteTree(const Problem &prob, uint32_t seed) {
    init(prob, seed);
}

void RouteTree::init(const Problem &prob, uint32_t seed) {
    prob_ = &prob;
    n_ = prob.n;
    root_ = 0;
    nodes_.assign(static_cast<size_t>(n_ + 1), Node{});
    singleSeg_.assign(static_cast<size_t>(n_ + 1), BiSegment::empty());

    for (int u = 1; u <= n_; u++) {
        singleSeg_[u] = BiSegment::fromCustomer(u, prob.customers[u]);
        uint32_t p = splitMix32((static_cast<uint64_t>(seed) << 32) ^ static_cast<uint64_t>(u * 2654435761ULL));
        nodes_[u].prio = (p & ~1U) ^ static_cast<uint32_t>(u & 1);
        nodes_[u].prio = (nodes_[u].prio * 1664525U) + static_cast<uint32_t>(u);
    }
}

void RouteTree::clear() noexcept {
    root_ = 0;
    for (int u = 1; u <= n_; u++) {
        nodes_[u].left = 0;
        nodes_[u].right = 0;
        nodes_[u].parent = 0;
        nodes_[u].sz = 0;
        nodes_[u].rev = 0;
        nodes_[u].inRoute = 0;
        nodes_[u].seg = BiSegment::empty();
    }
}

void RouteTree::applyRev(int x) noexcept {
    if (x == 0) return;
    std::swap(nodes_[x].left, nodes_[x].right);
    std::swap(nodes_[x].seg.first, nodes_[x].seg.last);
    std::swap(nodes_[x].seg.fwd, nodes_[x].seg.rev);
    nodes_[x].rev ^= 1U;
}

void RouteTree::pushDown(int x) noexcept {
    if (x != 0 && nodes_[x].rev != 0) {
        if (nodes_[x].left != 0) applyRev(nodes_[x].left);
        if (nodes_[x].right != 0) applyRev(nodes_[x].right);
        nodes_[x].rev = 0;
    }
}

void RouteTree::pullUp(int x) noexcept {
    if (x == 0) return;
    const int l = nodes_[x].left;
    const int r = nodes_[x].right;

    BiSegment cur = singleSeg_[x];
    int totalSz = 1;

    if (l != 0) {
        nodes_[l].parent = x;
        cur = mergeBiSegment(*prob_, nodes_[l].seg, cur);
        totalSz += nodes_[l].sz;
    }
    if (r != 0) {
        nodes_[r].parent = x;
        cur = mergeBiSegment(*prob_, cur, nodes_[r].seg);
        totalSz += nodes_[r].sz;
    }

    nodes_[x].seg = cur;
    nodes_[x].sz = totalSz;
    nodes_[x].parent = 0;
}

void RouteTree::splitBySize(int cur, int k, int &leftTree, int &rightTree) noexcept {
    if (cur == 0) {
        leftTree = 0;
        rightTree = 0;
        return;
    }
    pushDown(cur);
    const int leftSz = (nodes_[cur].left != 0) ? nodes_[nodes_[cur].left].sz : 0;
    if (k <= leftSz) {
        splitBySize(nodes_[cur].left, k, leftTree, nodes_[cur].left);
        if (leftTree != 0) nodes_[leftTree].parent = 0;
        pullUp(cur);
        rightTree = cur;
    } else {
        splitBySize(nodes_[cur].right, k - leftSz - 1, nodes_[cur].right, rightTree);
        if (rightTree != 0) nodes_[rightTree].parent = 0;
        pullUp(cur);
        leftTree = cur;
    }
}

int RouteTree::mergeTrees(int leftTree, int rightTree) noexcept {
    if (leftTree == 0) {
        if (rightTree != 0) nodes_[rightTree].parent = 0;
        return rightTree;
    }
    if (rightTree == 0) {
        nodes_[leftTree].parent = 0;
        return leftTree;
    }
    if (nodes_[leftTree].prio > nodes_[rightTree].prio ||
        (nodes_[leftTree].prio == nodes_[rightTree].prio && leftTree < rightTree)) {
        pushDown(leftTree);
        nodes_[leftTree].right = mergeTrees(nodes_[leftTree].right, rightTree);
        pullUp(leftTree);
        return leftTree;
    }
    pushDown(rightTree);
    nodes_[rightTree].left = mergeTrees(leftTree, nodes_[rightTree].left);
    pullUp(rightTree);
    return rightTree;
}

void RouteTree::buildFromRoute(const std::vector<int> &route) {
    clear();
    if (route.empty()) return;

    std::vector<int> stack;
    stack.reserve(64);

    for (int u : route) {
        nodes_[u].left = 0;
        nodes_[u].right = 0;
        nodes_[u].parent = 0;
        nodes_[u].rev = 0;
        nodes_[u].inRoute = 1;
        nodes_[u].sz = 1;
        nodes_[u].seg = singleSeg_[u];

        int lastPopped = 0;
        while (!stack.empty()) {
            const int top = stack.back();
            const bool topHigher = (nodes_[top].prio > nodes_[u].prio) ||
                                   (nodes_[top].prio == nodes_[u].prio && top < u);
            if (topHigher) break;
            pullUp(top);
            lastPopped = top;
            stack.pop_back();
        }
        nodes_[u].left = lastPopped;
        if (!stack.empty()) {
            nodes_[stack.back()].right = u;
        }
        stack.push_back(u);
    }

    while (!stack.empty()) {
        pullUp(stack.back());
        root_ = stack.back();
        stack.pop_back();
    }
    if (root_ != 0) nodes_[root_].parent = 0;
}

void RouteTree::collectInOrder(int cur, bool revFlag, std::vector<int> &out) const {
    if (cur == 0) return;
    const int firstChild = revFlag ? nodes_[cur].right : nodes_[cur].left;
    const int secondChild = revFlag ? nodes_[cur].left : nodes_[cur].right;
    const bool childRev = revFlag ^ (nodes_[cur].rev != 0);
    collectInOrder(firstChild, childRev, out);
    out.push_back(cur);
    collectInOrder(secondChild, childRev, out);
}

void RouteTree::extractRoute(std::vector<int> &outRoute) const {
    outRoute.clear();
    if (root_ == 0) return;
    outRoute.reserve(static_cast<size_t>(nodes_[root_].sz));
    collectInOrder(root_, false, outRoute);
}

void RouteTree::syncToSolution(Solution &sol) const {
    extractRoute(sol.route);
    const int m = static_cast<int>(sol.route.size());
    sol.finishTime.resize(static_cast<size_t>(m));

    int64_t currFinish = 0;
    int64_t cost = 0;
    int prev = 0;
    bool allFeasible = (m == n_);

    for (int k = 0; k < m; k++) {
        const int u = sol.route[k];
        const int d = prob_->getTravel(prev, u);
        cost += d;
        const int64_t arr = currFinish + d;
        const int64_t st = std::max<int64_t>(arr, prob_->customers[u].e);
        currFinish = st + prob_->customers[u].s;
        if (currFinish > prob_->customers[u].l) {
            allFeasible = false;
        }
        sol.finishTime[k] = currFinish;
        prev = u;
    }

    sol.travelCost = cost;
    sol.completionTime = (m > 0) ? currFinish : 0;
    sol.feasible = allFeasible;
}

int RouteTree::customerAt(int pos) const noexcept {
    int cur = root_;
    if (cur == 0 || pos < 0 || pos >= nodes_[cur].sz) return -1;
    bool revFlag = false;
    while (cur != 0) {
        const int lChild = revFlag ? nodes_[cur].right : nodes_[cur].left;
        const int rChild = revFlag ? nodes_[cur].left : nodes_[cur].right;
        const int leftSz = (lChild != 0) ? nodes_[lChild].sz : 0;

        if (pos < leftSz) {
            revFlag ^= (nodes_[cur].rev != 0);
            cur = lChild;
        } else if (pos == leftSz) {
            return cur;
        } else {
            pos -= (leftSz + 1);
            revFlag ^= (nodes_[cur].rev != 0);
            cur = rChild;
        }
    }
    return -1;
}

int RouteTree::positionOf(int customer) noexcept {
    if (customer < 1 || customer > n_ || nodes_[customer].inRoute == 0) return -1;

    int stackBuf[128];
    int top = 0;
    int cur = customer;
    while (cur != 0 && top < 128) {
        stackBuf[top++] = cur;
        cur = nodes_[cur].parent;
    }
    if (cur != 0) {
        std::vector<int> longChain;
        for (int i = 0; i < top; i++) longChain.push_back(stackBuf[i]);
        while (cur != 0) {
            longChain.push_back(cur);
            cur = nodes_[cur].parent;
        }
        for (int i = static_cast<int>(longChain.size()) - 1; i >= 0; i--) {
            pushDown(longChain[i]);
        }
    } else {
        for (int i = top - 1; i >= 0; i--) {
            pushDown(stackBuf[i]);
        }
    }

    int pos = (nodes_[customer].left != 0) ? nodes_[nodes_[customer].left].sz : 0;
    int x = customer;
    while (nodes_[x].parent != 0) {
        const int p = nodes_[x].parent;
        if (nodes_[p].right == x) {
            const int pLeftSz = (nodes_[p].left != 0) ? nodes_[nodes_[p].left].sz : 0;
            pos += pLeftSz + 1;
        }
        x = p;
    }
    return pos;
}

void RouteTree::getContext(int customer, int &outPos, int &outPrev, int &outNext) noexcept {
    if (customer < 1 || customer > n_ || nodes_[customer].inRoute == 0) {
        outPos = -1;
        outPrev = 0;
        outNext = 0;
        return;
    }

    int stackBuf[128];
    int top = 0;
    int cur = customer;
    while (cur != 0 && top < 128) {
        stackBuf[top++] = cur;
        cur = nodes_[cur].parent;
    }
    if (cur != 0) {
        std::vector<int> longChain;
        for (int i = 0; i < top; i++) longChain.push_back(stackBuf[i]);
        while (cur != 0) {
            longChain.push_back(cur);
            cur = nodes_[cur].parent;
        }
        for (int i = static_cast<int>(longChain.size()) - 1; i >= 0; i--) {
            pushDown(longChain[i]);
        }
    } else {
        for (int i = top - 1; i >= 0; i--) {
            pushDown(stackBuf[i]);
        }
    }

    int pos = (nodes_[customer].left != 0) ? nodes_[nodes_[customer].left].sz : 0;
    int ancPred = 0;
    int ancSucc = 0;
    int x = customer;
    while (nodes_[x].parent != 0) {
        const int p = nodes_[x].parent;
        if (nodes_[p].right == x) {
            const int pLeftSz = (nodes_[p].left != 0) ? nodes_[nodes_[p].left].sz : 0;
            pos += pLeftSz + 1;
            if (ancPred == 0) ancPred = p;
        } else {
            if (ancSucc == 0) ancSucc = p;
        }
        x = p;
    }
    outPos = pos;

    if (nodes_[customer].left != 0) {
        int c = nodes_[customer].left;
        while (true) {
            pushDown(c);
            if (nodes_[c].right == 0) break;
            c = nodes_[c].right;
        }
        outPrev = c;
    } else {
        outPrev = ancPred;
    }

    if (nodes_[customer].right != 0) {
        int c = nodes_[customer].right;
        while (true) {
            pushDown(c);
            if (nodes_[c].left == 0) break;
            c = nodes_[c].left;
        }
        outNext = c;
    } else {
        outNext = ancSucc;
    }
}

int RouteTree::lowerBoundFinishTime(int64_t targetTime) noexcept {
    if (root_ == 0) return 0;
    if (targetTime <= 0) return 0;

    int cur = root_;
    int offset = 0;
    int ans = nodes_[root_].sz;
    BiSegment prefix = BiSegment::empty();

    while (cur != 0) {
        pushDown(cur);
        const int l = nodes_[cur].left;
        const int leftSz = (l != 0) ? nodes_[l].sz : 0;

        BiSegment withLeft = prefix;
        if (l != 0) {
            withLeft = mergeBiSegment(*prob_, withLeft, nodes_[l].seg);
        }
        const BiSegment throughCur = mergeBiSegment(*prob_, withLeft, singleSeg_[cur]);
        const int64_t finCur = evalTourSegment(*prob_, throughCur).completionTime;

        if (finCur >= targetTime) {
            ans = offset + leftSz;
            cur = l;
        } else {
            prefix = throughCur;
            offset += leftSz + 1;
            cur = nodes_[cur].right;
        }
    }
    return ans;
}

TourMetrics RouteTree::metrics() const noexcept {
    if (root_ == 0) return TourMetrics{};
    return evalTourSegment(*prob_, nodes_[root_].seg);
}

TourMetrics RouteTree::queryInsertAt(int pos, int customer) noexcept {
    const int m = size();
    pos = std::clamp(pos, 0, m);

    int a = 0;
    int b = 0;
    splitBySize(root_, pos, a, b);

    BiSegment combined = singleSeg_[customer];
    if (a != 0) combined = mergeBiSegment(*prob_, nodes_[a].seg, combined);
    if (b != 0) combined = mergeBiSegment(*prob_, combined, nodes_[b].seg);

    const TourMetrics res = evalTourSegment(*prob_, combined);
    root_ = mergeTrees(a, b);
    return res;
}

void RouteTree::insertCustomerAt(int pos, int customer) noexcept {
    if (customer < 1 || customer > n_ || nodes_[customer].inRoute != 0) return;
    const int m = size();
    pos = std::clamp(pos, 0, m);

    nodes_[customer].left = 0;
    nodes_[customer].right = 0;
    nodes_[customer].parent = 0;
    nodes_[customer].sz = 1;
    nodes_[customer].rev = 0;
    nodes_[customer].inRoute = 1;
    nodes_[customer].seg = singleSeg_[customer];

    int a = 0;
    int b = 0;
    splitBySize(root_, pos, a, b);
    root_ = mergeTrees(mergeTrees(a, customer), b);
}

int RouteTree::eraseAt(int pos) noexcept {
    const int m = size();
    if (pos < 0 || pos >= m) return -1;

    int a = 0;
    int bc = 0;
    int b = 0;
    int c = 0;
    splitBySize(root_, pos, a, bc);
    splitBySize(bc, 1, b, c);

    if (b != 0) {
        nodes_[b].left = 0;
        nodes_[b].right = 0;
        nodes_[b].parent = 0;
        nodes_[b].sz = 0;
        nodes_[b].rev = 0;
        nodes_[b].inRoute = 0;
        nodes_[b].seg = BiSegment::empty();
    }
    root_ = mergeTrees(a, c);
    return b;
}

bool RouteTree::eraseCustomer(int customer) noexcept {
    const int pos = positionOf(customer);
    if (pos < 0) return false;
    return eraseAt(pos) == customer;
}

TourMetrics RouteTree::queryRelocate(int fromPos, int toPos) noexcept {
    const int m = size();
    if (fromPos == toPos || fromPos < 0 || fromPos >= m || toPos < 0 || toPos >= m) {
        return metrics();
    }

    if (toPos < fromPos) {
        int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
        splitBySize(root_, toPos, a, bcd);
        splitBySize(bcd, fromPos - toPos, b, cd);
        splitBySize(cd, 1, c, d);

        BiSegment seg = BiSegment::empty();
        if (a != 0) seg = mergeBiSegment(*prob_, seg, nodes_[a].seg);
        if (c != 0) seg = mergeBiSegment(*prob_, seg, nodes_[c].seg);
        if (b != 0) seg = mergeBiSegment(*prob_, seg, nodes_[b].seg);
        if (d != 0) seg = mergeBiSegment(*prob_, seg, nodes_[d].seg);

        const TourMetrics res = evalTourSegment(*prob_, seg);
        root_ = mergeTrees(mergeTrees(a, b), mergeTrees(c, d));
        return res;
    }

    int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
    splitBySize(root_, fromPos, a, bcd);
    splitBySize(bcd, 1, b, cd);
    splitBySize(cd, toPos - fromPos, c, d);

    BiSegment seg = BiSegment::empty();
    if (a != 0) seg = mergeBiSegment(*prob_, seg, nodes_[a].seg);
    if (c != 0) seg = mergeBiSegment(*prob_, seg, nodes_[c].seg);
    if (b != 0) seg = mergeBiSegment(*prob_, seg, nodes_[b].seg);
    if (d != 0) seg = mergeBiSegment(*prob_, seg, nodes_[d].seg);

    const TourMetrics res = evalTourSegment(*prob_, seg);
    root_ = mergeTrees(mergeTrees(a, b), mergeTrees(c, d));
    return res;
}

void RouteTree::applyRelocate(int fromPos, int toPos) noexcept {
    const int m = size();
    if (fromPos == toPos || fromPos < 0 || fromPos >= m || toPos < 0 || toPos >= m) return;

    if (toPos < fromPos) {
        int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
        splitBySize(root_, toPos, a, bcd);
        splitBySize(bcd, fromPos - toPos, b, cd);
        splitBySize(cd, 1, c, d);
        root_ = mergeTrees(mergeTrees(a, c), mergeTrees(b, d));
    } else {
        int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
        splitBySize(root_, fromPos, a, bcd);
        splitBySize(bcd, 1, b, cd);
        splitBySize(cd, toPos - fromPos, c, d);
        root_ = mergeTrees(mergeTrees(a, c), mergeTrees(b, d));
    }
}

TourMetrics RouteTree::queryOrOpt(int fromPos, int segLen, int insBefore, bool reverseBlock) noexcept {
    const int m = size();
    if (segLen <= 0 || fromPos < 0 || fromPos + segLen > m || insBefore < 0 || insBefore > m) {
        return metrics();
    }
    if (insBefore >= fromPos && insBefore <= fromPos + segLen) {
        if (!reverseBlock) return metrics();
        return queryTwoOpt(fromPos, fromPos + segLen - 1);
    }

    if (insBefore < fromPos) {
        int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
        splitBySize(root_, insBefore, a, bcd);
        splitBySize(bcd, fromPos - insBefore, b, cd);
        splitBySize(cd, segLen, c, d);

        const BiSegment blockSeg = reverseBlock ? nodes_[c].seg.reversed() : nodes_[c].seg;
        BiSegment seg = BiSegment::empty();
        if (a != 0) seg = mergeBiSegment(*prob_, seg, nodes_[a].seg);
        seg = mergeBiSegment(*prob_, seg, blockSeg);
        if (b != 0) seg = mergeBiSegment(*prob_, seg, nodes_[b].seg);
        if (d != 0) seg = mergeBiSegment(*prob_, seg, nodes_[d].seg);

        const TourMetrics res = evalTourSegment(*prob_, seg);
        root_ = mergeTrees(mergeTrees(a, b), mergeTrees(c, d));
        return res;
    }

    int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
    splitBySize(root_, fromPos, a, bcd);
    splitBySize(bcd, segLen, b, cd);
    splitBySize(cd, insBefore - (fromPos + segLen), c, d);

    const BiSegment blockSeg = reverseBlock ? nodes_[b].seg.reversed() : nodes_[b].seg;
    BiSegment seg = BiSegment::empty();
    if (a != 0) seg = mergeBiSegment(*prob_, seg, nodes_[a].seg);
    if (c != 0) seg = mergeBiSegment(*prob_, seg, nodes_[c].seg);
    seg = mergeBiSegment(*prob_, seg, blockSeg);
    if (d != 0) seg = mergeBiSegment(*prob_, seg, nodes_[d].seg);

    const TourMetrics res = evalTourSegment(*prob_, seg);
    root_ = mergeTrees(mergeTrees(a, b), mergeTrees(c, d));
    return res;
}

void RouteTree::applyOrOpt(int fromPos, int segLen, int insBefore, bool reverseBlock) noexcept {
    const int m = size();
    if (segLen <= 0 || fromPos < 0 || fromPos + segLen > m || insBefore < 0 || insBefore > m) return;
    if (insBefore >= fromPos && insBefore <= fromPos + segLen) {
        if (reverseBlock) applyTwoOpt(fromPos, fromPos + segLen - 1);
        return;
    }

    if (insBefore < fromPos) {
        int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
        splitBySize(root_, insBefore, a, bcd);
        splitBySize(bcd, fromPos - insBefore, b, cd);
        splitBySize(cd, segLen, c, d);
        if (reverseBlock && c != 0) applyRev(c);
        root_ = mergeTrees(mergeTrees(a, c), mergeTrees(b, d));
    } else {
        int a = 0, bcd = 0, b = 0, cd = 0, c = 0, d = 0;
        splitBySize(root_, fromPos, a, bcd);
        splitBySize(bcd, segLen, b, cd);
        splitBySize(cd, insBefore - (fromPos + segLen), c, d);
        if (reverseBlock && b != 0) applyRev(b);
        root_ = mergeTrees(mergeTrees(a, c), mergeTrees(b, d));
    }
}

TourMetrics RouteTree::queryTwoOpt(int l, int r) noexcept {
    const int m = size();
    if (l >= r || l < 0 || r >= m) return metrics();

    int a = 0, bc = 0, b = 0, c = 0;
    splitBySize(root_, l, a, bc);
    splitBySize(bc, r - l + 1, b, c);

    BiSegment seg = BiSegment::empty();
    if (a != 0) seg = mergeBiSegment(*prob_, seg, nodes_[a].seg);
    if (b != 0) seg = mergeBiSegment(*prob_, seg, nodes_[b].seg.reversed());
    if (c != 0) seg = mergeBiSegment(*prob_, seg, nodes_[c].seg);

    const TourMetrics res = evalTourSegment(*prob_, seg);
    root_ = mergeTrees(a, mergeTrees(b, c));
    return res;
}

void RouteTree::applyTwoOpt(int l, int r) noexcept {
    const int m = size();
    if (l >= r || l < 0 || r >= m) return;

    int a = 0, bc = 0, b = 0, c = 0;
    splitBySize(root_, l, a, bc);
    splitBySize(bc, r - l + 1, b, c);
    if (b != 0) applyRev(b);
    root_ = mergeTrees(a, mergeTrees(b, c));
}

TourMetrics RouteTree::querySwapSegments(int pos1, int len1, int pos2, int len2) noexcept {
    if (pos1 > pos2) {
        std::swap(pos1, pos2);
        std::swap(len1, len2);
    }
    const int m = size();
    if (len1 <= 0 || len2 <= 0 || pos1 < 0 || pos1 + len1 > pos2 || pos2 + len2 > m) {
        return metrics();
    }

    int a = 0, rest1 = 0, b = 0, rest2 = 0, c = 0, rest3 = 0, d = 0, e = 0;
    splitBySize(root_, pos1, a, rest1);
    splitBySize(rest1, len1, b, rest2);
    splitBySize(rest2, pos2 - (pos1 + len1), c, rest3);
    splitBySize(rest3, len2, d, e);

    BiSegment seg = BiSegment::empty();
    if (a != 0) seg = mergeBiSegment(*prob_, seg, nodes_[a].seg);
    if (d != 0) seg = mergeBiSegment(*prob_, seg, nodes_[d].seg);
    if (c != 0) seg = mergeBiSegment(*prob_, seg, nodes_[c].seg);
    if (b != 0) seg = mergeBiSegment(*prob_, seg, nodes_[b].seg);
    if (e != 0) seg = mergeBiSegment(*prob_, seg, nodes_[e].seg);

    const TourMetrics res = evalTourSegment(*prob_, seg);
    root_ = mergeTrees(mergeTrees(a, b), mergeTrees(c, mergeTrees(d, e)));
    return res;
}

void RouteTree::applySwapSegments(int pos1, int len1, int pos2, int len2) noexcept {
    if (pos1 > pos2) {
        std::swap(pos1, pos2);
        std::swap(len1, len2);
    }
    const int m = size();
    if (len1 <= 0 || len2 <= 0 || pos1 < 0 || pos1 + len1 > pos2 || pos2 + len2 > m) return;

    int a = 0, rest1 = 0, b = 0, rest2 = 0, c = 0, rest3 = 0, d = 0, e = 0;
    splitBySize(root_, pos1, a, rest1);
    splitBySize(rest1, len1, b, rest2);
    splitBySize(rest2, pos2 - (pos1 + len1), c, rest3);
    splitBySize(rest3, len2, d, e);
    root_ = mergeTrees(mergeTrees(a, d), mergeTrees(c, mergeTrees(b, e)));
}
