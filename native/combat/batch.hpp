#pragma once

#include "validate.hpp"
#include "route_validate.hpp"
#include "arrival.hpp"

#include <algorithm>
#include <cstdint>
#include <vector>

namespace batch {
using Words = std::vector<std::uint32_t>;
constexpr unsigned blocks = 0x46415a31; // FAZ1: a compressed wide journey
constexpr unsigned full = 0x46414d31, reseed = 0x46415231;
constexpr unsigned version = 1, headerWords = 7;
constexpr unsigned maxWords = 4194304, maxCount = 524288, maxTeams = 64;
constexpr unsigned maxResultWords = (256u << 20) / sizeof(std::uint32_t);

struct Request {
    // Both backends see the same normalized input. Only FAM1 and resident
    // FAP1 support in-place updates; expanded FAK1 is never resident.
    Words input;
    unsigned tag = 0, resultWords = 0;
    unsigned routeGeneration = 0; // Never reset on eviction or wrap to zero.
    std::vector<unsigned> rowSteps;

    bool residentRoute() const {
        return (route::isFull(tag) || route::isReplay(tag)) && input.size() >= route::header &&
               input[0] == route::tag && input[1] != route::continuation;
    }
    bool routeBatch() const { return input[0] == route::batchTag; }
    bool journey() const { return input[0] == route::tag || routeBatch(); }
    bool multiple() const { return input[0] == full; }
    bool summary() const { return multiple() ? input[5] == 1 : input[0] == frame::summary; }
    unsigned items() const {
        const unsigned teams = multiple() || routeBatch() ? input[4] : 1;
        return teams * (summary() ? frame::groups(input[3]) : input[3]);
    }
};

inline bool validHeader(const std::uint32_t* h, unsigned wireTag = 0) {
    const unsigned total = h[2], count = h[3];
    if (!count || count > maxCount || total > maxWords) return false;
    if (h[0] == blocks) return h[1] == version && total >= 7 && count <= 16384;
    if (h[0] == arrival::tag) return h[1] == version && total >= arrival::header && count <= 16384;
    if (h[0] == route::batchTag || h[0] == route::waveTag) return h[1] == version && total >= headerWords && count <= 16384;
    if (h[0] == route::tag) return route::validVersion(h[1],wireTag) && total >= route::header && count <= 16384;
    if (route::isReplay(h[0])) return (h[1] == version || h[1] == 2) && total >= route::replayHeader && count <= 16384;
    if (h[0] == reseed) return h[1] == version && total == headerWords + count;
    if (h[0] == full) return h[1] == version && total >= headerWords + 1 + 8 + count;
    return frame::supported(h[0]) && frame::version(h[1]) && total >= 8 + count;
}

inline bool validBatchHeader(const std::uint32_t* h) {
    const unsigned n = h[4];
    if (!n || n > maxTeams || h[3] > maxCount / n || h[5] > 1 || h[6] != h[2] - h[3])
        return false;
    return h[0] == reseed ? h[6] == headerWords : h[6] >= headerWords + n + 8;
}

// Returns zero on any malformed table. Only the first reference to an offset
// may advance the cursor, so gaps, overlaps and trailing unreferenced data fail.
inline unsigned validateTables(const Words& input) {
    if (input.size() < headerWords || input[0] != full || input[2] != input.size() ||
        !validHeader(input.data()) || !validBatchHeader(input.data())) return 0;
    const unsigned count = input[3], n = input[4], seeds = input[6];
    const unsigned tag = input[5] ? frame::summary : frame::detail;
    const auto offsets = input.data() + headerWords;
    unsigned next = headerWords + n, stride = 0;
    Words scratch;
    for (unsigned i = 0; i < n; ++i) {
        const unsigned offset = offsets[i];
        if (offset != next) {
            if (std::find(offsets, offsets + i, offset) == offsets + i) return 0;
            continue;
        }
        if (seeds - next < 8) return 0;
        const auto table = input.data() + next;
        const unsigned length = table[6];
        if (length < 8 || length > seeds - next || table[0] != tag ||
            table[2] != length + count || table[3] != count) return 0;

        // validate() expects a standalone frame but never reads its seeds.
        // Reuse storage; all unique tables combined need at most n*count padding.
        scratch.resize(length + count);
        std::copy_n(table, length, scratch.data());
        if (!validate(scratch)) return 0;
        const unsigned words = frame::resultWords(tag, count, table[1], table[1] == 6 && (table[48] >> 31));
        if (!words || words > maxResultWords / n || (stride && words != stride)) return 0;
        stride = words;
        next += length;
    }
    return next == seeds ? stride * n : 0;
}
} // namespace batch
