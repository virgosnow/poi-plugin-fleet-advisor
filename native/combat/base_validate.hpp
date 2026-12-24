#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>

// V5: [waves, ownSlots, enemySlots, profiles, jet, sectionWords, own[12],
// enemy[36], maxEnemyPower, modifierCutoff[foes]], then enemy power curves,
// AA profiles and up to three groups of one or two identical departures.
inline bool validateBaseWaves(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first) {
    if (t[6] < 68 || offset < first || offset > t[6] || t[6]-offset < 55+t[5]) return false;
    const unsigned waves = t[offset], own = t[offset+1], enemy = t[offset+2], profiles = t[offset+3];
    const unsigned size = t[offset+5], maximum = t[offset+54], n = t[5];
    if (!waves || waves > 6 || !own || own > 12 || enemy > 36 || profiles > (t[1] == 6 ? 12u : 6u) || t[offset+4] > 1 ||
        size < 55+n || size > t[6]-offset || maximum > 4096) return false;
    const unsigned end = offset+size, rules = offset+55;
    // A route tags every occupied slot (including depleted ones) with bit 5.
    // Ordinary single-node slots still require 1..18 and padding must be zero.
    const unsigned tag = t[offset+6] & 32u;
    for (unsigned i = 0; i < 12; ++i) {
        const unsigned count = t[offset+6+i];
        if (i >= own ? count != 0 : count < (tag ? tag : 1u) || count > tag+18) return false;
    }
    for (unsigned i = enemy; i < 36; ++i) if (t[offset+18+i]) return false;
    const auto submarine = [&](unsigned i) { return t[1] == 6 ? (t[49+6*(6+i)] & 2u) : (t[8+5*(6+i)+2] & 4u); };
    for (unsigned i = 0; i < n; ++i) {
        const unsigned cutoff = t[rules+i];
        if (cutoff && (submarine(i) ||
            (cutoff != 0x80000000u && cutoff != 0x9999999au && cutoff != 0xa6666667u))) return false;
    }
    unsigned row = rules+n, power = 0, used[12] = {};
    for (unsigned i = 0; i < enemy; ++i) {
        const unsigned count = t[offset+18+i];
        if (count > 256 || end-row < 4+count) return false;
        const unsigned ship = t[row], slot = t[row+1];
        if (ship >= n || slot >= 6 || (used[ship] & (1u << slot)) || t[row+2] > 1 || t[row+3]) return false;
        used[ship] |= 1u << slot;
        row += 3;
        // A monotone curve with the exact summed maximum bounds every later
        // state lookup, even for malformed frames and jet-suppressed slots.
        for (unsigned j = 1; j <= count; ++j)
            if (t[row+j] < t[row+j-1] || t[row+j] > maximum) return false;
        power += t[row+count];
        row += count+1;
    }
    if (power != maximum || end-row < profiles*19) return false;
    for (unsigned i = 0; i < profiles; ++i, row += 19) {
        if (t[row] > 18) return false;
        for (unsigned j = 1; j <= 18; ++j) if (t[row+j] > j) return false;
    }
    unsigned flown = 0, slots = 0, rids = 0;
    while (flown < waves) {
        if (end-row < 6+maximum) return false;
        const unsigned rid = t[row], repeats = t[row+1], count = t[row+2], asw = t[row+3], words = t[row+4];
        if (!rid || rid > 3 || (rids & (1u << rid)) || !repeats || repeats > 2 || flown+repeats > waves ||
            !count || count > 4 || slots+count > own || asw > 1 || words < 6+maximum || words > end-row) return false;
        rids |= 1u << rid;
        const unsigned next = row+words;
        row += 5;
        for (unsigned j = 0; j <= maximum; ++j) {
            const unsigned z = t[row++];
            if (z != 1 && z != 3 && z != 5 && z != 7 && z != 10 && (z || j)) return false;
        }
        unsigned seen = 0, canAsw = 0;
        for (unsigned i = 0; i < count; ++i, ++slots) {
            if (next-row < 3) return false;
            const unsigned id = t[row], flags = t[row+1], initial = t[offset+6+slots]-tag;
            if (!id || id > 4 || (seen & (1u << id)) || flags > 7 || t[row+2] > 0xc0000000u) return false;
            seen |= 1u << id;
            canAsw |= (flags >> 2) & 1u;
            row += 3;
            if (!(flags & 6u)) continue;
            if (next-row < initial*n*4) return false;
            for (unsigned j = 0; j < initial*n; ++j) {
                const unsigned target = j%n;
                const bool sub = submarine(target) != 0;
                const unsigned required = (flags & (sub ? 4u : 2u)) ? (t[rules+target] ? 4 : 2) : 0;
                for (unsigned k = 0; k < 4; ++k) {
                    const unsigned ptr = t[row++];
                    if (k >= required) { if (ptr) return false; }
                    else if (!validDamage(t,ptr,first,offset)) return false;
                }
            }
        }
        if (row != next || canAsw != asw) return false;
        flown += repeats;
    }
    return slots == own && row == end;
}

