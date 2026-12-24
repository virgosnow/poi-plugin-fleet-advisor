// FAC1 v6. Actors 0..5 are friendly; 6..17 are main followed by escort.
// Trace tags are chronological except air (7). The three shelling rounds
// share one power table but differ in firing order and target components.
#define UNION_ACTIONS (49+18*6)
#define UNION_AIR (UNION_ACTIONS+6*18*3*12*3)
static inline uint unionShip(uint id) { return 49+id*6; }
static inline void unionShuffle(Input t, Battle* b, uint base, uint n, uint* order) {
    for (uint j = 0; j < n; ++j) order[j] = t[unionShip(base+j)+1];
    for (uint start = 0; start < n;) {
        uint end = start+1;
        while (end < n && t[unionShip(base+end)+2] == t[unionShip(base+start)+2]) ++end;
        for (uint i = end-1; i > start; --i) {
            uint j = start+pick(b,i-start+1), temp = order[j];
            order[j] = order[i]; order[i] = temp;
        }
        start = end;
    }
}
static inline uint unionHeader(Input t) { return t[48] > 72 ? t[48] & 0xffffffu : 0; }
static inline void unionAttack(Input t, Battle* b, uint tag, uint id, uint victim, uint row, uint hits) {
    if (!t[row+2]) return;
    uint target = victim-(id < 6 ? 6 : 0);
    mark(b,tag == 2 || tag == 4 || tag == 5 ? 2 : tag == 6 ? 3 : tag == 7 ? 0 : tag,
         1+id*16+target+tag*512);
    for (uint j = 0; j < hits && b->hp[victim]; ++j) strike(t,b,id,victim,row,t[row+2]);
}
// A contact state is sampled once, even if the selected component is empty.
// Surviving scouts are checked across the entire fleet, not just that component.
static inline void unionContact(Input t, Battle* b, uint night) {
    uint n = t[night];
    if (!n) return;
    uint mask = t[night+23+(n > 1 ? pick(b,n) : 0)], pos = night+23+n;
    for (uint side = 0; side < 2; ++side) {
        uint end = pos+4*t[night+1+side];
        if (mask & (1u << side)) for (; pos < end; pos += 4) {
            if (t[pos] != 18 && !b->hp[t[pos]]) continue;
            if (dayRoll(t,b,pos+1)) { b->contact[side] = t[pos+3]; break; }
        }
        pos = end;
    }
}
// Day and night both test conditional modes AFTER drawing a target. Only
// night has a final unconditional row, indexed by contact and damage tier.
static inline uint unionMode(Input t, Battle* b, uint h, uint tag, uint id, uint victim, uint tier) {
    uint side = id >= 6, n = t[5-side], night = tag == 6, row = 0, bonus = 0, bonuses = 1;
    if (night) {
        uint p = t[h+4];
        row = t[p+5+id]; bonus = b->contact[side]; bonuses = t[p+3+side];
    } else if (!side) row = t[h+17+7*id+b->airState];
    else if (b->airState >= 5) {
        uint variants = t[h+59+2*(id-6)+b->airState-5];
        if (variants) row = t[variants+(b->wiped[id-6]&63u)];
    }
    if (!row) return 0;
    uint tests = t[row++], width = 3+6*bonuses*n;
    for (uint i = 0; i < tests+night; ++i, row += width) {
        if (i < tests && !dayRoll(t,b,row)) continue;
        uint hits = t[row+2];
        if (hits == 4) hits = 1+(draw(b) < 0x80000000u);
        uint k = row+3+3*((2*bonus+tier)*n+victim-(side ? 0 : 6));
        if (hits) unionAttack(t,b,tag,id,victim,k,hits);
        return 1;
    }
    return 0;
}
// Each salvo strike reselects from the current component. Unlike normal
// turns, diverting to a sub does not change the supplied attack's phase.
static inline uint unionSalvo(Input t, Battle* b, uint h, uint tag, uint start, uint end) {
    uint spec = t[h+1], night = tag == 6;
    if (!spec || t[h+2] || b->priorSpecial || b->fired || (night && !t[spec+2])) return 0;
    for (uint i = 0; i < t[4]; ++i) if (b->hp[i] < t[spec+4+i]) return 0;
    if (!dayRoll(t,b,spec)) return 0;
    uint subs = 0, surface = 0;
    for (uint j = start; j < end; ++j) if (b->hp[j]) {
        if (t[unionShip(j)] & 2u) subs |= 1u << j;
        else surface |= 1u << j;
    }
    if (!surface) return 0;
    b->fired = 1;
    uint width = t[5]*3, row = spec+10;
    for (uint i = 0; i < t[spec+3]; ++i, row += 2+width*(1+t[spec+2])) {
        uint id = t[row], flags = t[unionShip(id)];
        if (night ? b->hp[id]*4 <= t[28+id] : (flags & 64u)) continue;
        for (uint j = 0; j < t[row+1]; ++j) {
            uint mask = (flags & (night ? 8u : 4u)) && subs ? subs : surface;
            if (!mask) break;
            uint count = 0, live[12];
            for (uint k = start; k < end; ++k) if (mask & (1u << k)) live[count++] = k;
            uint victim = live[pick(b,count)];
            unionAttack(t,b,tag,id,victim,row+2+night*width+3*(victim-6),1);
            if (!b->hp[victim]) { subs &= ~(1u << victim); surface &= ~(1u << victim); }
        }
    }
    return 1;
}
// For simultaneous phases 'before' governs both eligibility and targeting,
// but a victim already sunk in this volley consumes no further hit rolls.
static inline void unionFire(Input t, Battle* b, const uint* before, uint tag,
                             uint id, uint start, uint end, uint air) {
    uint hp = before[id], maxHp = t[28+id], shipRow = unionShip(id), flags = t[shipRow];
    uint tier = hp*4 <= maxHp ? 2 : hp*2 <= maxHp ? 1 : 0;
    uint shell = tag == 2 || tag == 4 || tag == 5, night = tag == 6;
    if (!hp || (tag == 3 && tier) || (night && tier == 2) ||
        ((shell || !tag) && (flags & 64u))) return;
    uint asw = !tag, live[12], count = 0;
    if ((shell && (flags & 4u)) || (night && (flags & 8u))) {
        for (uint j = start; j < end; ++j)
            if (before[j] && (t[unionShip(j)] & 2u)) asw = 1;
    }
    uint h = unionHeader(t);
    if (!asw && (flags & 16u)) {
        if (shell && tier >= ((flags & 32u) ? 2u : 1u)) return;
        if (night && id < 6 && !(flags & (h ? 128u : 32u)) && tier) return;
        if (h && shell && id >= 6) {
            uint mask = t[h+5+id-6];
            if (mask && (mask == 64 || !(mask & ~b->wiped[id-6]))) return;
        }
    }
    if (h && !id && !asw && (shell || night) && unionSalvo(t,b,h,tag,start,end)) return;
    for (uint j = start; j < end; ++j)
        if (before[j] && ((t[unionShip(j)] >> 1) & 1u) == asw) live[count++] = j;
    if (!count) return;
    uint victim = live[pick(b,count)], target = victim-(id < 6 ? 6 : 0), hits = 1;
    if (h && !asw && (shell || night) && tier < 2 && unionMode(t,b,h,tag,id,victim,tier)) return;
    uint stage = shell ? 2 : night ? 4 : tag;
    if (night && !asw && t[shipRow+3]) {
        uint roll = draw(b);
        if (t[shipRow+3] == 2 || roll < t[shipRow+4]) {
            stage = 5; hits = t[shipRow+5];
            if (!hits) hits = 1+(draw(b) < 0x80000000u);
        }
    }
    uint k = air ? air+3*target : UNION_ACTIONS+(((stage*18+id)*3+tier)*12+target)*3;
    unionAttack(t,b,tag,id,victim,k,hits);
}
static inline void unionVolley(Input t, Battle* b, uint tag) {
    uint before[18];
    for (uint i = 0; i < 18; ++i) before[i] = b->hp[i];
    if (tag == 7) {
        uint k = UNION_AIR, h = unionHeader(t), launches = h ? t[h+3] : t[48];
        for (uint i = 0; i < launches; ++i) {
            uint id = t[k], modes = t[k+1], mode = k+2+37*pick(b,modes);
            if (!t[mode]) unionFire(t,b,before,tag,id,id < 6 ? 6 : 0,id < 6 ? 6+t[5] : t[4],mode+1);
            k += 2+37*modes;
        }
        return;
    }
    for (uint i = 0; i < t[4]; ++i) unionFire(t,b,before,tag,i,6,6+t[5],0);
    for (uint i = tag == 1 ? 6 : 6+t[8]; i < 6+t[5]; ++i) unionFire(t,b,before,tag,i,0,t[4],0);
}
// Only the first escort/main rounds are shuffled. Round two uses the main
// attackers in slot order and lets friendly guns select either component.
static inline void unionRound(Input t, Battle* b, uint tag, uint start, uint n,
                              const uint* own, const uint* enemy) {
    uint shuffled = tag == 2 || tag == 4;
    for (uint j = 0; j < t[4] || j < n; ++j) {
        // The shuffled component rounds stop immediately once cleared. The
        // second and night rounds can still consume a failed activation roll.
        if (shuffled && unionHeader(t)) {
            uint alive = 0;
            for (uint k = start; k < start+n; ++k) alive |= b->hp[k];
            if (!alive) break;
        }
        if (j < t[4]) unionFire(t,b,b->hp,tag,shuffled ? own[j] : j,start,tag == 5 ? 6+t[5] : start+n,0);
        if (j < n) unionFire(t,b,b->hp,tag,shuffled ? enemy[j] : start+j,0,t[4],0);
    }
}
static inline Battle combinedFight(Input t, uint seed, const Journey* route, uint routeBase) {
    Battle b = {0};
    b.rng = seed ? seed : 0x9e3779b9u;
    uint mainCount = t[8], escortCount = t[5]-mainCount, escortStart = 6+mainCount;
    for (uint i = 0; i < 18; ++i) b.hp[i] = t[10+i];
    uint h = unionHeader(t);
    if (route) {
        b.sparse = route->sparse;
        b.hasArrival = route->arrival;
        b.priorSpecial = route->special;
        for (uint i=0;i<12;++i) b.carryBase[i] = route->base[i];
        for (uint i=0;i<3;++i) b.wavePower[i] = route->wavePower[i];
        if (routeBase) prepareJourneyBase(t,&b,t[t[h]],routeBase);
    }
    for (uint i = 0; i < t[4]; ++i) {
        if (route) {
            b.hp[i] = route->hp[i];
            uint c = route->conditions[i];
            b.moraleOffset[i] = t[6]*(c<29 ? 0 : c<33 ? 1 : c<50 ? 2 : c<53 ? 3 : 4);
            if (c<=19) b.redMask |= 1u<<i;
        } else b.redMask |= (t[unionShip(i)] & 1u) << i;
        b.stopped |= b.hp[i]*4 <= t[28+i];
    }
    if (b.stopped) {
        if (t[48] >> 31) advancedBaseWaves(t,&b,t[t[h]]);
        b.severe = 1; return b;
    }
    uint own[6], escort[6], mainOrder[6];
    if (h && t[h]) dynamicAir(t,&b,t[h]);
    else if (t[48]) unionVolley(t,&b,7);
    unionShuffle(t,&b,0,t[4],own);
    for (uint j = 0; j < t[4]; ++j) unionFire(t,&b,b.hp,0,own[j],escortStart,6+t[5],0);
    unionVolley(t,&b,1);
    unionShuffle(t,&b,0,t[4],own);
    unionShuffle(t,&b,escortStart,escortCount,escort);
    unionShuffle(t,&b,6,mainCount,mainOrder);
    unionRound(t,&b,2,escortStart,escortCount,own,escort);
    unionVolley(t,&b,3);
    unionRound(t,&b,4,6,mainCount,own,mainOrder);
    if (t[46]) unionRound(t,&b,5,6,mainCount,own,mainOrder);
    if (t[9]) {
        // combinedNightTarget uses 1/0.7/0 by damage tier plus flagship
        // survival. Compare in tenths; a wiped main always selects escort.
        uint mainAlive = 0, escortAlive = 0, score = b.hp[escortStart] ? 10 : 0;
        for (uint i = 6; i < escortStart; ++i) mainAlive |= b.hp[i] != 0;
        for (uint i = escortStart; i < 6+t[5]; ++i) {
            escortAlive |= b.hp[i] != 0;
            score += b.hp[i]*2 > t[28+i] ? 10 : b.hp[i]*4 > t[28+i] ? 7 : 0;
        }
        b.nightTarget = !mainAlive || score >= 30 ? 2 : 1;
        if (h) unionContact(t,&b,t[h+4]);
        if (b.nightTarget == 2) unionRound(t,&b,6,escortStart,escortCount,own,escort);
        else unionRound(t,&b,6,6,mainCount,own,mainOrder);
        b.followup = (t[47] || b.fired) && (mainAlive || escortAlive);
    }
    for (uint i = 0; i < t[4]; ++i) b.severe |= b.hp[i]*4 <= t[28+i];
    return b;
}
#undef UNION_ACTIONS
#undef UNION_AIR
