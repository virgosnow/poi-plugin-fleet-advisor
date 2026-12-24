// Compiled unchanged as OpenCL C 1.2 and as part of the C++ CPU runner.
// One work item owns a whole sample. The host validates every table offset.
#ifdef __cplusplus
#include <cstdint>
using uint = std::uint32_t;
#define FAC_GLOBAL
#else
#define FAC_GLOBAL __global
#endif

typedef FAC_GLOBAL const uint* Input;
typedef struct {
    uint wiped[12], contact[2], baseCounts[12], enemyCounts[36], nightTarget, airState;
    uint carryBase[12], routeBase, priorSpecial, redMask, moraleOffset[6], wavePower[3], hasArrival, sparse;
    uint rng, hp[18], dealt[18], mvp[6], trace[4], stopped, severe, followup, fired;
} Battle;

static inline uint draw(Battle* b) {
    uint x = b->rng;
    x ^= x << 13; x ^= x >> 17; x ^= x << 5;
    return b->rng = x;
}

// Exact floor(random() * n), including the draw for a singleton target.
static inline uint pick(Battle* b, uint n) {
#ifdef __cplusplus
    return uint((std::uint64_t(draw(b)) * n) >> 32);
#else
    return mul_hi(draw(b), n);
#endif
}

static inline uint ship(uint id) { return 8 + id * 5; }
static inline void shuffle(Input t, Battle* b, uint base, uint n, uint* order) {
    for (uint i = 0; i < n; ++i) order[i] = t[ship(base+i)+3];
    for (uint start = 0; start < n;) {
        uint end = start + 1;
        while (end < n && t[ship(base+start)+4] == t[ship(base+end)+4]) ++end;
        for (uint i = end-1; i > start; --i) {
            uint j = start + pick(b, i-start+1), temp = order[j];
            order[j] = order[i]; order[i] = temp;
        }
        start = end;
    }
}

// Highest set bit of a nonzero word. Only needed on rounding boundaries.
static inline uint scratchBin(uint x) {
#ifdef __cplusplus
    x |= x >> 1; x |= x >> 2; x |= x >> 4; x |= x >> 8; x |= x >> 16;
    return x - (x >> 1);
#else
    return 1u << (31-clz(x));
#endif
}

// Round a product's low word to a multiple of ulp, ties to even.
static inline uint scratchRound(uint x, uint ulp) {
    return (x + (ulp >> 1) - 1u + !!(x & ulp)) & (0u-ulp);
}

static inline uint scratchDamage(Battle* b, uint hp) {
    uint i = pick(b,hp);
    // JS rounds hp*random() before flooring. In units of 2^-32, the
    // half-ulp below i+1 is 2^(floor(log2(i))-21); ties round up.
    if (i >= (1u<<21) && 0u-b->rng*hp <= (scratchBin(i)>>21) && b->rng*hp) ++i;
    const uint sum = 3*hp + 4*i, whole = sum/50;
    if (sum != whole*50 || !i) return whole;

    // Only an integral sum can floor one lower than exact arithmetic.
    // Scale binary64 by 2^57: the two literals are integers whose low
    // words are below. Each product rounds at ulp = bin(32*product).
    // The sum is within 2^31 scaled units of whole, so modulo 2^32
    // retains the signed deficit. At exactly half the preceding spacing
    // the addition rounds to whole (even), including powers of two.
    const uint x = scratchRound(0xeb851eb8u*hp,scratchBin(48*hp/25));
    const uint y = scratchRound(0x8f5c28f6u*i,scratchBin(64*i/25));
    const uint deficit = 0u-x-y, midpoint = scratchBin(2*whole-1)<<3;
    return whole - (deficit < 0x80000000u && deficit > midpoint);
}

// AM stores an exact JS damage anchor and one decrement bit per armor roll.
// The baseline CPU build must not depend on hardware POPCNT.
static inline uint armorDrops(uint bits) {
#ifdef __cplusplus
    bits -= (bits >> 1) & 0x55555555u;
    bits = (bits & 0x33333333u) + ((bits >> 2) & 0x33333333u);
    return (((bits + (bits >> 4)) & 0x0f0f0f0fu) * 0x01010101u) >> 24;
#else
    return popcount(bits);
#endif
}

