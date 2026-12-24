// Versions 3–5 share the first 17 words of the day directory:
// launches, second round, air state, salvo, already used, 12 spotting lists.
static inline uint dayRoll(Input t, Battle* b, uint row) {
    uint roll = draw(b);
    return t[row+1] || roll < t[row];
}

// Spotting rolls happen after selection. A double keeps its original target.
static inline uint spotting(Input t, Battle* b, uint day, uint id, uint victim, uint tier, uint code) {
    uint row = t[day+5+id];
    if (t[1] == 5 && t[day+2] == 7) {
        const uint map = t[day+21]+1+b->airState*12;
        row = t[map+id];
        if (row && id >= 6) row = t[row+b->wiped[id-6]];
    } else if (t[1] >= 4 && id >= 6 && t[day+28+id-6])
        row = t[t[day+28+id-6]+b->wiped[id-6]];
    if (!row || tier == 2) return 0;
    uint count = t[row++], n = id < 6 ? t[5] : t[4];
    for (uint i = 0; i < count; ++i, row += 4+6*n) {
        if (!dayRoll(t,b,row)) continue;
        mark(b,2,code + 1024*t[row+2]);
        uint shot = row+4+3*(tier*n+victim%6);
        for (uint j = 0; j < t[row+3] && b->hp[victim]; ++j)
            strike(t,b,id,victim,shot,t[shot+2]);
        return 1;
    }
    return 0;
}

// The HP gate includes every participant. Failure leaves the flagship turn
// intact and permits a later retry. Unlike doubles, salvo hits reselect.
static inline uint salvo(Input t, Battle* b, uint day, uint night, uint second) {
    uint spec = t[day+3];
    if (!spec || t[day+4] || b->priorSpecial || b->fired || (night && (!t[spec+2] || b->hp[0]*4 <= t[ship(0)]))) return 0;
    for (uint i = 0; i < t[4]; ++i) if (b->hp[i] < t[spec+4+i]) return 0;
    if (!dayRoll(t,b,spec)) return 0;
    // JS ownTurn rolls BEFORE testing for a surviving surface ship. Once
    // activated, the salvo counts even if some later shots have no target.
    uint surface = 0, subs = 0;
    for (uint k = 0; k < t[5]; ++k) if (b->hp[6+k]) {
        if (t[ship(6+k)+2] & 4u) subs |= 1u << k;
        else surface |= 1u << k;
    }
    if (!surface) return 0;
    b->fired = 1;
    uint width = t[5]*3, row = spec+10;
    for (uint i = 0; i < t[spec+3]; ++i, row += 2+width*(1+t[spec+2])) {
        uint id = t[row], divert = t[ship(id)+2] & (night ? 16u : 8u);
        if (night && b->hp[id]*4 <= t[ship(id)]) continue;
        for (uint j = 0; j < t[row+1]; ++j) {
            // pickTarget can divert a participant to a submarine, but fire
            // retains the supplied shelling/night power, hit and critical.
            uint targets = divert && subs ? subs : surface, live[6], count = 0;
            if (!targets) break;
            for (uint k = 0; k < t[5]; ++k) if (targets & (1u << k)) live[count++] = k;
            uint target = live[pick(b,count)], shot = row+2+night*width+3*target;
            if (!t[shot+2]) continue;
            mark(b,night ? 3 : 2,1+id*8+target+(night ? 128 : second*512));
            strike(t,b,id,6+target,shot,t[shot+2]);
            if (!b->hp[6+target]) {
                surface &= ~(1u << target);
                subs &= ~(1u << target);
            }
        }
    }
    return 1;
}
