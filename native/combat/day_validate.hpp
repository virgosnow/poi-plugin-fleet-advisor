#pragma once
#include "launch_validate.hpp"
#include "ground_validate.hpp"
#include "night_validate.hpp"
#include "base_validate.hpp"
#include "dynamic_validate.hpp"

// Tables may share damage rows, but no input-derived address can cross into
// the directory or seeds. Validate even modes not selected by the test seeds.
inline bool validateDay(const std::vector<std::uint32_t>& t, unsigned day, unsigned first, bool hasNight) {
    const bool joint = t[1] >= 4, advanced = t[1] == 5;
    if (day < first || day != t[6]-(advanced ? 35 : joint ? 34 : 17) || t[day+1] > 1 || t[day+2] > (advanced ? 7u : 6u) || t[day+4] > 1 ||
        !validateLaunch(t,t[day],first) || t[day]+t[t[day]+1] > day) return false;
    auto shots = [&](unsigned& pos, unsigned count, bool salvo) {
        if (pos > day || 3*count > day-pos) return false;
        for (unsigned j = 0; j < count; ++j, pos += 3) {
            const unsigned ptr = t[pos+2];
            if (salvo && !ptr) {
                if (t[pos] || t[pos+1]) return false;
                continue;
            }
            if (t[pos+1] > t[pos] || !validDamage(t,ptr,first,day)) return false;
        }
        return true;
    };
    auto modes = [&](unsigned id, unsigned pos) {
        if (!pos) return true;
        if (pos < first || pos >= day || t[pos] > 12) return false;
        const unsigned count = t[pos++];
        for (unsigned i = 0; i < count; ++i) {
            if (day-pos < 4 || t[pos+1] > 1 || !t[pos+2] || t[pos+2] > 8 ||
                !t[pos+3] || t[pos+3] > 3) return false;
            pos += 4;
            if (!shots(pos,2*t[id < 6 ? 5 : 4],false)) return false;
        }
        return true;
    };
    for (unsigned id = 0; id < 12; ++id) if (!modes(id,t[day+5+id])) return false;
    if (joint) {
        unsigned air = t[day+17], night = t[day+18], ground = t[day+19], base = t[day+20];
        if (air && !validateAir(t,air,first,day)) return false;
        if (night && (!hasNight || !validateNight(t,night,first) || night >= day || t[night] > day-night)) return false;
        if (ground && (!validateGround(t,ground,first) || ground > day-180)) return false;
        unsigned jet = advanced ? t[day+34] : 0;
        if (jet && (!validateLaunch(t,jet,first) || jet+t[jet+1] > day)) return false;
        if (base && (!validateBase(t,base,first) || base >= day || t[base+(advanced ? 5 : 9)] > day-base ||
            (advanced && t[base+4] != unsigned(jet != 0)))) return false;
        for (unsigned i = 0; i < 12; ++i) {
            if (i%6 >= t[i < 6 ? 4 : 5]) continue;
            if ((t[8+i*5+2] & 256u) && ((!ground && t[5288] < 3) || i < 6)) return false;
        }
        unsigned f = t[day+21];
        const bool dynamic = t[day+2] == 7;
        if (dynamic) {
            if (f < first || f >= day || day-f < 85 || !validateDynamic(t,t[f],first,f)) return false;
            const auto d = t[f];
            if (t[d] != base || t[d+1] != t[day] || t[d+2] != jet || t[d+3] != air) return false;
            for (unsigned i = 0; i < 84; ++i) {
                const unsigned ptr = t[f+1+i], id = i%12;
                if (!ptr) continue;
                if (id < 6) { if (!modes(id,ptr)) return false; }
                else {
                    if (ptr < first || ptr > day-64) return false;
                    for (unsigned j=0;j<64;++j) if (!modes(id,t[ptr+j])) return false;
                }
            }
        } else if (f < first || f >= day || t[f] > 36 || 3*t[f]+1 > day-f) return false;
        for (unsigned j = 0; !dynamic && j < t[f]; ++j) {
            unsigned k = f+1+j*3;
            if (t[k] >= t[5] || t[k+1] > 5 || !t[k+2] || t[k+2] > 256) return false;
        }
        for (unsigned i = 0; i < 6; ++i) {
            if (t[day+22+i] > 64) return false;
            const unsigned variants = t[day+28+i];
            if (!variants) continue;
            if (variants < first || variants > day-64) return false;
            for (unsigned j = 0; j < 64; ++j) if (!modes(6+i,t[variants+j])) return false;
        }
    }
    unsigned spec = t[day+3];
    if (!spec) return true;
    if (spec < first || spec > day || day-spec < 10 || t[spec+1] > 1 || (t[spec+1] && t[spec]) ||
        t[spec+2] > unsigned(hasNight) || !t[spec+3] || t[spec+3] > 3 || (t[10] & 32u) ||
        (joint && t[day+19])) return false;
    unsigned pos = spec+10;
    for (unsigned i = 0; i < t[spec+3]; ++i) {
        if (day-pos < 2 || t[pos] >= t[4] || !t[pos+1] || t[pos+1] > 3 ||
            !t[spec+4+t[pos]] || (t[10+5*t[pos]] & 32u)) return false;
        pos += 2;
        if (!shots(pos,(1+t[spec+2])*t[5],true)) return false;
    }
    return true;
}
