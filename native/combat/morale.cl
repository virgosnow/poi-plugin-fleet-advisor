static inline void advanceCondition(uint* conditions, Input t, const uint* before, const Battle* b, uint kind) {
    const uint own = t[4], foes = t[5];
    uint bonus = 0, mvp = 0;
    if (kind == 2) {
        bonus = 4;
        for (uint i = 0; i < own; ++i) {
            if (before[i] != b->hp[i]) bonus = 0;
        }
    } else {
        uint sunk = 0, survived = 1, best = 0;
        for (uint i = 0; i < foes; ++i) sunk += b->hp[6+i] == 0;
        for (uint i = 0; i < own; ++i) {
            if (!b->hp[i]) survived = 0;
            // All zeroes favor the flagship; a positive tie has no confirmed MVP.
            if (b->mvp[i] > best) {
                best = b->mvp[i];
                mvp = i;
            } else if (best && b->mvp[i] == best) mvp = own;
        }
        if (foes && survived) {
            if (sunk == foes) bonus = 4;
            else if (foes > 1 && sunk >= foes*2/3) bonus = 3;
            else if (!b->hp[6]) bonus = 2;
        }
    }
    for (uint i = 0; i < own; ++i) {
        uint value = conditions[i];
        if (value > 100) continue;
        const uint cost = kind == 1 ? 2 : (value < 30 ? 9 : 3) + (b->followup ? 2 : 0);
        value = (value > cost ? value-cost : 0) + bonus + (bonus && i == 0 ? 3 : 0) + (i == mvp ? 10 : 0);
        conditions[i] = value > 100 ? 100 : value;
    }
}
