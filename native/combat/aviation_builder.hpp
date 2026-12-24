#pragma once
#include <cmath>
#include <cstdint>

// Keep the same binary64 multiply-add boundaries as enemyPlanePower and
// surfacePower, especially immediately before a soft cap or integer floor.
#ifdef _MSC_VER
#pragma float_control(precise, on, push)
#pragma fp_contract(off)
#elif defined(__GNUC__) && !defined(__clang__)
#pragma GCC push_options
#pragma GCC optimize ("fp-contract=off")
#endif

namespace compiler {
inline bool buildAviation(std::uint32_t* dst, unsigned words, const std::uint32_t* payload, unsigned payloadWords) {
#ifdef __clang__
#pragma clang fp contract(off)
#endif
    if (!dst || !payload || !words || words > 4096 || payloadWords < 4 || payloadWords > 26) return false;
    const unsigned kind = payload[0], count = payload[1];
    if (!kind || kind > 10 || !count || count > (kind <= 4 || kind == 8 ? 64u : 18u)) return false;

    // 8: enemy [mode][ally], 9/10: V4/V5 base [target][attack variant].
    // Only the first address of each run is transmitted. Unused high pairs
    // are zero throughout; the enclosing FAC1 validator checks AR addresses.
    if (kind >= 8) {
        const unsigned width = payloadWords-2, stride = kind == 10 ? 4u : 2u;
        if (width%stride || width > stride*6 || words != width*count) return false;
        const auto* first = payload+2;
        for (unsigned j=0; j<width; ++j) {
            if (first[j] > 3670016-3*count) return false;
            if (kind == 10 && j%4 >= 2) {
                if ((!first[j]) != (!first[j^1u])) return false;
            } else if (!first[j]) return false;
        }
        for (unsigned n=0; n<count; ++n)
            for (unsigned j=0; j<width; ++j) *dst++ = first[j] ? first[j]+3*n : 0;
        return true;
    }

    // [kind, count, stats, target ...]. Each target owns a contiguous
    // count-long run of direct damage triples. All stats are bounded before
    // any output: even a heavy attack with the largest modifier fits uint16.
    const unsigned stats = payload[2], targets = payloadWords-3;
    const bool base = kind >= 5;
    if (targets > (base ? 12u : 6u) || words != targets*count*3) return false;
    const unsigned ship = stats&127u, land = (stats>>7)&127u, stars = (stats>>14)&15u;
    const unsigned recon = (stats>>18)&3u, bonus = stats>>20;
    if (base) {
        if (ship > 64 || land > 64 || stars > 10 || recon > 2 || bonus > 20) return false;
    } else if (stats < 3 || stats > 64) return false;
    for (unsigned j=3; j<payloadWords; ++j) {
        const unsigned target = payload[j];
        if (!base) { if (target > 512) return false; }
        else if ((target&1023u) > 512 || (target>>11) < 4 || (target>>11) > 35 ||
                 !(target&1024u ? land : ship)) return false;
    }
    constexpr double reconnaissance[] = {1, 1.125, 1.15};
    const double improvement = kind == 7 ? .2*stars : .7*std::sqrt(double(stars));
    const double critical = bonus ? 1.5*(1+bonus/100.) : 1;
    for (unsigned i=1; i<=count; ++i) {
        double power[2]{};
        if (base) {
            // Land bombers (5), heavy bombers (6), other surface attacks (7).
            const double root = std::sqrt((kind == 6 ? 1 : 1.8)*i);
            for (unsigned g=0; g<2; ++g) {
                const unsigned stat = g ? land : ship;
                const double raw = (kind == 5 ? .8 : 1)*((stat+improvement)*root+25)*reconnaissance[recon];
                power[g] = std::floor(raw > 220 ? 220+std::sqrt(raw-220) : raw)*(kind == 5 ? 1.8 : 1);
            }
        } else {
            // Bomber (1), torpedo low/high (2/3), ordinary jet attack (4).
            const double factor = kind == 2 ? .8 : kind == 3 ? 1.5 : kind == 4 ? 1/std::sqrt(2.) : 1;
            const double raw = (stats*std::sqrt(double(i))+25)*factor;
            power[0] = std::floor(raw > 170 ? 170+std::sqrt(raw-170) : raw);
        }
        for (unsigned j=0; j<targets; ++j) {
            const unsigned target = payload[3+j];
            const double multiplier = base ? (target>>11)/10. : 1;
            const auto value = static_cast<unsigned>(power[(target>>10)&1u]*multiplier*critical);
            auto* row = dst+3*(j*count+i-1);
            row[0] = 0x41520000u|(target&1023u);
            row[1] = value;
            row[2] = value*3/2;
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
