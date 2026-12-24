#pragma once
#include "route_base_validate.hpp"

namespace route {
constexpr unsigned tag = 0x46415031, header = 31, rowWords = 5, choiceWords = 4, resultWords = 48;
constexpr unsigned full = 0x46414431, compactFull = 0x46414352; // FAD1, FACR
constexpr unsigned replay = 0x46415631, compactReplay = 0x46415632, replayHeader = 8; // FAV1, FAV2
constexpr unsigned batchTag = 0x46414b31, waveTag = 0x46414b32; // FAK1 device directory, FAK2 wire only
constexpr unsigned detailPrefix = 64, compactWords = 16, wideWords = 109, wideCompact = 32;
constexpr unsigned continuation = 3, continuationWords = 13;
constexpr unsigned aggregate = 0x46414831; // FAH1: host summary and optional row references
// Only the new wave envelope permits continuation packets inside a batch.
inline bool validVersion(unsigned v, unsigned wireTag) {
    return v == 1 || v == 2 || (v == continuation && (wireTag == compactFull || wireTag == aggregate || wireTag == waveTag));
}
inline bool isFull(unsigned t) { return t == full || t == compactFull; }
inline bool isReplay(unsigned t) { return t == replay || t == compactReplay; }
inline bool isCompact(unsigned t) { return t == compactFull || t == compactReplay || t == batchTag || t == aggregate; }
inline unsigned choiceStart(unsigned rows) { return header + rows*rowWords; }
inline unsigned choiceLength(unsigned samples, unsigned steps) { return samples*steps*choiceWords; }

// The directory has no node IDs. Bind all three possible state selections to
// their node on FULL; replay may neither move a row nor introduce an unseen row.
inline bool validChoices(const std::vector<std::uint32_t>& data, std::vector<unsigned>* rowSteps,
                         bool updating = false) {
    const unsigned samples = data[3], steps = data[4], rows = data[6];
    if (rowSteps && !updating) rowSteps->assign(rows, steps);
    unsigned pos = choiceStart(rows);
    for (unsigned i = 0; i < samples; ++i) {
        for (unsigned k = 0; k < steps; ++k, pos += choiceWords) {
            for (unsigned j = 1; j < choiceWords; ++j) {
                const unsigned row = data[pos+j];
                if (row >= rows) return false;
                if (!rowSteps) continue; // Legacy FAP1/FAPT only require bounds.
                auto& owner = (*rowSteps)[row];
                if (!updating && owner == steps) owner = k;
                if (owner != k) return false;
            }
        }
    }
    return true;
}

// After validatePacket has bounded every choice and bound its row to a node,
// require all possible special-attack states to agree on the final encounter.
inline bool validVariants(const std::vector<uint32_t>& data, const std::vector<unsigned>& rowSteps,
                          unsigned encounters, const std::vector<uint32_t>& variants) {
    const unsigned steps = data[4], rows = data[6];
    if (data[3] < 128 || data[3]%64 || encounters > 16 || variants.size() != rows || rowSteps.size() != rows) return false;
    for (unsigned i = 0; i < rows; ++i) {
        if (rowSteps[i] >= steps || variants[i] > encounters ||
            (variants[i] != 0) != (encounters && rowSteps[i]+1 == steps)) return false;
    }
    const auto* choices = data.data()+choiceStart(rows);
    for (unsigned i = steps-1; i < data[3]*steps; i += steps) {
        const auto* choice = choices+i*choiceWords;
        if (variants[choice[1]] != variants[choice[2]] || variants[choice[1]] != variants[choice[3]]) return false;
    }
    return true;
}

// Check only after every row has established the same per-ship maximum HP.
inline bool validContinuations(const std::vector<std::uint32_t>& data, unsigned start, const unsigned* maxima) {
    for (unsigned i = 0; i < data[3]; ++i, start += continuationWords) {
        const unsigned special = data[start];
        if (special > 3) return false;
        for (unsigned j = 0; j < 6; ++j) {
            const unsigned hp = data[start+1+j], condition = data[start+7+j];
            if (special == 3 || j >= data[5]) {
                if (hp || condition) return false;
            } else if (hp <= maxima[j]/4 || hp > data[7+j] || condition > 100) return false;
        }
    }
    return true;
}

// Each entry has four morale tiers (five against combined fleets). The first
// provides all addresses; the others are indexed only for hit/critical words.
inline unsigned validatePacket(const std::vector<std::uint32_t>& data, std::vector<unsigned>* rowSteps,
                               bool compact, unsigned wireTag = 0) {
    if (data.size() < header || data[0] != tag || !validVersion(data[1],wireTag) || data[2] != data.size()) return 0;
    const unsigned samples = data[3], steps = data[4], own = data[5], rows = data[6];
    if (!samples || samples > 16384 || !steps || steps > 12 || !own || own > 6 || !rows || rows > 512) return 0;
    const bool resume = data[1] == continuation;
    if (resume && (!compact || !rowSteps)) return 0;
    const unsigned states = choiceStart(rows) + choiceLength(samples, steps);
    unsigned cursor = states + (resume ? samples*continuationWords : 0);
    if (cursor >= data.size() || !validChoices(data, rowSteps)) return 0;
    for (unsigned j = 0; j < own; ++j) if (data[13+j] > 100) return 0;
    for (unsigned j = 0; j < 12; ++j) if (data[19+j] > 18) return 0;
    std::vector<std::uint32_t> node;
    unsigned maxima[6] = {};
    const bool wide = data[1] == 2 || resume;
    if (resume) {
        for (unsigned j = own; j < 6; ++j) if (data[7+j] || data[13+j]) return 0;
    }
    for (unsigned i = 0; i < rows; ++i) {
        const unsigned at = header + i*rowWords, width = data[at+1], extra = data[at+2];
        if (data[at] != cursor || width < 68 || width > (data.size()-cursor)/(wide ? 1 : 4) ||
            data[at+3] > 2 || data[at+4] > 1) return 0;
        const unsigned tiers = data[cursor+1] == 6 ? 5 : 4;
        if (!wide && tiers != 4) return 0;
        node.assign(data.begin()+cursor,data.begin()+cursor+width);
        node.push_back(0);
        if (node[0] != frame::detail || node[3] != 1 || node[4] != own ||
            node[6] != width || !validate(node)) return 0;
        const bool combined = node[1] == 6;
        if (!wide) {
            if (node[1] >= 5) return 0;
            for (unsigned j = 0; j < node[5]; ++j) if (node[8+(6+j)*5] > 1023) return 0;
        }
        for (unsigned j = 0; j < own; ++j) {
            const unsigned hp = node[combined ? 28+j : 8+j*5];
            if (data[7+j] > hp || (i && maxima[j] != hp) || !(combined ? node[47] : (node[10+j*5] & 2u))) return 0;
            if (resume && node[combined ? 10+j : 9+j*5] != data[7+j]) return 0;
            maxima[j] = hp;
        }
        if (resume && !combined) {
            for (unsigned j = own; j < 6; ++j) if (node[8+j*5] || node[9+j*5]) return 0;
        }
        if (wide) {
            cursor += width;
            if (data.size()-cursor < tiers || data[cursor] != tiers) return 0;
            unsigned pos = tiers;
            for (unsigned tier = 1; tier < tiers; ++tier) {
                const unsigned end = data[cursor+tier];
                if (end < pos || end > data.size()-cursor || (end-pos)%2) return 0;
                unsigned last = 0;
                for (;pos < end;pos+=2) {
                    const unsigned word = data[cursor+pos];
                    if (word <= last || word >= width) return 0;
                    last = word;
                }
            }
            cursor += pos;
        } else cursor += tiers*width;
        if (extra > data.size()-cursor) return 0;
        const unsigned base = combined ? ((node[48] >> 31) ? node[node[node[48] & 0xffffffu]] : 0) :
            node[1] >= 4 ? node[node[5289]+20] : 0;
        if (base && node[1] >= 5) {
            if (!validateJourneyBase(node,base,data,cursor,extra)) return 0;
            for (unsigned j = 0; j < node[base+1]; ++j)
                if ((32u | data[19+data[cursor+j]]) != node[base+6+j]) return 0;
        } else if (base) {
            if (!validateRouteBase(node,data,cursor,extra)) return 0;
            for (unsigned j = 0; j < node[base+2]; ++j)
                if (data[19+data[cursor+j]] != node[base+5+j]) return 0;
        } else if (extra) return 0;
        cursor += extra;
    }
    if (cursor != data.size() || (resume && !validContinuations(data,states,maxima))) return 0;
    const unsigned detail = compact && samples > detailPrefix ? detailPrefix : samples;
    return steps*(detail*(wide ? wideWords : resultWords) + (samples-detail)*(wide ? wideCompact : compactWords));
}
}
