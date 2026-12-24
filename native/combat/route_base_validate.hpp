#pragma once
#include <cstdint>
#include <vector>

// The ordinary node validator owns the damage pointers. Check the route-only
// mapping, power masks and AA curves against that node's v4 base section.
inline bool validateRouteBase(const std::vector<std::uint32_t>& table,
                              const std::vector<std::uint32_t>& data, unsigned pos, unsigned size) {
    constexpr unsigned control = 8+12*5+6*12*3*6*4+12*3;
    if (table.size() < control+2 || table[1] != 4 || table[6] > table.size() ||
        pos > data.size() || size > data.size()-pos) return false;
    const unsigned day = table[control+1];
    if (day < control+2 || day > table[6] || table[6]-day != 34 || !table[5] || table[5] > 6) return false;
    const unsigned base = table[day+20];
    if (base < control+2 || base > day || day-base < 10) return false;
    const unsigned slots = table[base+2], profiles = table[base+3], words = table[base+9];
    if (!slots || slots > 4 || !profiles || profiles > 6 || size != 8+19*profiles ||
        words < 10 || words > day-base) return false;
    const auto* appendix = data.data()+pos;
    for (unsigned j = 0; j < profiles; ++j) {
        const auto* aa = appendix+8+19*j;
        if (aa[0] > 18) return false;
        for (unsigned n = 1; n <= 18; ++n)
            if (aa[n] > n || (n > 1 && (aa[n] < aa[n-1] || aa[n]-aa[n-1] > 1))) return false;
    }
    unsigned used = 0, z = 0, row = base+10;
    const unsigned end = base+words;
    for (unsigned i = 0; i < 4; ++i) {
        const unsigned index = appendix[i], mask = appendix[4+i], count = table[base+5+i];
        if (i >= slots) {
            if (index || mask || count) return false;
            continue;
        }
        if (index >= 12 || (used & (1u << index)) || !count || count > 18) return false;
        used |= 1u << index;
        // Positive power at n planes implies positive power at n+1. Zero
        // and counts above this slot's original complement have no flag.
        if ((mask & 1u) || (mask >> (count+1))) return false;
        for (unsigned n = 1; n < count; ++n)
            if ((mask & (1u << n)) && !(mask & (1u << (n+1)))) return false;
        z |= (mask >> count) & 1u;
        const unsigned stride = 2+3*profiles+2*table[5]*count;
        if (stride > end-row) return false;
        for (unsigned j = 0; j < profiles; ++j) {
            const auto* aa = appendix+8+19*j;
            const unsigned old = row+2+3*j;
            if (table[old] != aa[count] || table[old+1] != (count > 1 ? aa[count-1] : 0) ||
                table[old+2] != (aa[0] < count ? aa[0] : count)) return false;
        }
        row += stride;
    }
    return row == end && z == table[base+4];
}
