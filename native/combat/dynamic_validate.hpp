#pragma once
#include "launch_validate.hpp"
#include "air_validate.hpp"
#include "base_validate.hpp"

// Bounds include every reachable post-strike state, not just the capacities
// observed before jet/LBAS. Each source points to the same ship and slot.
inline bool validateDynamic(const std::vector<std::uint32_t>& t, unsigned d, unsigned first, unsigned end) {
    if (end > t[6] || d < first || d > end || end-d < 8) return false;
    const unsigned base=t[d], launch=t[d+1], jet=t[d+2], air=t[d+3], slots=t[d+4], max=t[d+5];
    if (slots > 72 || max > 4096 || max > end-d-8 || !t[d+6] || t[d+6] > 2) return false;
    if (!validateLaunch(t,launch,first) || launch+t[launch+1] > d) return false;
    if (jet && (t[1] == 6 || !validateLaunch(t,jet,first) || jet+t[jet+1] > d)) return false;
    if (base && (!validateBaseWaves(t,base,first) || base+t[base+5] > d || t[base+4] != unsigned(jet != 0))) return false;
    if (air && !validateAir(t,air,first,d)) return false;
    for (unsigned i=0;i<=max;++i) if (t[d+7+i]>6) return false;
    unsigned pos=d+8+max, total=0, seen[12]={}, source[36]={};
    if (base) {
        unsigned at=base+55+t[5];
        for (unsigned j=0;j<t[base+2];++j) {
            source[j]=6*t[at]+t[at+1];
            at+=4+t[base+18+j];
        }
    }
    const auto validSource=[&](unsigned id,unsigned slot,unsigned capacity,unsigned ref) {
        return !ref || (base && ref<=t[base+2] && source[ref-1]==6*id+slot && t[base+17+ref]<=capacity);
    };
    for (unsigned i=0;i<slots;++i) {
        if (end-pos<6) return false;
        const unsigned id=t[pos], slot=t[pos+1], count=t[pos+2];
        if (id>=t[5] || slot>=6 || count>256 || count>end-pos-6 || t[pos+4]>1 || (seen[id]&(1u<<slot)) ||
            !validSource(id,slot,count,t[pos+3])) return false;
        seen[id]|=1u<<slot;
        pos+=5;
        if (t[pos]) return false;
        for (unsigned j=1;j<=count;++j) if (t[pos+j]<t[pos+j-1] || t[pos+j]>max) return false;
        total+=t[pos+count];pos+=count+1;
    }
    if (total!=max || end-pos!=(air?t[air]:0)) return false;
    if (air) {
        unsigned at=air+5+3*t[4]+(1+t[air+1])*(5+t[4])+3*t[air+2];
        for (unsigned i=0;i<t[air];++i) {
            if ((base && !t[pos+i]) || !validSource(t[at],t[at+1],t[at+2],t[pos+i])) return false;
            at+=3+t[at+2]*2*t[4];
        }
    }
    return true;
}