// The node validator has already checked damage pointers and enemy rows.
// Match the appendix to those same groups and check all possible arrival
// counts, including entries that the initial complement cannot reach.
inline bool validateJourneyBase(const std::vector<std::uint32_t>& node, unsigned base,
                                const std::vector<std::uint32_t>& data, unsigned appendix, unsigned size) {
    if (node.size() < 7 || (node[1] != 5 && node[1] != 6) || !node[5] || node[5] > 12 ||
        node[6] > node.size() || !base || base > node[6] || node[6]-base < 55+node[5] ||
        appendix > data.size() || size > data.size()-appendix) return false;
    const unsigned waves = node[base], own = node[base+1], enemy = node[base+2], profiles = node[base+3];
    const unsigned words = node[base+5], maximum = node[base+54];
    if (!waves || waves > 6 || !own || own > 12 || own > size || enemy > 36 || profiles > 12 ||
        maximum > 4096 || words > node[6]-base) return false;
    const auto* a = data.data()+appendix;
    unsigned used = 0;
    for (unsigned i = 0; i < own; ++i) {
        const unsigned count = node[base+6+i];
        if (count < 32 || count > 50 || a[i] >= 12 || (used & (1u << a[i]))) return false;
        used |= 1u << a[i];
    }
    unsigned group = 55+node[5]+19*profiles;
    for (unsigned i = 0; i < enemy; ++i) {
        if (node[base+18+i] > 256) return false;
        group += 4+node[base+18+i];
    }
    const auto operand = [&](unsigned at) {
        const std::uint64_t bits = a[at] | (std::uint64_t(a[at+1]) << 32);
        double value;
        static_assert(sizeof(value) == sizeof(bits));
        std::memcpy(&value,&bits,sizeof(bits));
        return value;
    };
    const auto valid = [](double x) { return x >= 0 && x <= 65535; };
    unsigned row = own, slot = 0, flown = 0, groups = 0;
    while (slot < own) {
        if (++groups > 3 || group > words || words-group < 6+maximum || size-row < 3) return false;
        const unsigned g = base+group, repeats = node[g+1], slots = node[g+2], length = node[g+4];
        if (!repeats || repeats > 2 || !slots || slots > 4 || slots > own-slot || a[row] != slots ||
            length < 6+maximum || length > words-group) return false;
        const double recon = operand(row+1);
        if (!valid(recon)) return false;
        row += 3;
        unsigned total = 0, initial = 0;
        for (unsigned i = 0; i < slots; ++i, ++slot) {
            if (size-row < 23) return false;
            const double aa = operand(row), bonus = operand(row+2);
            if (!valid(aa) || !valid(bonus) || a[row+4]) return false;
            for (unsigned n = 1; n <= 18; ++n)
                if (a[row+4+n] != std::floor(aa*std::sqrt(double(n))+bonus)) return false;
            initial += a[row+4+(node[base+6+slot]&31u)];
            total += a[row+4+18];
            row += 23;
        }
        if (total > 65535 || total >= size-row || a[row+total] > 65535) return false;
        for (unsigned sum = 0; sum <= total; ++sum)
            if (a[row+sum] != std::floor(sum*recon)) return false;
        // Full-strength dynamic air states must reproduce the node's own
        // resolveWave table for every reachable enemy power, not just zero.
        const unsigned ours = a[row+initial];
        for (unsigned ap = 0; ap <= maximum; ++ap) {
            const unsigned z = !ours && !ap ? 0 : ours >= 3*ap ? 1 : 2*ours >= 3*ap ? 3 :
                3*ours > 2*ap ? 5 : 3*ours > ap ? 7 : 10;
            if (node[g+5+ap] != z) return false;
        }
        row += total+1;
        group += length;
        flown += repeats;
    }
    return row == size && group == words && flown == waves;
}

// [waves, rid, slots, profiles, z, initial[4], sectionWords], followed by
// variable slot rows. The caller may append other tables before the seeds.
inline bool validateBase(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first) {
    if (t.size() < 7 || t[6] > t.size() || t[6] > 3670016 || !offset || offset < first ||
        offset > t[6] || t[6]-offset < 10 || !t[4] || t[4] > 6 || !t[5] || t[5] > 6) return false;
    if (t[1] == 5) return validateBaseWaves(t,offset,first);
    const unsigned waves = t[offset], rid = t[offset+1], slots = t[offset+2];
    const unsigned profiles = t[offset+3], size = t[offset+9];
    if (!waves || waves > 2 || !rid || rid > 3 || !slots || slots > 4 || !profiles || profiles > 6 ||
        t[offset+4] > 1 || size < 10 || size > t[6]-offset) return false;
    const unsigned end = offset+size;
    unsigned row = offset+10, seen = 0;
    for (unsigned i = 0; i < 4; ++i) {
        const unsigned count = t[offset+5+i];
        if (i >= slots) {
            if (count) return false;
            continue;
        }
        if (!count || count > 18 || end-row < 2+profiles*3) return false;
        const unsigned id = t[row];
        if (!id || id > 4 || (seen & (1u << id)) || t[row+1] > 0xc0000000u) return false;
        seen |= 1u << id;
        row += 2;
        for (unsigned j = 0; j < profiles; ++j, row += 3)
            if (t[row] > count || t[row+1] >= count || t[row+2] > count) return false;
        const unsigned pointers = 2*count*t[5];
        if (end-row < pointers) return false;
        for (unsigned j = 0; j < pointers; ++j) {
            const unsigned ptr = t[row++];
            if (!validDamage(t,ptr,first,offset)) return false;
        }
    }
    return row == end;
}
