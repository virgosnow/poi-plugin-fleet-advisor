#pragma once

// Called after directory bounds and ship counts have been checked. Incoming
// ASW reuses ordinary actions, never a second table or an opening enemy turn.
inline bool validateSubmarines(const std::vector<std::uint32_t>& t, unsigned control) {
    unsigned subs = 0;
    for (unsigned j = 0; j < t[4]; ++j) {
        const unsigned flags = t[10+5*j];
        if (!(flags & 4u)) continue;
        if (flags & ~7u) return false;
        subs |= 1u << j;
    }
    if (!subs) return true;
    if (t[1] != 3 && t[1] != 4) return false;
    const unsigned mode = t[control], day = t[control+1];
    if (t[day+3] || (t[1] == 4 && (t[day+19] || t[day+20]))) return false;
    for (unsigned i = 0; i < t[5]; ++i) {
        const unsigned id = i+6, flags = t[10+5*id];
        if (flags & (4u|256u)) return false;
        if ((flags & 32u) && ((flags & 16u) || t[1] != 4)) return false;
        for (unsigned phase = 0; phase < 6; ++phase) {
            const bool active = (phase == 2 && mode != 1 && (flags & 8u)) ||
                                (phase == 4 && mode && (flags & 16u));
            for (unsigned tier = 0; tier < 3; ++tier) {
                const unsigned row = 68+((phase*12+id)*3+tier)*24;
                for (unsigned j = 0; j < t[4]; ++j) if (subs & (1u << j)) {
                    const bool expected = active && !(phase == 4 && tier == 2);
                    if (t[row+4*j] != (expected ? 2u : 0u)) return false;
                }
            }
        }
    }
    return true;
}
