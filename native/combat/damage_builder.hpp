#pragma once
#include <cmath>
#include <cstdint>

// hitDamage rounds both products before adding them. A fused multiply-add
// can change an AM drop bit (or an explicit row) at an integer threshold.
#ifdef _MSC_VER
#pragma float_control(precise, on, push)
#pragma fp_contract(off)
#elif defined(__GNUC__) && !defined(__clang__)
#pragma GCC push_options
#pragma GCC optimize ("fp-contract=off")
#endif

namespace compiler {
inline bool buildDamage(std::uint32_t* dst, unsigned words, double armor, double power,
                        double ammo, unsigned critical) {
#ifdef __clang__
#pragma clang fp contract(off)
#endif
    if (!dst || !(armor >= 0 && armor <= 512 && power >= 0 && power <= 65535 &&
                  ammo >= 0 && ammo <= 1) || critical > 196605) return false;
    const bool integral = armor == std::floor(armor) && power == std::floor(power);
    if (integral && ammo == 1) return false; // AR stays inline.
    const bool packed = integral && armor > 0;
    const unsigned rolls = armor > 0 ? static_cast<unsigned>(std::ceil(armor)) : 1;
    if (words != (packed ? 1+4*((rolls+31)/32) : 1+3*rolls)) return false;

    const double base = armor * .7;
    auto raw = [ammo](double p, double defense) {
        // JS uses currentHp=1 to suppress scratch; truncate only positive damage.
        const double value = (p - defense) * ammo;
        return value > 0 ? static_cast<unsigned>(value) : 0u;
    };
    if (packed) {
        *dst++ = 0x414d0000u | rolls;
        unsigned last = 0, lastCrit = 0;
        for (unsigned i = 0; i < rolls; ++i) {
            const double defense = base + i * .6;
            const unsigned normal = raw(power,defense), boosted = raw(critical,defense);
            const unsigned bit = i % 32;
            if (!bit) {
                *dst++ = normal;
                *dst++ = boosted;
                *dst++ = 0;
                *dst++ = 0;
            } else {
                // Each step adds 0.6 defense, so each difference is zero or one.
                dst[-2] |= (last-normal) << bit;
                dst[-1] |= (lastCrit-boosted) << bit;
            }
            last = normal;
            lastCrit = boosted;
        }
    } else {
        *dst++ = rolls;
        constexpr double unit = 4294967296.0;
        for (unsigned k = 1; k <= rolls; ++k) {
            double upper = unit;
            if (k < rolls) {
                upper = std::ceil((k / armor) * unit);
                while (upper > 0 && armor * ((upper-1) / unit) >= k) --upper;
                while (upper < unit && armor * (upper / unit) < k) ++upper;
            }
            // The last fractional interval can contain no 32-bit draw. Use
            // the actual last draw, not k-1, exactly as packet.cjs does.
            const double defense = base + std::floor(armor * ((upper-1) / unit)) * .6;
            *dst++ = static_cast<std::uint32_t>(upper-1);
            *dst++ = raw(power,defense);
            *dst++ = raw(critical,defense);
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
