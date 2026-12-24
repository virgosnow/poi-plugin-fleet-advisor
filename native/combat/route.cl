// One work item per journey. Only the output stride changes; the sample
// index and its independent streams survive other journeys turning back.
#define FAC_ROUTE 0x46415031u
#define FAC_ROUTE_BATCH 0x46414b31u
#define FAC_ROUTE_BATCH_HEADER 7u
#define FAC_ROUTE_BATCH_ENTRY 3u
#define FAC_ROUTE_HEADER 31u
#define FAC_ROUTE_CONTINUATION 3u
#define FAC_ROUTE_STATE_WORDS 13u
#define FAC_STEP_WORDS 48u
#define FAC_COMPACT_STEP 16u
#define FAC_ROUTE_PREFIX 64u
#define FAC_WIDE_STEP 109u
#define FAC_WIDE_COMPACT 32u

static inline void runJourney(Input input, FAC_GLOBAL uint* output, uint sample, uint packed, uint owner) {
    Journey state = {0};
    const uint steps = input[4], own = input[5], rows = input[6];
    const uint resume = input[1] == FAC_ROUTE_CONTINUATION;
    const uint wide = input[1] == 2 || resume, full = wide ? FAC_WIDE_STEP : FAC_STEP_WORDS;
    state.sparse = wide;
    const uint stride = packed ? (wide ? FAC_WIDE_COMPACT : FAC_COMPACT_STEP) : full;
    output += steps*(sample*stride + (packed ? FAC_ROUTE_PREFIX*(full-stride) : 0));
    Input choices = input+FAC_ROUTE_HEADER+rows*5;
    Input initial = input+7;
    if (resume) {
        Input record = choices+input[3]*steps*4+sample*FAC_ROUTE_STATE_WORDS;
        state.special = record[0];
        if (state.special >= 3) {
            // No choice is valid for a retired sample. Clear even the detail prefix.
            for (uint w = 0; w < steps*stride; ++w) output[w] = 0;
            return;
        }
        initial = record+1;
    }
    for (uint i = 0; i < own; ++i) {
        state.hp[i] = initial[i]; state.conditions[i] = initial[6+i];
    }
    for (uint i = 0; i < 12; ++i) state.base[i] = input[19+i];
    for (uint k = 0; k < steps; ++k) {
        const uint index = sample*steps+k;
        Input choice = choices+index*4;
        const uint seed = choice[0], row = choice[1+state.special];
        Input entry = input+FAC_ROUTE_HEADER+row*5;
        Input t = input+entry[0];
        const uint width = entry[1], tiers = t[1] == 6 ? 5 : 4;
        const uint appendix = !entry[2] ? 0 : wide ? width+t[width+tiers-1] : 4*width;
        Battle b = fightStep(t,seed,&state,appendix);
        FAC_GLOBAL uint* result = output+k*stride;
        const uint identity = (k+1) ^ (owner << 8);
        if (packed) {
            // The legacy layout packs enemy triples. Wide journeys retain
            // every enemy HP as a full word, including the escort component.
            for (uint i = 0; i < (wide ? 2u : 4u); ++i)
                result[i] = b.hp[3*i] | (b.hp[3*i+1] << 10) | (b.hp[3*i+2] << 20);
            for (uint i = 0; i < 2; ++i)
                result[4+i] = state.conditions[3*i] | (state.conditions[3*i+1] << 7) | (state.conditions[3*i+2] << 14);
            for (uint i = 0; i < 6; ++i) result[6+i] = b.mvp[i];
            result[12] = battleFlags(t,&b);
            result[13] = seed;
            result[14] = sample | (row << 16) | (state.special << 25) | (b.severe << 27);
            result[15] = t[0] ^ identity;
            if (wide) {
                result[2] = result[3] = 0;
                for (uint i = 0; i < 12; ++i) result[16+i] = b.hp[6+i];
                for (uint i = 0; i < 3; ++i) {
                    const uint j = 4*i;
                    result[28+i] = b.baseCounts[j] | (b.baseCounts[j+1]<<8) |
                        (b.baseCounts[j+2]<<16) | (b.baseCounts[j+3]<<24);
                }
                result[31] = b.nightTarget;
            }
        } else {
            writeDetail(t,result,sample,seed,identity,b);
            for (uint i = detailSize(t); i < full-8; ++i) result[i] = 0;
            for (uint i = 0; i < 6; ++i) result[full-8+i] = state.conditions[i];
            result[full-2] = row; result[full-1] = state.special;
        }
        if (b.severe) {
            // Never leak data from a prior dispatch or an unvisited node.
            for (uint w = (k+1)*stride; w < steps*stride; ++w) output[w] = 0;
            break;
        }
        if (k+1 == steps) break;
        if (b.fired) state.special = entry[4] && b.followup ? 2 : 1;
        if (appendix) {
            const uint base = t[1] == 6 ? t[t[unionHeader(t)]] : t[t[FAC_CONTROL+1]+20];
            const uint slots = t[base+(t[1] == 4 ? 2 : 1)];
            for (uint i = 0; i < slots; ++i)
                if (!(b.baseCounts[i] & 32u)) state.base[t[appendix+i]] = b.baseCounts[i];
        }
        advanceCondition(state.conditions,t,state.hp,&b,entry[3]);
        for (uint i = 0; i < own; ++i) state.hp[i] = b.hp[i];
    }
}
static inline void simulateRoute(Input input, FAC_GLOBAL uint* output, uint sample) {
    runJourney(input,output,sample,0,0);
}
static inline void simulateCompactRoute(Input input, FAC_GLOBAL uint* output, uint sample) {
    uint owner = 0;
    if (input[0] == FAC_ROUTE_BATCH) {
        // Linear work IDs span fleets; compact prefixes restart in each fleet.
        const uint count = input[3], fleet = sample/count;
        Input entry = input+FAC_ROUTE_BATCH_HEADER+fleet*FAC_ROUTE_BATCH_ENTRY;
        input += entry[0];
        output += entry[1];
        owner = entry[2];
        sample %= count;
    }
    runJourney(input,output,sample,sample >= FAC_ROUTE_PREFIX,owner);
}
#ifndef __cplusplus
__kernel void journey(Input input, __global uint* output) {
    simulateRoute(input,output,(uint)get_global_id(0));
}
__kernel void journeyCompact(Input input, __global uint* output) {
    simulateCompactRoute(input,output,(uint)get_global_id(0));
}
#endif
