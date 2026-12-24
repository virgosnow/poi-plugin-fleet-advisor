#pragma once
#include "validate.hpp"

namespace arrival {
constexpr unsigned tag=0x46415731, header=7, stride=29;
// Full FAC1 table followed by alternate accuracy tables. Only the primary
// table supplies pointers. Later tiers are immutable equal-width overlays.
inline unsigned check(const std::vector<std::uint32_t>& input) {
    if (input.size()<header || input[0]!=tag || input[1]!=1 || input[2]!=input.size() ||
        !input[3] || input[3]>16384 || input[4]<8 || input[4]>(input.size()-header)/4) return 0;
    const unsigned count=input[3],width=input[4],tiers=input[5],pos=input[6];
    if ((tiers!=4 && tiers!=5) || pos!=header+width*tiers || pos+stride*count!=input.size()) return 0;
    std::vector<std::uint32_t> t(input.begin()+header,input.begin()+header+width);
    t.push_back(0);
    if (t[0]!=frame::detail || t[3]!=1 || t[6]!=width || !validate(t) || tiers!=(t[1]==6?5u:4u)) return 0;
    const bool joint=t[1]==6;
    const unsigned base=joint ? ((t[48]>>31) ? t[t[t[48]&0xffffffu]] : 0) : t[1]==5 ? t[t[5289]+20] : 0;
    if (t[1]==4 && t[t[5289]+20]) return 0;
    if (base && !(t[base+6]&32u)) return 0;
    for (unsigned at=pos;at<input.size();at+=stride) {
        if (input[at+1]>1) return 0;
        for (unsigned i=0;i<t[4];++i) {
            const unsigned hp=t[joint?28+i:8+5*i];
            if (input[at+2+i]>hp || input[at+8+i]>100) return 0;
        }
        for (unsigned i=0;i<12;++i)
            if (input[at+14+i]>(base ? (t[base+6+i]&31u) : 0u)) return 0;
        for (unsigned i=0;i<3;++i) if (input[at+26+i]>65535) return 0;
    }
    return frame::resultWords(frame::detail,count,t[1],joint && base);
}
}
