#pragma once

// Damage rows precede this table. Later phase tables may occupy the gap
// between its end and the day directory (CONTROL+1 points to that directory).
inline bool validateGround(const std::vector<std::uint32_t>& t, unsigned offset, unsigned first) {
    constexpr unsigned control = 68+6*12*3*6*4+12*3;
    const unsigned day = t[control+1], stride = t[1] == 5 ? 14 : 5;
    if (offset < first || day > t[6] || offset > day || 36*stride > day-offset ||
        (stride == 5 && t[control])) return false;
    // validateDay checked the night block. Its own variant count bounds all
    // device contact indices, even when a malformed frame has no eligible rows.
    const unsigned contact = t[day+18];
    if (contact && (contact >= offset || offset-contact < 18 || t[contact] > offset-contact)) return false;
    const unsigned variants = contact ? t[contact+4] : 1;
    if (!variants || variants > 4 || 36*(stride+4*(variants-1)) > day-offset) return false;
    auto empty = [&](unsigned pos, unsigned n) {
        for (unsigned i = 0; i < n; ++i) if (t[pos+i]) return false;
        return true;
    };
    auto damageRows = [&](unsigned pos, unsigned n) {
        for (unsigned i = 0; i < n; ++i) {
            const unsigned ptr = t[pos+i];
            if (!validDamage(t,ptr,first,offset)) return false;
        }
        return true;
    };
    for (unsigned pair = 0; pair < 36; ++pair) {
        const unsigned row = offset+stride*pair, target = pair%6;
        for (unsigned v = 1; v < variants; ++v) {
            const unsigned ptr = offset+36*stride+4*((v-1)*36+pair);
            if (!(t[row+5] ? damageRows(ptr,2) : empty(ptr,2)) ||
                !(t[row+9] ? damageRows(ptr+2,2) : empty(ptr+2,2))) return false;
        }
        if (pair/6 >= t[4] || target >= t[5] || !(t[8+(6+target)*5+2] & 256u)) {
            if (!empty(row,stride)) return false;
            continue;
        }
        if (!t[row] || t[control] == 1) {
            if (!empty(row,5)) return false;
        } else if (t[row+1] > t[row] || !damageRows(row+2,3)) return false;
        if (stride == 5) continue;
        const unsigned night = row+5;
        if (!t[night] || !t[control]) {
            if (!empty(night,9)) return false;
            continue;
        }
        if (t[night+1] > t[night] || !damageRows(night+2,2)) return false;
        const unsigned test = t[night+4];
        if (!test) {
            if (!empty(night+5,4)) return false;
        } else if (test > 2 || (test == 2 && t[night+5]) || !t[night+6] || t[night+6] > 3 ||
                   !damageRows(night+7,2)) return false;
    }
    return true;
}
