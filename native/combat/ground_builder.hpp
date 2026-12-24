#pragma once
#include <cstring>
#include "damage_builder.hpp"

#ifdef _MSC_VER
#pragma float_control(precise, on, push)
#pragma fp_contract(off)
#elif defined(__GNUC__) && !defined(__clang__)
#pragma GCC push_options
#pragma GCC optimize ("fp-contract=off")
#endif

namespace compiler {
// Companion to ground_builder.cjs. Only the supplied contiguous damage rows
// are writable. No FAC1 address, hit count or probability is part of this key.
inline bool buildGround(std::uint32_t* dst,unsigned words,const std::uint32_t* payload,unsigned payloadWords) {
#ifdef __clang__
#pragma clang fp contract(off)
#endif
    if (!dst || !payload || (payloadWords!=22 && payloadWords!=26)) return false;
    const unsigned flags=payload[0], armor=flags&1023;
    const bool night=flags&1024, special=flags&2048, bare=flags&4096, air=flags&8192;
    if (flags>>14 || armor>512 || payloadWords!=(night?22u:26u) ||
        (night ? air : special || bare || payload[1])) return false;
    unsigned contacts[4]={}, variants=1;
    for (unsigned packed=payload[1];packed;packed>>=8) {
        const unsigned v=packed&255;
        if (variants>=4 || (v!=5 && v!=7 && v!=9)) return false;
        for (unsigned i=1;i<variants;++i) if (contacts[i]==v) return false;
        contacts[variants++]=v;
    }
    // One flags/contact pair followed by ten (night) or twelve (day) doubles.
    double values[12]={};
    static_assert(sizeof(double)==8,"binary64 required");
    std::memcpy(values,payload+2,(payloadWords-2)*sizeof(std::uint32_t));
    const auto [ammo,base,fit,hull,hullAdd,mult,add,post,factor,extra,bonus,bomb]=values;
    for (double n:values) if (!(n>=0 && n<=2048)) return false;
    if (ammo>1 || base>1024 || fit>32 || hull>2 || hullAdd>64 || mult>128 || post>32 ||
        factor>(night?2:1.2) || bonus>1 || bomb>256 || (!air && bomb!=0)) return false;
    // extra is either the bare ship's torpedo panel or the daytime AP factor.
    if (bare) {
        if (extra>1024 || factor!=1 || fit || hull || hullAdd || mult || add || post) return false;
    } else if (night ? extra!=0 || (!special && factor!=1) :
               extra!=1 && extra!=1.08 && extra!=1.1 && extra!=1.15) return false;
    const unsigned step=ammo==1?3:armor?1+4*((armor+31)/32):4;
    if (words!=step*variants*(night?(special?4:2):3)) return false;

    constexpr double damage[]={1,.7,.4};
    const double limit=night?360:220;
    for (unsigned v=0;v<variants;++v) {
        // The naked night exception bypasses +5, fit and equipment effects.
        double raw=bare ? base+extra+contacts[v] : ((base+contacts[v]+5)*hull+hullAdd)*mult+add;
        if (air) raw=std::floor((raw+std::floor(bomb*1.3)+15)*1.5)+25;
        for (unsigned mode=0;mode<(special?2u:1u);++mode) {
            for (unsigned tier=0;tier<(night?2u:3u);++tier,dst+=step) {
                // JS first multiplies formation*damage, then applies the night
                // mode before fit. Day AP and depot post-cap floors are separate.
                const double formation=night?damage[tier]:factor*damage[tier];
                const double before=raw*formation*(mode?factor:1)+fit;
                const double limited=std::floor(before>limit?limit+std::sqrt(before-limit):before);
                const double ap=night?limited:std::floor(limited*extra);
                const double power=bare?limited:std::floor(ap*post);
                const double critical=std::floor(power*1.5*(1+bonus));
                if (power>65535 || critical>196605) return false;
                if (ammo==1) {
                    dst[0]=0x41520000u|armor;
                    dst[1]=static_cast<std::uint32_t>(power);
                    dst[2]=static_cast<std::uint32_t>(critical);
                } else if (!buildDamage(dst,step,armor,power,ammo,static_cast<unsigned>(critical))) return false;
            }
        }
    }
    return true;
}
} // namespace compiler

#ifdef _MSC_VER
#pragma float_control(pop)
#elif defined(__GNUC__) && !defined(__clang__)
#pragma GCC pop_options
#endif
