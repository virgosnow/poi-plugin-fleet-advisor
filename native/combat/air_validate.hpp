#pragma once
#include <cstdint>
#include <vector>

// More tables may follow. Bound every read by the enclosing section and
// require all damage rows (including unused power modes) to precede this one.
inline bool validateAir(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first, unsigned end) {
    if (t.size() < 7 || t[6] > t.size() || t[6] > 3670016 || end > t[6] || offset < first || offset > end ||
        end-offset < 5 || !t[4] || t[4] > 6 || !t[5] || t[5] > (t[1] == 6 ? 12u : 6u)) return false;
    const unsigned n = t[4], slots = t[offset], recipes = t[offset+1], barrages = t[offset+2];
    if (!slots || slots > 36 || recipes > 64 || barrages > 6) return false;
    for (unsigned i = 3; i <= 4; ++i) {
        const unsigned dice = t[offset+i];
        if (dice && dice != 2 && dice != 5 && dice != 7 && dice != 9 && dice != 11) return false;
    }
    unsigned pos = offset+5;
    if (3*n+(recipes+1)*(5+n)+3*barrages > end-pos) return false;
    for (unsigned i = 0; i < n; ++i, pos += 3)
        if (t[pos] > 65535 || t[pos+2] > t[pos+1]) return false;
    for (unsigned i = 0; i <= recipes; ++i, pos += 5+n) {
        if (t[pos] >= n || t[pos+2] > 1 || t[pos+3] > 65535 || !t[pos+4] || t[pos+4] > 65536) return false;
        for (unsigned j = 0; j < n; ++j) if (t[pos+5+j] > 1310700) return false;
    }
    for (unsigned i = 0; i < barrages; ++i, pos += 3)
        if (t[pos] >= n || t[pos+2] > 1) return false;
    unsigned seen[6] = {};
    for (unsigned i = 0; i < slots; ++i) {
        if (end-pos < 3) return false;
        const unsigned enemy = t[pos], slot = t[pos+1], capacity = t[pos+2];
        if (enemy >= t[5] || enemy >= 6 || slot >= 6 || capacity > 256 || (seen[enemy] & (1u << slot))) return false;
        seen[enemy] |= 1u << slot;
        pos += 3;
        const unsigned size = 2*n*capacity;
        if (size > end-pos) return false;
        for (unsigned j = 0; j < size; ++j) {
            const unsigned ptr = t[pos++];
            if (!validDamage(t,ptr,first,offset)) return false;
        }
    }
    return pos-offset <= 262144;
}

inline bool validateAir(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first) {
    return t.size() >= 7 && validateAir(t,offset,first,t[6]);
}
