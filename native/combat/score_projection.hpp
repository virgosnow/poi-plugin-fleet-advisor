#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>

namespace score {
// FASG v3. One numeric row per (equipment master, improvement), not per
// inventory copy. JS resolves the few name-dependent exceptions into flags.
struct EquipmentStats {
    int32_t fire, torpedo, avoid, armor, flags;
    template<class Reader> explicit EquipmentStats(Reader& in) :
        fire(in.take(-1024,1024)), torpedo(in.take(-1024,1024)),
        avoid(in.take(-1024,1024)), armor(in.take(-1024,1024)), flags(in.take(0,31)) {}
    void append(std::vector<int32_t>& out, int type, int star) const {
        const double root = std::sqrt(double(star));
        double day = 0, night = 0;
        switch (type) {
        case 1: case 2: case 18: case 19: case 23: case 24: case 29: case 34: case 35:
        case 36: case 37: case 39: case 42: case 46: case 54: day = night = root; break;
        case 3: case 38: day = 1.5*root; night = root; break;
        case 4: day = night = flags&2 ? .2*star : flags&4 ? .3*star : root; break;
        case 5: case 22: night = root; break;
        case 7: day = flags&8 ? 0 : .2*star; break;
        case 8: day = .2*star; break;
        case 14: case 15: case 40: day = .75*root; break;
        case 21: day = root; break;
        case 32: day = root; night = .2*star; break;
        }
        if (flags&1) day = 1.5*root;
        const double row[] = {day, night,
            type==14 || type==40 || (type==17 && (flags&16)) ? 1.5*root : 0,
            type==5 || type==21 ? 1.2*root : type==32 ? .2*star : 0};
        const auto at = out.size();
        out.resize(at+8);
        std::memcpy(out.data()+at,row,sizeof(row));
    }
};
} // namespace score