// Fractional ASW penetration still uses explicit inclusive RNG boundaries.
static inline uint damage(Input t, Battle* b, uint offset, uint critical, uint hp) {
    const uint row = t[offset];
    if ((row >> 16) == 0x4152u) {
        // For integer power and full ammo, floor(power-defense) subtracts
        // ceil(defense). Even armor zero consumes exactly one armor draw.
        const uint armor = row & 65535u, power = t[offset+1+critical];
        const uint defense = (7*armor + 6*pick(b,armor) + 9)/10;
        if (power > defense) return power-defense;
    } else if ((row >> 16) == 0x414du) {
        const uint i = pick(b,row & 65535u), block = offset+1+4*(i >> 5)+critical;
        const uint mask = 0xffffffffu >> (31-(i & 31u));
        const uint drops = armorDrops(t[block+2] & mask);
        if (t[block] > drops) return t[block]-drops;
    } else {
        uint roll = draw(b), lo = 0, hi = row-1;
        while (lo < hi) {
            uint mid = (lo+hi)/2;
            if (roll <= t[offset+1+mid*3]) hi = mid;
            else lo = mid+1;
        }
        uint raw = t[offset+2+lo*3+critical];
        if (raw) return raw;
    }
    if (t[t[7]] == 0x53435231u) return scratchDamage(b,hp);
    return t[t[7]+hp*(hp-1)/2+pick(b,hp)];
}

#define FAC_NIGHT (68+6*12*3*6*4)
#define FAC_CONTROL (FAC_NIGHT+12*3)
static inline void mark(Battle* b, uint stage, uint code) {
    b->trace[stage] = (b->trace[stage] ^ code) * 16777619u;
}
// Route trials share damage rows. Accuracy depends on the current morale of
// the friendly attacker (or the friendly victim for incoming attacks).
static inline void strike(Input t, Battle* b, uint id, uint victim, uint accuracy, uint damageOffset) {
    const uint offset = b->moraleOffset[id < 6 ? id : victim];
    uint hit, crit;
    if (b->sparse && offset) {
        Input patches = t+t[6];
        const uint tier = offset/t[6], end = patches[tier];
        uint lo = patches[tier-1], hi = end;
        while (lo < hi) {
            const uint mid = lo+((hi-lo)/4)*2;
            if (patches[mid] < accuracy) lo = mid+2; else hi = mid;
        }
        hit = t[accuracy]; crit = t[accuracy+1];
        if (lo < end && patches[lo] == accuracy) { hit = patches[lo+1]; lo += 2; }
        if (lo < end && patches[lo] == accuracy+1) crit = patches[lo+1];
    } else {
        hit = t[accuracy+offset]; crit = t[accuracy+offset+1];
    }
    uint old = b->hp[victim];
    if (!old) return;
    uint roll = draw(b);
    if (roll >= hit) return;
    uint value = damage(t,b,damageOffset,roll < crit,old);
    uint after = value >= old ? 0 : old-value;
    if (victim < 6 && !after) {
        if (victim && (b->redMask & (1u << victim))) after = 1;
        else {
            after = old - (5*old + 3*pick(b,old))/10;
            if (!after) after = 1;
        }
    }
    b->hp[victim] = after;
    b->dealt[id] += old-after;
    if (id < 6 && (t[1] == 6 ? t[47] : (t[ship(id)+2] & 2u))) b->mvp[id] += value;
}

typedef struct {
    uint hp[6], conditions[6], special, base[12], wavePower[3], arrival, sparse;
} Journey;
#include "launch.cl"
#include "submarine.cl"
#include "air.cl"
#include "night.cl"
#include "ground.cl"
#include "base.cl"
#include "day.cl"
#include "dynamic.cl"
#include "combined.cl"

