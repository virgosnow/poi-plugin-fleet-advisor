// Jet, LBAS, fleet air control and launch eligibility share the same Battle.
// enemyCounts remains the post-base snapshot used by the JS diagnostic.
static inline void dynamicAir(Input t, Battle* b, uint d) {
    const uint base = t[d], launch = t[d+1], jet = t[d+2], air = t[d+3], joint = t[1] == 6;
    if (jet) jetLaunch(t,b,jet);
    if (base) advancedBaseWaves(t,b,base);
    uint start = d+8+t[d+5], row = start, power = 0;
    for (uint i = 0; i < t[d+4]; ++i) {
        const uint shipId = t[row], src = t[row+3], count = src ? b->enemyCounts[src-1] : t[row+2];
        if (b->hp[6+shipId]) power += t[row+5+count];
        if (src && !count) b->wiped[shipId] |= 1u << t[row+1];
        row += 6+t[row+2];
    }
    const uint state = t[d+7+power], mapping = row;
    b->airState = state;
    if (state) mark(b,0,768+state);
    if (state >= 5) {
        row = start;
        for (uint i = 0; i < t[d+4]; ++i) {
            const uint id = t[row], src = t[row+3], count = src ? b->enemyCounts[src-1] : t[row+2];
            if (t[row+4] && count && b->hp[6+id]) {
                const uint dice = state == 5 ? 5 : 2;
                uint a = pick(b,dice);
                uint c = pick(b,dice);
                if (count*(7*a+13*c)/200 >= count) b->wiped[id] |= 1u << t[row+1];
            }
            row += 6+t[row+2];
        }
    }
    if (!air) { friendlyLaunch(t,b,launch); return; }
    const uint n = t[4], slots = t[air], targets = air+5, none = targets+3*n, width = 5+n;
    const uint rockets = none+(t[air+1]+1)*width, begin = rockets+3*t[air+2];
    uint survivors[36];
    for (uint stage = 0; stage < t[d+6]; ++stage) {
        uint live[6], count = 0, eligible = 0, attackers = 0, slot = begin;
        for (uint i = 0; i < n; ++i) if (b->hp[i]) live[count++] = i;
        for (uint j = 0; j < slots; ++j) {
            const uint id = t[slot];
            if (b->hp[6+id]) eligible |= 1u << id;
            attackers |= 1u << id;
            slot += 3+2*n*t[slot+2];
        }
        // The reference's combined phase still intercepts a previously sunk
        // launcher's slots, but canAct prevents that ship's targeting roll.
        const uint active = joint ? attackers : eligible;
        uint ci = none, mask = 0;
        if (active && count) {
            for (uint k = none+width; k < rockets; k += width)
                if (b->hp[t[k]] && airRoll(t,b,k)) { ci = k; break; }
            for (uint k = rockets; k < begin; k += 3) {
                const uint pos = t[k];
                if (!b->hp[pos]) continue;
                const uint fired = airRoll(t,b,k);
                mask |= fired << pos;
                mark(b,stage,100+pos*2+fired);
            }
        }
        if (!stage) friendlyLaunch(t,b,launch);
        if (!active || !count) continue;
        const uint dice = state == 2 ? 11 : state == 3 ? 9 : state == 4 ? 7 : state == 5 ? 5 : state == 6 ? 2 : t[air+3+stage];
        slot = begin;
        for (uint j = 0; j < slots; ++j) {
            const uint enemy = t[slot], index = t[slot+1], capacity = t[slot+2], ptr = slot+3;
            slot = ptr+capacity*2*n;
            if (!(active & (1u << enemy))) continue;
            const uint src = t[mapping+j];
            const uint before = stage ? survivors[j] : src ? b->enemyCounts[src-1] : capacity;
            const uint defender = live[pick(b,count)], weight = t[targets+3*defender];
            uint remaining = before;
            if (remaining) {
                if (dice) {
                    uint a = pick(b,dice);
                    uint c = pick(b,dice);
                    remaining -= remaining*(7*a+13*c)/200;
                }
                uint down = t[ci+4];
                if (draw(b) < 0x80000000u) down += remaining*weight/(joint ? 500u : 400u);
                if (draw(b) < 0x80000000u) down += t[ci+5+defender];
                remaining = remaining > down ? remaining-down : 0;
            }
            survivors[j] = remaining;
            if (!remaining) b->wiped[enemy] |= 1u << index;
            const uint mode = pick(b,2);
            mark(b,stage,200+defender*64+enemy*8+index);
            mark(b,stage,before*65536+remaining);
            mark(b,stage,t[ci+3]);
            if (!(eligible & (1u << enemy))) continue;
            const uint victim = live[pick(b,count)];
            if (remaining) {
                const uint id = 6+enemy;
                mark(b,stage,joint ? 1+id*16+victim+7*512 : 1+id*8+victim);
                if (!(mask & (1u << victim)))
                    strike(t,b,id,victim,targets+3*victim+1,t[ptr+((remaining-1)*2+mode)*n+victim]);
            }
        }
    }
}
