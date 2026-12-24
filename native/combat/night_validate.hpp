#pragma once

// Validate the contiguous night block independently of any following day,
// launch or seed data. Only damage pointers may point outside this block.
inline bool validateNight(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first) {
    if (t.size() < 68 || t[6] > t.size() || offset < first || offset > t[6] || t[6]-offset < 18 ||
        t[offset] < 18 || t[offset] > t[6]-offset || !t[4] || !t[5] || t[4] > 6 || t[5] > 6) return false;
    const unsigned end = offset+t[offset], states = t[offset+1];
    unsigned pos = offset+18;
    if (states > 16 || states > end-pos) return false;
    for (unsigned i = 0; i < states; ++i) if (t[pos++] > 3) return false;
    for (unsigned side = 0; side < 2; ++side) {
        const unsigned count = t[offset+2+side], variants = t[offset+4+side];
        if (count > 36 || (!states && count) || 4*count > end-pos || !variants || variants > 4) return false;
        unsigned next = 1;
        for (unsigned i = 0; i < count; ++i, pos += 4) {
            const unsigned id = t[pos], bonus = t[pos+3];
            if ((id != 12 && (id < 6*side || id >= 6*side+t[4+side])) || t[pos+2] > 1 ||
                (t[pos+2] && t[pos+1]) || !bonus || bonus > next || bonus >= variants) return false;
            if (bonus == next) ++next;
        }
        if (next != variants) return false;
    }
    for (unsigned id = 0; id < 12; ++id) {
        const unsigned side = id/6, rel = t[offset+6+id];
        if (id%6 >= t[4+side]) {
            if (rel) return false;
            continue;
        }
        if (pos >= end || rel != pos-offset) return false;
        const unsigned tests = t[pos++], n = t[5-side], shots = 2*n*t[offset+4+side];
        if (tests > 13 || (1+tests)*(3+3*shots) > end-pos) return false;
        for (unsigned mode = 0; mode <= tests; ++mode) {
            const unsigned hits = t[pos+2];
            if (t[pos+1] > 1 || (t[pos+1] && t[pos]) || hits > 4 ||
                (mode == tests && (t[pos] || t[pos+1] || hits > 1))) return false;
            pos += 3;
            for (unsigned j = 0; j < shots; ++j, pos += 3) {
                const unsigned ptr = t[pos+2], target = 6*(1-side)+j%n;
                if (!hits || (t[8+5*target+2] & (4u|256u))) {
                    if (t[pos] || t[pos+1] || ptr) return false;
                } else if (t[pos+1] > t[pos] || !validDamage(t,ptr,first,offset)) return false;
            }
        }
    }
    return pos == end;
}