// Select the class before drawing the target. Opening and closing torpedoes
// see the volley snapshot; later gun/night actions see freshly updated HP.
static inline void fire(Input t, Battle* b, const uint* before, uint phase, uint id) {
    uint second = phase == 5;
    if (second) phase = 2;
    uint hp = before[id], maxHp = t[ship(id)];
    if (!hp || (phase == 3 && hp*2 <= maxHp) || (phase == 4 && hp*4 <= maxHp)) return;
    uint tier = hp*4 <= maxHp ? 2 : hp*2 <= maxHp ? 1 : 0;
    uint day = t[1] >= 3 ? t[FAC_CONTROL+1] : 0;
    uint joint = t[1] >= 4, flags = t[ship(id)+2];
    if (joint && (flags & 128u) && (phase == 0 || phase == 2)) return;
    if (joint && id >= 6 && phase == 2) {
        uint slots = t[day+22+id-6];
        if (slots && (slots == 64 || !(slots & ~b->wiped[id-6]))) return;
    }
    uint action = 68 + ((phase*12+id)*3+tier)*24;
    if (t[1] == 1 && !t[action]) return;
    uint base = id < 6 ? 6 : 0, n = id < 6 ? t[5] : t[4], count = 0, live[6];
    uint asw = phase == 0;
    uint capability = phase == 2 ? 8 : phase == 4 ? 16 : 0;
    if (t[ship(id)+2] & capability) {
        for (uint j = 0; j < n; ++j)
            if (before[base+j] && (t[ship(base+j)+2] & 4u)) asw = 1;
    }
    if (day && !asw && (phase == 2 || phase == 4)) {
        if (phase == 2 && (flags & 32u) && ((flags & 128u) || tier >= ((flags & 64u) ? 2u : 1u))) return;
        if (phase == 4 && id < 6 && (flags & 32u) && !(flags & (64u|512u)) && tier) return;
        if (!id && salvo(t,b,day,phase == 4,second)) return;
    }
    for (uint j = 0; j < n; ++j) {
        if (joint && (t[ship(base+j)+2] & 256u) &&
            ((phase != 2 && phase != 4) || !groundAllowed(t,t[day+19],id,base+j,phase == 4))) continue;
        uint sub = (t[ship(base+j)+2] >> 2) & 1u;
        if (before[base+j] && (t[1] == 1 || sub == asw)) live[count++] = j;
    }
    if (!count) return;
    uint target = live[pick(b,count)], victim = base+target, hits = 1;
    if (id >= 6 && asw) enemyAswPowerRoll(b,flags);
    uint code = 1+id*8+target+(phase == 4 ? 128+asw*128 : second*512);
    if (joint && (t[ship(victim)+2] & 256u)) {
        groundShot(t,b,t[day+19],id,victim,tier,second,phase == 4);
        return;
    }
    if (joint && phase == 4 && !asw && t[day+18]) {
        nightShot(t,b,t[day+18],id,victim,tier);
        return;
    }
    if (day && phase == 2 && !asw && spotting(t,b,day,id,victim,tier,code)) return;
    if (phase == 4 && !asw) {
        uint mode = FAC_NIGHT + id*3;
        if (t[mode]) {
            uint roll = draw(b);
            if (t[mode] == 2 || roll < t[mode+1]) {
                action += 12*3*24;
                hits = t[mode+2];
                if (!hits) hits = 1 + (draw(b) < 0x80000000u);
            }
        }
    }
    action += 4*target;
    if (t[action] != 2) return;
    // The fourth trace lane covers torpedoes followed by tagged night actions.
    mark(b,phase == 4 ? 3 : phase,code);
    for (uint i = 0; i < hits && b->hp[victim]; ++i)
        strike(t,b,id,victim,action+1,t[action+3]);
}

static inline void volley(Input t, Battle* b, uint phase) {
    uint before[12];
    for (uint i = 0; i < 12; ++i) before[i] = b->hp[i];
    for (uint i = 0; i < t[4]; ++i) fire(t,b,before,phase,i);
    for (uint i = 0; i < t[5]; ++i) fire(t,b,before,phase,6+i);
}

