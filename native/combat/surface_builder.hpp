#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>

namespace compiler {
// Companion to surface_builder.cjs. The low two flags select an HP tier;
// the four morale tiers are independent, in payload order (not necessarily
// distinct). Never fold products across floor or the binary64 +fit boundary.
inline bool buildSurface(const std::uint32_t* payload,unsigned payloadWords,unsigned flags,
                         std::uint32_t* ar,std::uint32_t* hits) {
    if (!payload || !ar || !hits || payloadWords<5 || payloadWords>11 || !(payloadWords&1u) || flags>63) return false;
    const unsigned hp=flags&3, armor=payload[0]&1023, evasion=payload[0]>>10&2047, luck=payload[0]>>21;
    const bool torpedo=flags&4, own=flags&8, radar=flags&16, escort=flags&32;
    const unsigned level=payload[1]&1023, actorLuck=payload[1]>>10&1023, innate=payload[1]>>20;
    const unsigned mods=payload[2], penalty=mods>>8&127, from=mods>>15&7, to=mods>>18&7,
                   engagement=mods>>21&3, smoke=mods>>23&3;
    if (hp==3 || armor>512 || innate>255 || penalty>75 || from>=5 || to>=5 || mods>>25 ||
        (own && penalty) || (torpedo && radar) || (escort && (!own || torpedo)) ||
        ((own || !torpedo) && innate) || (!own && !torpedo && payload[1])) return false;
    double values[4]={};
    static_assert(sizeof(double)==8,"binary64 required");
    std::memcpy(values,payload+3,(payloadWords-3)*sizeof(std::uint32_t));
    for (double value:values) if (!std::isfinite(value) || std::abs(value)>65535) return false;
    const double base=values[0], equipment=values[1], fit=values[2], hitFit=values[3];
    if (base<(torpedo?4:7) || (!torpedo && fit<0) || (own && torpedo && fit) ||
        ((!own || torpedo) && hitFit) || (!own && !torpedo && equipment)) return false;

    // Formation indices: line ahead, double line, diamond, echelon, line abreast.
    constexpr double shellPower[]={1,.8,.7,.75,.6}, torpPower[]={1,.8,.7,.6,.6};
    constexpr double engage[]={.6,.8,1,1.2}, damage[]={1,.7,.4};
    const double limit=torpedo?180:220;
    const double rawPower=torpedo?base*torpPower[from]*(hp?.8:1)*engage[engagement]:
                                   base*shellPower[from]*damage[hp]*engage[engagement]+fit;
    // A severe opening launch is a real zero-power attack. Closing launches
    // have no medium/severe rows and numeric-zero skips never reach this path.
    const double power=torpedo && hp==2?0:std::floor(rawPower>limit?limit+std::sqrt(rawPower-limit):rawPower);
    ar[0]=0x41520000u|armor;
    ar[1]=static_cast<std::uint32_t>(power);
    ar[2]=static_cast<std::uint32_t>(std::floor(power*1.5));

    constexpr double shellAvoid[]={1,1,1.1,1.4,1.3}, torpAvoid[]={1,1,1.1,1.3,1.4};
    const double rawAvoid=std::floor((torpedo?torpAvoid:shellAvoid)[to]*(evasion+std::sqrt(2.*luck)));
    double avoid=(rawAvoid<40?rawAvoid:rawAvoid<65?std::floor(40+3*std::sqrt(rawAvoid-40)):
                                                  std::floor(55+2*std::sqrt(rawAvoid-65)))-penalty;
    if (torpedo && !own) avoid=std::floor(avoid+fit);
    constexpr double torpAim[]={1,.8,.4,.72,.3};
    const double formation=torpedo?(!own && from==3?.75:torpAim[from]):
        ((from==1 && to!=4) || (from==3 && to!=0) || (from==4 && to!=3)?1.2:1);
    const double aim=own || torpedo?std::floor((torpedo?85.:escort?77.:90.)+2*std::sqrt(double(level))+
        1.5*std::sqrt(double(actorLuck))+equipment+std::floor(torpedo?power/5:0)+innate):100;
    constexpr double ownTorp[]={1,.45,.42,.42}, enemyTorp[]={1,.7,.6,.5};
    constexpr double ownRadar[]={1,.35,.25,.25}, enemyRadar[]={1,.91,.83,.75};
    const double screen=torpedo?(own?ownTorp:enemyTorp)[smoke]:radar?(own?ownRadar:enemyRadar)[smoke]:own?.25:.69;
    constexpr double shellMorale[]={.5,.8,1,1.2}, torpMorale[]={.35,.7,1,1.3}, defense[]={1.4,1.2,1,.7};
    for (unsigned i=0;i<4;++i) {
        const unsigned band=mods>>(2*i)&3;
        const double morale=own?(torpedo?torpMorale:shellMorale)[band]:1.;
        double term=std::floor(aim*formation*morale+hitFit);
        if (smoke) term=std::floor(term*screen+1e-9);
        const double rate=(std::floor(std::min(96.,std::max(10.,term-avoid)*(own?1.:defense[band])))+1)/100;
        const double crit=std::min(rate,(std::floor((torpedo?1.5:1.3)*std::sqrt(rate*100-1))+1)/100);
        hits[i*2]=static_cast<std::uint32_t>(std::ceil(rate*4294967296.));
        hits[i*2+1]=static_cast<std::uint32_t>(std::ceil(crit*4294967296.));
    }
    return true;
}
} // namespace compiler
