#pragma once
#include <cstdint>
#include <vector>

inline bool validateLaunch(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first) {
    if (t.size() < 7 || t[6] > t.size() || t[6] > 3670016 || offset < first || offset > t[6] ||
        t[6]-offset < 2 || !t[4] || t[4] > 6 || !t[5] || t[5] > (t[1] == 6 ? 12u : 6u)) return false;
    const unsigned slots = t[offset], size = t[offset+1], n = t[5];
    if (slots > 6*t[4] || size < 2 || size > t[6]-offset) return false;
    const unsigned end = offset+size;
    // Slot counts are local to a phase: a jet may launch again in ordinary air.
    unsigned counts[6] = {}, row = offset+2;
    for (unsigned i = 0; i < slots; ++i) {
        if (end-row < 4) return false;
        const unsigned id = t[row], modes = t[row+1];
        if (id >= t[4] || ++counts[id] > 6 || !modes || modes > 2 ||
            t[row+2] != 0xc0000000u || t[row+3] > t[row+2]) return false;
        row += 4;
        if (modes*n > end-row) return false;
        for (unsigned m = 0; m < modes; ++m, row += n) {
            // The kernel tests the first pointer before drawing a target.
            for (unsigned j = 0; j < n; ++j) {
                const unsigned ptr = t[row+j];
                if (!t[row]) {
                    if (ptr) return false;
                } else if (!validDamage(t,ptr,first,offset)) return false;
            }
        }
    }
    return row == end;
}
