// FAM1 uses one shared seed vector and a per-fleet directory. A group cannot
// cross a fleet boundary, including the final, partially populated group.
#define FAC_BATCH 0x46414d31u
#define FAC_FIELDS 30
static inline uint detailSize(Input t) { return t[1] == 5 ? 88 : t[1] == 6 ? (t[48] >> 31 ? 101 : 53) : 40; }
static inline uint groupSize(Input t) { return t[1] == 6 ? 30 : 24; }

static inline uint battleFlags(Input t, const Battle* b) {
    uint pursuit = b->followup && (t[1] == 6 || b->fired || (t[ship(0)+2] & 2u));
    uint flags = b->stopped | (pursuit << 1) | (b->fired << 2);
    if (t[1] == 4) for (uint i = 0; i < 4; ++i) flags |= b->baseCounts[i] << (8+6*i);
    return flags;
}
static inline void writeDetail(Input t, FAC_GLOBAL uint* result, uint index, uint seed, uint fleet, Battle b) {
    for (uint i = 0; i < 12; ++i) {
        result[i] = b.hp[i]; result[12+i] = b.dealt[i];
    }
    for (uint i = 0; i < 6; ++i) result[24+i] = b.mvp[i];
    result[30] = b.severe; result[31] = battleFlags(t,&b); result[32] = draw(&b);
    for (uint i = 0; i < 4; ++i) result[33+i] = b.trace[i];
    result[37] = seed; result[38] = index; result[39] = t[0] ^ fleet;
    if (t[1] == 5) {
        for (uint i = 0; i < 12; ++i) result[40+i] = b.baseCounts[i];
        for (uint i = 0; i < 36; ++i) result[52+i] = b.enemyCounts[i];
    } else if (t[1] == 6) {
        for (uint i = 0; i < 6; ++i) {
            result[40+i] = b.hp[12+i]; result[46+i] = b.dealt[12+i];
        }
        result[52] = b.nightTarget;
        if (t[48] >> 31) {
            for (uint i = 0; i < 12; ++i) result[53+i] = b.baseCounts[i];
            for (uint i = 0; i < 36; ++i) result[65+i] = b.enemyCounts[i];
        }
    }
}
static inline void detailRow(Input t, FAC_GLOBAL uint* result, uint index, uint seed, uint fleet) {
    writeDetail(t,result,index,seed,fleet,fight(t,seed));
}
static inline void simulate(Input t, FAC_GLOBAL uint* out, uint i) {
    if (t[0] == 0x46415731u) {
        Input row = t+t[6]+29*i;
        Input node = t+7;
        Journey state = {0};
        state.arrival = 1;
        state.special = row[1];
        for (uint j=0;j<6;++j) { state.hp[j]=row[2+j]; state.conditions[j]=row[8+j]; }
        for (uint j=0;j<12;++j) state.base[j]=row[14+j];
        for (uint j=0;j<3;++j) state.wavePower[j]=row[26+j];
        writeDetail(node,out+i*detailSize(node),i,row[0],0,fightStep(node,row[0],&state,0));
    } else detailRow(t,out+i*detailSize(t),i,t[t[6]+i],0);
}
static inline void simulateBatchItem(Input input, FAC_GLOBAL uint* out, uint linear) {
    uint fleet = linear/input[3], i = linear%input[3];
    Input t = input+input[7+fleet];
    detailRow(t,out+linear*detailSize(t),i,input[input[6]+i],fleet+1);
}

static inline void accumulate(Input t, uint index, uint seed, uint* sums) {
    Battle b = fight(t,seed);
    ++sums[0];
    sums[21] += seed * (2*index+1);
    if (b.stopped) { ++sums[1]; return; }
    ++sums[2];
    sums[3] += b.severe + (b.fired << 8) + ((b.fired & b.followup) << 16);
    uint intact = 1, severe = 0, sunk = 0;
    for (uint i = 0; i < t[4]; ++i) {
        intact &= b.hp[i] > 0;
        severe += b.hp[i]*4 <= (t[1] == 6 ? t[28+i] : t[ship(i)]);
        sums[8+i] += (t[1] == 6 ? t[10+i] : t[ship(i)+1]) - b.hp[i];
    }
    for (uint i = 0; i < t[5]; ++i) {
        sunk += b.hp[6+i] == 0;
        sums[i < 6 ? 14+i : 18+i] += (t[1] == 6 ? t[16+i] : t[ship(6+i)]) - b.hp[6+i];
    }
    const uint needed[7] = {0,1,1,2,2,3,4};
    sums[4] += intact && sunk == t[5];
    // JS has no A threshold for more than six enemies. Do not invent one.
    if (t[5] <= 6) sums[5] += intact && sunk >= needed[t[5]];
    sums[6] += b.hp[6] == 0;
    sums[7] += sunk == 0;
    sums[20] += severe >= 3;
}
#ifdef __cplusplus
static inline void groupRow(Input t, Input seeds, uint* row, uint group, uint fleet) {
    const uint first = group*64;
    for (uint i = first; i < first+64 && i < t[3]; ++i) accumulate(t,i,seeds[i],row);
    row[22] = first; row[23] = t[0] ^ fleet;
}
static inline void summarize(Input t, uint* output, uint group) {
    groupRow(t,t+t[6],output+group*groupSize(t),group,0);
}
static inline void summarizeBatchItem(Input input, uint* output, uint linear) {
    const uint groups = (input[3]+63)/64, fleet = linear/groups;
    Input t = input+input[7+fleet];
    groupRow(t,input+input[6],output+linear*groupSize(t),linear%groups,fleet+1);
}
#else
__kernel void battle(Input input, __global uint* output) {
    if (input[0] == FAC_BATCH) simulateBatchItem(input,output,(uint)get_global_id(0));
    else simulate(input,output,(uint)get_global_id(0));
}
__kernel void summary(Input input, __global uint* output) {
    const uint lane = get_local_id(0), width = get_local_size(0), linear = get_group_id(0);
    const uint groups = (input[3]+63)/64, group = linear%groups, first = group*64;
    const uint fleet = input[0] == FAC_BATCH ? 1+linear/groups : 0;
    Input t = fleet ? input+input[6+fleet] : input;
    uint sums[FAC_FIELDS] = {0};
    for (uint i = first+lane; i < first+64 && i < t[3]; i += width)
        accumulate(t,i,input[input[6]+i],sums);
    __local uint partial[64][FAC_FIELDS+1];
    const uint fields = groupSize(t);
    for (uint j = 0; j < fields; ++j) partial[lane][j] = sums[j];
    barrier(CLK_LOCAL_MEM_FENCE);
    __global uint* row = output + linear*fields;
    for (uint j = lane; j < fields; j += width) {
        uint total = 0;
        for (uint i = 0; i < width; ++i) total += partial[i][j];
        row[j] = j == 22 ? first : j == 23 ? t[0] ^ fleet : total;
    }
}
#endif
