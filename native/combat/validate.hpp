#pragma once
#include <cstdint>
#include <vector>

namespace frame {
constexpr unsigned detail = 0x46414331, summary = 0x46415331;
inline bool supported(unsigned tag) { return tag == detail || tag == summary; }
inline bool version(unsigned v) { return v >= 1 && v <= 6; }
inline unsigned groups(unsigned count) { return (count+63)/64; }
inline unsigned resultWords(unsigned tag, unsigned count, unsigned version, bool withBase = false) {
    return tag == summary ? groups(count)*(version == 6 ? 30 : 24) : count*(version == 6 ? (withBase ? 101 : 53) : version == 5 ? 88 : 40);
}
}

// Each summary word accumulates the loss of one enemy over <=64 trials.
constexpr unsigned maxEnemyHp = 0xffffffffu / 64;
inline unsigned firstDamage(const std::vector<std::uint32_t>& t, unsigned maxHp) {
    const unsigned start = t[7];
    if (start < t[6]) {
        if (t[start] == 0x53435231u) return start+1; // SCR1: computed by damage()
        // Legacy triangular rows always start with the 1-HP scratch (zero).
        if (!t[start] && maxHp <= 1023) return start+maxHp*(maxHp+1)/2;
    }
    return t[6]+1;
}
inline bool validDamage(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first, unsigned end) {
    if (end > t[6] || offset < first || offset >= end) return false;
    const unsigned row = t[offset];
    if ((row >> 16) == 0x4152u)
        return (row & 65535u) <= 512 && end-offset >= 3 && t[offset+1] <= 65535 && t[offset+2] <= 196605;
    if ((row >> 16) == 0x414du) {
        const unsigned armor = row & 65535u, blocks = (armor+31)/32;
        if (!armor || armor > 512 || 1+4*blocks > end-offset) return false;
        for (unsigned i = 0; i < blocks; ++i) {
            const unsigned k = offset+1+4*i, last = (armor-1)%32;
            const unsigned invalid = 1u | (i+1 == blocks ? ~(0xffffffffu >> (31-last)) : 0u);
            if (t[k] > 65535 || t[k+1] > 196605 || ((t[k+2] | t[k+3]) & invalid)) return false;
        }
        return true;
    }
    return row && row <= 512 && 1+3*row <= end-offset && t[offset+3*row-2] == 0xffffffffu;
}
#include "air_validate.hpp"
#include "day_validate.hpp"
#include "combined_validate.hpp"
#include "submarine_validate.hpp"

// FAC1/FAS1, little-endian uint32 words. Never trust offsets or lane lengths from
// stdin: the same packet is indexed by both the CPU and the OpenCL device.
inline bool validate(const std::vector<std::uint32_t>& t) {
    constexpr unsigned actions = 8 + 12*5, perStage = 12*3*6*4;
    constexpr unsigned night = actions + 6*perStage, control = night + 12*3;
    if (t.size() < 8 || t.size() > 4194304 || !frame::supported(t[0]) || !frame::version(t[1]) ||
        t[2] != t.size() || !t[3] || t[3] > 524288 || t[3] > t.size() || t[6] != t.size()-t[3] ||
        !t[4] || t[4] > 6 || !t[5] || t[5] > (t[1] == 6 ? 12u : 6u)) return false;
    if (t[1] == 6) return validateCombined(t);
    const bool extended = t[1] >= 2, day = t[1] >= 3;
    const unsigned end = extended ? night : actions + 4*perStage;
    const unsigned tables = extended ? control+2 : end;
    if (t[7] != tables || tables > t[6]) return false;
    const bool enemyAir = !day && extended && t[control] >= 3;
    unsigned maxHp = 0;
    for (unsigned side = 0; side < 2; ++side) {
        unsigned seen = 0, n = t[4+side];
        for (unsigned i = 0; i < n; ++i) {
            unsigned k = 8 + (6*side+i)*5, hp = t[k], id = t[k+3];
            if (!hp || hp > (side ? maxEnemyHp : 512u) || t[k+1] > hp || t[k+2] > (t[1] >= 4 ? 1023u : day ? 255u : extended ? 31u : 3u) ||
                id < side*6 || id >= side*6+n || (seen & (1u << id))) return false;
            if (!side && !day && (t[k+2] & 4u)) return false;
            seen |= 1u << id;
            if ((!enemyAir || !side) && hp > maxHp) maxHp = hp;
        }
    }
    const unsigned first = firstDamage(t,maxHp);
    if (first > t[6]) return false;
    if (extended) {
        if (day) {
            if (t[control] > (t[1] == 5 ? 4u : 2u) || (t[1] == 3 && t[control] == 1) ||
                !validateDay(t,t[control+1],first,t[control] == 1 || t[control] == 2) ||
                !validateSubmarines(t,control) || (t[control] >= 3 && (t[t[control+1]+2] != 7 || !t[t[control+1]+20]))) return false;
        } else {
            if (t[control] > 4) return false;
            if (t[control] >= 3) return validateAir(t,t[control+1],first);
            if (t[control+1]) return false;
        }
        for (unsigned k = night; k < control; k += 3)
            if (t[k] > 2 || t[k+2] > 3) return false;
    }
    for (unsigned k = actions; k < end; k += 4) {
        if (t[k] > 2) return false;
        const unsigned row = (k-actions)/24, actor = (row/3)%12;
        const unsigned target = ((k-actions)%24)/4;
        if (!extended && target < t[actor < 6 ? 5 : 4] && t[k] != t[actions+row*24]) return false;
        if (t[k] == 2 && (t[k+2] > t[k+1] || !validDamage(t,t[k+3],first,t[6]))) return false;
    }
    return true;
}
