#pragma once
#include "batch.hpp"
#include <cstring>

// Host only, after battle.cl. Keep the same binary64 operations and ordering
// as route_packet.cjs / route_metrics.cjs, including the two rounded products.
#ifdef _MSC_VER
#pragma float_control(precise, on, push)
#pragma fp_contract(off)
#endif

namespace route {
namespace summary_detail {
constexpr unsigned samplesPerGroup = 64, fixedWords = 26, nodeWords = 7, encounterWords = 6;
static_assert(samplesPerGroup == detailPrefix && sizeof(double) == 2*sizeof(uint));

// These offsets and the global slot mappings have already passed validatePacket.
// Resolve them once per table rather than walking its directories per sample.
struct Row {
    Input table, slots;
    unsigned kind, count, submarines, variant;
    bool triple, pursuit, salvo;
};
inline Row readRow(Input data, unsigned id, unsigned variant) {
    Input entry = data + header + id*rowWords, t = data + entry[0];
    const bool combined = t[1] == 6;
    const unsigned h = combined ? unionHeader(t) : t[1] >= 3 ? t[FAC_CONTROL+1] : 0;
    Row row{};
    row.table = t;
    row.kind = entry[3];
    row.triple = entry[4] != 0;
    row.variant = variant;
    row.pursuit = combined ? t[9] != 0 : t[1] >= 2 && t[FAC_CONTROL] == 2;
    row.salvo = h && (combined ? t[h+1] && !t[h+2] : t[h+3] && !t[h+4]);
    if (entry[2]) {
        const unsigned base = combined ? t[t[h]] : t[h+20];
        row.count = t[base+(t[1] == 4 ? 2 : 1)];
        row.slots = t + (data[1] == 1 ? 4*entry[1] : entry[1]+t[entry[1]+(combined ? 4 : 3)]);
    }
    if (variant) for (unsigned i = 0; i < t[5]; ++i) {
        // FAC1 v1 has homogeneous enemies and no submarine flag. Only a
        // submarine target has an opening ASW action (even zero power is 1).
        const bool sub = combined ? (t[unionShip(6+i)] & 2u) != 0 :
            t[1] == 1 ? t[68] != 0 : (t[ship(6+i)+2] & 4u) != 0;
        if (sub) row.submarines |= 1u << i;
    }
    return row;
}

inline unsigned packedHp(Input p, unsigned i) { return (p[i/3] >> (10*(i%3))) & 1023u; }
inline bool checkAircraft(const Row& row, Input p, bool wide, Input capacities, uint* counts) {
    const bool legacy = row.table[1] == 4;
    const unsigned packed = p[12] >> 8;
    if (packed >> (legacy ? 6*row.count : 0)) return false;
    for (unsigned i = 0; i < row.count; ++i) {
        const unsigned slot = row.slots[i];
        const unsigned after = legacy ? (packed >> (6*i)) & 63u : (p[28+i/4] >> (8*(i%4))) & 255u;
        if (!legacy && (after & 32u)) {
            // An unflown wave echoes original capacity, not the arrival count.
            if (after != (32u | capacities[slot])) return false;
        } else {
            if (after > counts[slot]) return false;
            counts[slot] = after;
        }
        if (wide && legacy && after != ((p[28+i/4] >> (8*(i%4))) & 255u)) return false;
    }
    if (wide) for (unsigned i = row.count; i < 12; ++i)
        if ((p[28+i/4] >> (8*(i%4))) & 255u) return false;
    return true;
}

struct Node {
    unsigned visits, severe, victories;
    double ownLoss, enemyLoss;
};
struct Group {
    Node nodes[12];
    double flagship, fleet, progress, squared, parity[2];
};
inline void putDouble(uint* dst, double value) {
    // Windows x64 is little endian; the wire position need not be aligned.
    std::memcpy(dst, &value, sizeof(value));
}
inline void finish(const Group& g, unsigned steps, uint* dst) {
    const unsigned visits = dst[2];
    putDouble(dst+14, visits ? g.flagship/visits : 0);
    putDouble(dst+16, visits ? g.fleet/visits : 0);
    putDouble(dst+18, g.progress);
    putDouble(dst+20, g.squared);
    putDouble(dst+22, g.parity[0]);
    putDouble(dst+24, g.parity[1]);
    dst += fixedWords;
    for (unsigned k = 0; k < steps; ++k, dst += nodeWords) {
        const Node& node = g.nodes[k];
        dst[0] = node.visits;
        dst[1] = node.severe;
        dst[2] = node.victories;
        putDouble(dst+3, node.visits ? node.ownLoss/node.visits : 0);
        putDouble(dst+5, node.visits ? node.enemyLoss/node.visits : 0);
    }
}

inline bool addSample(Input data, Input choices, const Row* rows, Input maxima, bool preStop,
                      unsigned sample, Input p, Group& g, uint* dst) {
    const unsigned steps = data[4], own = data[5];
    const bool wide = data[1] >= 2;
    const unsigned stride = wide ? wideCompact : compactWords;
    Journey state{};
    Input initial = data+7;
    if (data[1] == continuation) {
        Input arrival = choices + choiceLength(data[3],steps) + sample*continuationWords;
        state.special = arrival[0];
        initial = arrival+1;
    }
    std::copy_n(initial,own,state.hp);
    std::copy_n(initial+6,own,state.conditions);
    std::copy_n(data+19,12,state.base);
    bool retired = state.special == 3;
    double progress = 0;
    Battle b{};
    for (unsigned k = 0; k < steps; ++k, p += stride) {
        const unsigned index = sample*steps+k;
        Input choice = choices + index*choiceWords;
        dst[13] += choice[0]*(2*index+1);
        if (retired) {
            for (unsigned i = 0; i < stride; ++i) if (p[i]) return false;
            continue;
        }
        const unsigned id = choice[1+state.special];
        const Row& row = rows[id];
        Input t = row.table;
        const bool combined = t[1] == 6, raid = row.kind == 2;
        const unsigned flags = p[12] & 255u, foes = t[5];
        if (p[13] != choice[0] || p[15] != (frame::detail ^ (k+1)) ||
            (preStop ? flags != 1 : (flags & ~6u) != 0) ||
            ((flags & 4u) && (state.special || !row.salvo)) || ((flags & 2u) && !row.pursuit)) return false;
        if (wide) {
            const bool night = combined && row.pursuit && !preStop;
            if (night ? p[31] != 1 && p[31] != 2 : p[31] != 0) return false;
            if (p[2] || p[3]) return false;
        }
        if ((p[0] | p[1] | p[2] | p[3]) >> 30) return false;
        for (unsigned i = 0; i < 6; i += 3) {
            Input c = state.conditions+i;
            if (p[4+i/3] != (c[0] | (c[1]<<7) | (c[2]<<14))) return false;
        }
        if (!checkAircraft(row,p,wide,data+19,state.base)) return false;

        double ownLoss = 0, enemyLoss = 0;
        unsigned severe = 0, sunk = 0, residual = 0;
        for (unsigned i = 0; i < own; ++i) {
            const unsigned hp = packedHp(p,i), before = state.hp[i];
            if (hp > before || (preStop ? hp != before : !hp)) return false;
            b.hp[i] = hp;
            b.mvp[i] = p[6+i];
            severe += hp*4 <= maxima[i];
            ownLoss += double(before-hp)/maxima[i];
        }
        for (unsigned i = own; i < 6; ++i) if (packedHp(p,i) || p[6+i]) return false;
        if (p[14] != (sample | (id<<16) | (state.special<<25) | (unsigned(severe != 0)<<27))) return false;
        for (unsigned i = 0; i < foes; ++i) {
            const unsigned hp = wide ? p[16+i] : packedHp(p+2,i);
            const unsigned maximum = combined ? t[34+i] : t[ship(6+i)];
            if (hp > maximum || (preStop && hp != maximum)) return false;
            b.hp[6+i] = hp;
            sunk += hp == 0;
            if (hp) residual |= row.submarines & (1u<<i);
            enemyLoss += double(maximum-hp)/maximum;
        }
        for (unsigned i = foes; i < (wide ? 12u : 6u); ++i)
            if (wide ? p[16+i] : packedHp(p+2,i)) return false;
        enemyLoss /= foes;
        // A fought battle cannot have zero friendly HP (checked above).
        const bool cleared = !preStop && sunk == foes;
        Node& node = g.nodes[k];
        ++node.visits;
        node.severe += severe != 0;
        node.ownLoss += ownLoss/own;
        if (!raid) {
            node.victories += cleared;
            node.enemyLoss += enemyLoss;
        }
        if (k+1 == steps && !preStop) {
            constexpr unsigned needed[] = {0,1,1,2,2,3,4};
            const bool a = foes <= 6 && sunk >= needed[foes];
            const bool flagshipSunk = !b.hp[6];
            ++dst[2];
            dst[9] += cleared;
            dst[10] += a;
            dst[11] += flagshipSunk;
            dst[12] += severe != 0;
            if (row.variant) {
                uint* encounter = dst + fixedWords + steps*nodeWords + (row.variant-1)*encounterWords;
                ++encounter[0];
                encounter[1] += cleared;
                encounter[2] += a;
                encounter[3] += flagshipSunk;
                encounter[4] += residual != 0;
                encounter[5] += severe >= 3;
            }
            const double flagship = 1.0 - double(b.hp[6])/(combined ? t[34] : t[ship(6)]);
            g.flagship += flagship;
            g.fleet += enemyLoss;
            progress = std::clamp(.7*flagship + .3*enemyLoss, 0.0, 1.0);
        } else if (severe) {
            for (unsigned i = 0; i < own; ++i) dst[3+i] += b.hp[i]*4 <= maxima[i];
        }
        retired = severe != 0;
        if (!retired && k+1 < steps) {
            b.followup = (flags>>1) & 1u;
            if (flags & 4u) state.special = row.triple && b.followup ? 2 : 1;
            advanceCondition(state.conditions,t,state.hp,&b,row.kind);
            std::copy_n(b.hp,own,state.hp);
        }
    }
    g.progress += progress;
    g.squared += progress*progress;
    g.parity[sample%2] += progress;
    return true;
}
} // namespace summary_detail

// A direct, normalized FAP1 frame. The first group remains full detail for
// independent JS qualification. Each later group is a separate 64-trial seed.
inline bool summarizeJourneys(const std::vector<uint32_t>& input, const std::vector<uint32_t>& compact,
                              unsigned encounters, const std::vector<uint32_t>& variants,
                              std::vector<uint32_t>& out) {
    using namespace summary_detail;
    if (input.size() < header || input[0] != tag || !validVersion(input[1],compactFull) ||
        input[2] != input.size() || encounters > 16) return false;
    const unsigned n = input[3], steps = input[4], own = input[5], count = input[6];
    if (n < 128 || n > 16384 || n%samplesPerGroup || !steps || steps > 12 || !own || own > 6 ||
        !count || count > 512 || variants.size() != count) return false;
    const bool wide = input[1] >= 2;
    const unsigned prefix = detailPrefix*steps*(wide ? wideWords : resultWords);
    const unsigned stride = steps*(wide ? wideCompact : compactWords);
    if (compact.size() != prefix+(n-detailPrefix)*stride ||
        input.size() <= choiceStart(count)+choiceLength(n,steps)+(input[1] == continuation ? n*continuationWords : 0)) return false;

    std::vector<unsigned> owners;
    if (!validChoices(input,&owners)) return false;
    std::vector<Row> rows(count);
    for (unsigned i = 0; i < count; ++i) {
        if (owners[i] >= steps || variants[i] > encounters ||
            (variants[i] != 0) != (encounters && owners[i]+1 == steps)) return false;
        rows[i] = readRow(input.data(),i,variants[i]);
    }
    Input choices = input.data()+choiceStart(count);
    for (unsigned i = steps-1; i < n*steps; i += steps) {
        Input choice = choices+i*choiceWords;
        if (variants[choice[1]] != variants[choice[2]] || variants[choice[1]] != variants[choice[3]]) return false;
    }
    Input first = rows[0].table;
    uint maxima[6]{};
    bool preStop = false;
    for (unsigned i = 0; i < own; ++i) {
        maxima[i] = first[1] == 6 ? first[28+i] : first[ship(i)];
        if (input[7+i]*4 <= maxima[i]) preStop = true;
    }
    const unsigned width = fixedWords+nodeWords*steps+encounterWords*encounters;
    out.resize(prefix+(n/samplesPerGroup-1)*width);
    std::copy_n(compact.data(),prefix,out.data());
    std::fill(out.begin()+prefix,out.end(),0);
    uint* dst = out.data()+prefix;
    Input p = compact.data()+prefix;
    for (unsigned start = detailPrefix; start < n; start += samplesPerGroup, dst += width) {
        Group g{};
        dst[0] = start;
        dst[1] = samplesPerGroup;
        for (unsigned i = start; i < start+samplesPerGroup; ++i, p += stride)
            if (!addSample(input.data(),choices,rows.data(),maxima,preStop,i,p,g,dst)) return false;
        finish(g,steps,dst);
    }
    return true;
}
} // namespace route

#ifdef _MSC_VER
#pragma float_control(pop)
#endif
