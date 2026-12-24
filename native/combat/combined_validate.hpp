#pragma once
#include "dynamic_validate.hpp"

// v6 has three independent range permutations. Static action and aircraft
// tables precede scratch. Optional day/night tables share its damage rows.
inline bool validateCombined(const std::vector<std::uint32_t>& t) {
    constexpr unsigned ships = 49, actions = ships+18*6, air = actions+6*18*3*12*3;
    if (t.size() < air || t[6] > t.size() || t[7] < air || t[7] > t[6] ||
        !t[4] || t[4] > 6 || !t[8] || t[8] > 6 || t[5] <= t[8] || t[5]-t[8] > 6 ||
        t[9] > 1 || t[46] > 1 || t[47] > 1) return false;
    const bool extended = t[48] > 72, base = (t[48] >> 31) != 0;
    const unsigned h = extended ? t[48] & 0xffffffu : t[6];
    if (extended && ((t[48] & 0x7f000000u) || h < t[7] || h+83 != t[6] || t[h+2] > 1 ||
        t[h+3] > 72 || (t[h] && t[h+3]) || (t[h+4] != 0) != (t[9] != 0))) return false;
    unsigned maxHp = 0, seen = 0;
    for (unsigned id = 0; id < 18; ++id) {
        const unsigned hp = t[28+id], start = id < 6 ? 0 : id < 6+t[8] ? 6 : 6+t[8];
        const unsigned end = id < 6 ? t[4] : id < 6+t[8] ? 6+t[8] : 6+t[5];
        if (id >= end) {
            if (hp || t[10+id]) return false;
            continue;
        }
        const unsigned k = ships+id*6, pos = t[k+1];
        if (!hp || hp > (id < 6 ? 512u : maxEnemyHp) || t[10+id] > hp || (id >= 6 && t[10+id] != hp) ||
            t[k] > (extended ? 255u : 127u) || t[k+3] > 2 || t[k+5] > 3 || pos < start || pos >= end ||
            (seen & (1u << pos))) return false;
        seen |= 1u << pos;
        if (hp > maxHp) maxHp = hp;
    }
    const unsigned first = firstDamage(t,maxHp);
    if (first > h) return false;
    const auto row = [&](unsigned k) {
        const unsigned ptr = t[k+2];
        return t[k+1] <= t[k] && (ptr ? validDamage(t,ptr,first,h) : !t[k]);
    };
    for (unsigned k = actions; k < air; k += 3) if (!row(k)) return false;
    unsigned k = air, launches = extended ? t[h+3] : t[48];
    for (unsigned i = 0; i < launches; ++i) {
        if (t[7]-k < 2) return false;
        const unsigned id = t[k], count = t[k+1];
        k += 2;
        if ((id >= t[4] && (id < 6 || id >= 6+t[8])) || !count || count > 8 ||
            count*37 > t[7]-k) return false;
        for (unsigned j = 0; j < count; ++j) {
            if (t[k++] > 1) return false;
            for (unsigned target = 0; target < 12; ++target, k += 3) if (!row(k)) return false;
        }
    }
    if (k != t[7]) return false;
    if (!extended) return true;
    if (t[h] && !validateDynamic(t,t[h],first,h)) return false;
    if (base != (t[h] && t[t[h]])) return false;
    const auto fits = [&](unsigned pos, unsigned n) { return pos >= first && pos <= h && n <= h-pos; };
    const auto rate = [&](unsigned pos) { return !t[pos+1] || (t[pos+1] == 1 && !t[pos]); };
    const auto shots = [&](unsigned& pos, unsigned n) {
        if (!fits(pos,3*n)) return false;
        for (unsigned j = 0; j < n; ++j, pos += 3) if (!row(pos)) return false;
        return true;
    };
    const auto modes = [&](unsigned pos, unsigned n, unsigned bonuses) {
        const bool night = bonuses != 0;
        if (!pos) return !night;
        if (!fits(pos,1) || t[pos] > (night ? 13u : 12u)) return false;
        const unsigned tests = t[pos++];
        for (unsigned i = 0; i < tests+night; ++i) {
            if (!fits(pos,3) || !rate(pos) || (night ? t[pos+2] > 4 : !t[pos+2] || t[pos+2] > 3)) return false;
            pos += 3;
            if (!shots(pos,2*n*(night ? bonuses : 1))) return false;
        }
        return true;
    };
    for (unsigned i = 0; i < 42; ++i) if (!modes(t[h+17+i],t[5],0)) return false;
    for (unsigned i = 0; i < 12; ++i) {
        if (t[h+5+i] > 64) return false;
        for (unsigned state = 0; state < 2; ++state) {
            const unsigned variants = t[h+59+2*i+state];
            if (!variants) continue;
            if (!fits(variants,64)) return false;
            for (unsigned j = 0; j < 64; ++j) if (!modes(t[variants+j],t[4],0)) return false;
        }
    }
    const unsigned night = t[h+4];
    if (night) {
        if (!fits(night,23) || t[night] > 16 || !fits(night+23,t[night])) return false;
        unsigned pos = night+23;
        for (unsigned j = 0; j < t[night]; ++j, ++pos) if (!t[pos] || t[pos] > 3) return false;
        for (unsigned side = 0; side < 2; ++side) {
            const unsigned count = t[night+1+side], bonuses = t[night+3+side], start = side*6, end = start+t[4+side];
            if (count > 36 || !fits(pos,4*count) || !bonuses || bonuses > 4) return false;
            for (unsigned j = 0; j < count; ++j, pos += 4) {
                if ((t[pos] != 18 && (t[pos] < start || t[pos] >= end)) || !rate(pos+1) ||
                    !t[pos+3] || t[pos+3] >= bonuses) return false;
            }
            for (unsigned id = start; id < end; ++id) if (!modes(t[night+5+id],t[5-side],bonuses)) return false;
        }
    }
    const unsigned spec = t[h+1];
    if (!spec) return true;
    if (!fits(spec,10) || !rate(spec) || t[spec+2] > t[9] || !t[spec+3] || t[spec+3] > 3 || (t[ships] & 16u)) return false;
    for (unsigned i = 0; i < 6; ++i) if (t[spec+4+i] > t[28+i]+1) return false;
    unsigned pos = spec+10;
    for (unsigned j = 0; j < t[spec+3]; ++j) {
        if (!fits(pos,2) || t[pos] >= t[4] || !t[pos+1] || t[pos+1] > 3 ||
            !t[spec+4+t[pos]] || (t[ships+6*t[pos]] & 16u)) return false;
        pos += 2;
        if (!shots(pos,(1+t[spec+2])*t[5])) return false;
    }
    return true;
}