static inline Battle fightStep(Input t, uint seed, const Journey* route, uint routeBase) {
    if (t[1] == 6) return combinedFight(t,seed,route,routeBase);
    Battle b = {0};
    b.rng = seed;
    if (!b.rng) b.rng = 0x9e3779b9u;
    uint own = t[4], foes = t[5], stopped = 0;
    for (uint i = 0; i < 12; ++i) b.hp[i] = t[ship(i)+1];
    if (route) {
        b.sparse = route->sparse;
        b.priorSpecial = route->special;
        b.routeBase = routeBase;
        if (routeBase || route->arrival) for (uint i = 0; i < 12; ++i) b.carryBase[i] = route->base[i];
        b.hasArrival = route->arrival;
        if (b.hasArrival) for (uint i = 0; i < 3; ++i) b.wavePower[i] = route->wavePower[i];
    }
    for (uint i = 0; i < own; ++i) {
        if (route) {
            b.hp[i] = route->hp[i];
            uint cond = route->conditions[i];
            b.moraleOffset[i] = t[6]*(cond < 29 ? 0 : cond < 33 ? 1 : cond < 53 ? 2 : 3);
            if (cond <= 19) b.redMask |= 1u << i;
        } else if (t[ship(i)+2] & 1u) b.redMask |= 1u << i;
        stopped |= b.hp[i]*4 <= t[ship(i)];
    }
    uint mode = t[1] == 1 ? 0 : t[FAC_CONTROL];
    uint day = t[1] >= 3 ? t[FAC_CONTROL+1] : 0;
    uint joint = t[1] >= 4;
    const uint dynamic = t[1] == 5 && t[day+2] == 7;
    if (routeBase && t[1] == 5) prepareJourneyBase(t,&b,t[day+20],routeBase);
    if (dynamic) {
        if (!stopped) dynamicAir(t,&b,t[t[day+21]]);
        else if (t[day+20]) advancedBaseWaves(t,&b,t[day+20]);
    } else if (!stopped && day && mode != 1) {
        if (t[1] == 5 && t[day+34]) jetLaunch(t,&b,t[day+34]);
        if (joint && t[day+20]) baseWaves(t,&b,t[day+20]);
        if (joint) {
            uint fighters = t[day+21], dice = t[day+2] == 5 ? 5 : 2;
            for (uint j = 0; j < t[fighters]; ++j) {
                uint k = fighters+1+j*3, count = t[k+2];
                uint a = pick(&b,dice);
                uint c = pick(&b,dice);
                if (count*(7*a+13*c)/200 >= count) b.wiped[t[k]] |= 1u << t[k+1];
            }
        }
        if (t[day+2]) mark(&b,0,768+t[day+2]);
        if (joint && t[day+17]) airCombat(t,&b,t[day+17],1,t[day]);
        else friendlyLaunch(t,&b,t[day]);
    }
    if (!dynamic && stopped && joint && t[day+20]) baseWaves(t,&b,t[day+20]);
    if (!dynamic && !stopped && mode >= 3) airCombat(t,&b,t[FAC_CONTROL+1],mode-2,0);
    if (!stopped && (mode == 0 || mode == 2)) {
        uint a[6], e[6];
        shuffle(t,&b,0,own,a);
        for (uint j = 0; j < own; ++j) fire(t,&b,b.hp,0,a[j]);
        volley(t,&b,1);
        shuffle(t,&b,0,own,a);
        shuffle(t,&b,6,foes,e);
        for (uint j = 0; j < own || j < foes; ++j) {
            if (j < own) fire(t,&b,b.hp,2,a[j]);
            if (j < foes) fire(t,&b,b.hp,2,e[j]);
        }
        if (day && t[day+1]) {
            for (uint j = 0; j < own || j < foes; ++j) {
                if (j < own) fire(t,&b,b.hp,5,j);
                if (j < foes) fire(t,&b,b.hp,5,6+j);
            }
        }
        volley(t,&b,3);
    }
    if (!stopped && (mode == 1 || mode == 2)) {
        if (mode == 2 && (day || (t[ship(0)+2] & 2u)))
            for (uint i = 0; i < foes; ++i) b.followup |= b.hp[6+i] > 0;
        if (joint && t[day+18]) nightContact(t,&b,t[day+18]);
        for (uint j = 0; j < own || j < foes; ++j) {
            if (j < own) fire(t,&b,b.hp,4,j);
            if (j < foes) fire(t,&b,b.hp,4,6+j);
        }
    }
    b.stopped = stopped;
    for (uint i = 0; i < own; ++i) b.severe |= b.hp[i]*4 <= t[ship(i)];
    return b;
}

static inline Battle fight(Input t, uint seed) { return fightStep(t,seed,0,0); }
#include "morale.cl"
#include "results.cl"
#include "route.cl"
