// See compileAir in air.cjs. The host validates all row widths and capacities.
static inline uint airRoll(Input t, Battle* b, uint row) {
    uint roll = draw(b);
    return t[row+2] || roll < t[row+1];
}

static inline uint airIntercept(Battle* b, uint count, uint dice, uint weight, uint fixedLoss, uint guaranteed) {
    if (!count) return 0;
    if (dice) {
        uint a = pick(b,dice);
        uint c = pick(b,dice);
        // Exact .035/.065 floor, equivalent to the JS epsilon for count <= 256.
        count -= count*(7*a+13*c)/200;
    }
    uint loss = guaranteed;
    if (draw(b) < 0x80000000u) loss += count*weight/400;
    if (draw(b) < 0x80000000u) loss += fixedLoss;
    return count > loss ? count-loss : 0;
}

static inline void airCombat(Input t, Battle* b, uint offset, uint rounds, uint friendlyOffset) {
    const uint n = t[4], slots = t[offset], recipes = t[offset+1], barrages = t[offset+2];
    const uint targets = offset+5, none = targets+3*n, width = 5+n;
    const uint rockets = none+(recipes+1)*width;
    uint survivors[36];
    for (uint stage = 0; stage < rounds; ++stage) {
        uint live[6], count = 0;
        for (uint i = 0; i < n; ++i) if (b->hp[i]) live[count++] = i;
        if (!count) return;
        uint surface[6], available = airSurfaceTargets(t,live,count,surface);
        uint ci = none, mask = 0;
        for (uint row = none+width; row < rockets; row += width) {
            if (b->hp[t[row]] && airRoll(t,b,row)) { ci = row; break; }
        }
        uint slot = rockets;
        for (uint j = 0; j < barrages; ++j, slot += 3) {
            uint pos = t[slot];
            if (!b->hp[pos]) continue;
            uint active = airRoll(t,b,slot);
            mask |= active << pos;
            mark(b,stage,100+pos*2+active);
        }
        // With no prior jets or land bases every enemy launch here was live
        // at volley start. Do not recheck enemy HP after friendly strikes.
        if (friendlyOffset) friendlyLaunch(t,b,friendlyOffset);
        for (uint j = 0; j < slots; ++j) {
            uint enemy = t[slot], index = t[slot+1], capacity = t[slot+2];
            uint before = stage ? survivors[j] : capacity;
            uint defender = live[pick(b,count)];
            uint remaining = airIntercept(b,before,t[offset+3+stage],t[targets+3*defender],
                                          t[ci+5+defender],t[ci+4]);
            survivors[j] = remaining;
            if (!remaining) b->wiped[enemy] |= 1u << index;
            // Even [0,0] powers consume both power and target draws. Only the
            // interception rolls above disappear when a slot starts empty.
            uint mode = pick(b,2);
            mark(b,stage,200+defender*64+enemy*8+index);
            mark(b,stage,before*65536+remaining);
            mark(b,stage,t[ci+3]);
            uint victim = available ? surface[pick(b,available)] : 0;
            if (available && remaining) {
                uint id = 6+enemy, target = targets+3*victim;
                mark(b,stage,1+id*8+victim);
                if (!(mask & (1u << victim))) {
                    uint ptr = slot+3+((remaining-1)*2+mode)*n+victim;
                    strike(t,b,id,victim,target+1,t[ptr]);
                }
            }
            slot += 3+capacity*2*n;
        }
    }
}
