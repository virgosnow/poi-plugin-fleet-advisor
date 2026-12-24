#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>

// Day fit for destroyers and coastal escorts. The JS classifier retains the
// name/alias and exceptional mixed-gun rules. Compute every possible count
// once, including the increment for adding one more matching gun. Expansion
// included, no ship has more than six positions. Never subtract rounded deltas.
inline void appendGunFits(std::vector<int32_t>& out) {
    static_assert(sizeof(double) == 2*sizeof(int32_t));
    for (int coefficient : {0, 3, 4, 5}) {
        double previous = 0;
        for (int count = 0; count <= 6; ++count) {
            const double total = coefficient * std::sqrt(static_cast<double>(count));
            const double row[] = {total, total-previous};
            const auto offset = out.size();
            out.resize(offset+4);
            std::memcpy(out.data()+offset,row,sizeof(row));
            previous = total;
        }
    }
}
