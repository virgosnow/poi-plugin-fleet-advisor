#pragma once
#include <algorithm>
#include <cstdint>
#include <vector>

namespace resident {
constexpr unsigned tag = 0x46414931; // FAI1
using Words = std::vector<std::uint32_t>;
struct Member { Words data, extra; };

// The stream's generation counts frames, while page IDs count only new images.
// IDs are never recycled: a ring slot cannot silently alias an expired reference.
class Pool {
    static constexpr unsigned page = 512, slots = 8192, maxWire = 4194304;
    static constexpr unsigned patch = 0x80000000u;
    struct Image { Words words; bool recipe = false; };
    struct View { const std::uint32_t* data; unsigned size; bool recipe; };
    std::vector<Image> ring = std::vector<Image>(slots);
    unsigned generation = 0, last = 0;

public:
    // [tag, version, length, samples, generation, count, expanded], followed
    // by (extra length, literal FAP1 prefix, table pages, recipe pages)*.
    // The caller validates the compiled FAP1 semantics before execution.
    bool expand(const Words& wire, std::vector<Member>& out) {
        out.clear();
        if (wire.size() < 7 || wire.size() > maxWire || wire[0] != tag || wire[1] != 1 ||
            wire[2] != wire.size() || !wire[3] || wire[3] > 16384 || !wire[4] || wire[4] != generation+1 ||
            !wire[5] || wire[5] > 64 || !wire[6] || wire[6] > 4*maxWire) return false;
        unsigned pos = 7, remaining = wire[6];
        std::vector<Member> members(wire[5]);
        // Stage views into the final, fixed-size output buffers. No ring data
        // changes until even the last member and both lengths check out.
        std::vector<View> pending;
        auto segment = [&](Words& dst, unsigned start, unsigned end, bool recipe) {
            for (unsigned at = start; at < end; at += page) {
                if (pos == wire.size()) return false;
                const unsigned size = std::min(page,end-at), code = wire[pos++], id = code & ~patch;
                auto* target = dst.data()+at;
                const auto latest = last+static_cast<unsigned>(pending.size());
                if (!code) {
                    if (size > wire.size()-pos) return false;
                    std::copy_n(wire.data()+pos,size,target);
                    pos += size;
                } else {
                    if (!id || id > latest || latest-id >= slots) return false;
                    const auto& saved = ring[id%slots];
                    const View src = id > last ? pending[id-last-1] :
                        View{saved.words.data(),static_cast<unsigned>(saved.words.size()),saved.recipe};
                    if (src.recipe != recipe || src.size != size) return false;
                    std::copy_n(src.data,size,target);
                    if (!(code & patch)) continue;
                    if (pos == wire.size()) return false;
                    const unsigned changes = wire[pos++];
                    if (!changes || changes > (size-1)/2 || changes > (wire.size()-pos)/2) return false;
                    unsigned next = 0;
                    for (unsigned j = 0; j < changes; ++j) {
                        const unsigned index = wire[pos++], value = wire[pos++];
                        if (index < next || index >= size || target[index] == value) return false;
                        target[index] = value;
                        next = index+1;
                    }
                }
                if (latest == patch-1) return false;
                pending.push_back({target,size,recipe});
            }
            return true;
        };
        for (auto& m : members) {
            if (wire.size()-pos < 1+32) return false;
            const unsigned extra = wire[pos++];
            const auto* p = wire.data()+pos;
            const unsigned version = p[1], size = p[2], steps = p[4], rows = p[6];
            if (p[0] != 0x46415031 || version < 1 || version > 3 || size > remaining || extra > remaining-size ||
                p[3] != wire[3] || !steps || steps > 12 || !p[5] || p[5] > 6 || !rows || rows > 512) return false;
            const unsigned prefix = 31+5*rows+p[3]*(4*steps+(version == 3 ? 13 : 0));
            if (prefix >= size || p[31] != prefix || prefix > wire.size()-pos) return false;
            remaining -= size+extra;
            m.data.resize(size);
            std::copy_n(p,prefix,m.data.data());
            pos += prefix;
            const unsigned tiers = version == 1 ? 4 : 1;
            for (unsigned i = 0; i < rows; ++i) {
                const auto* row = p+31+5*i;
                unsigned start = row[0];
                const unsigned end = i+1 == rows ? size : row[5], width = row[1];
                if (start >= end || end > size || !width || width > (end-start)/tiers ||
                    row[2] > end-start-width*tiers || row[3] > 2 || row[4] > 1) return false;
                for (unsigned j = 0; j < tiers; ++j, start += width)
                    if (!segment(m.data,start,start+width,false)) return false;
                if (!segment(m.data,start,end,false)) return false;
            }
            m.extra.resize(extra);
            if (!segment(m.extra,0,extra,true)) return false;
        }
        if (remaining || pos != wire.size()) return false;
        const auto added = static_cast<unsigned>(pending.size());
        for (unsigned i = added > slots ? added-slots : 0; i < added; ++i) {
            const auto& src = pending[i];
            auto& image = ring[(last+i+1)%slots];
            image.words.assign(src.data,src.data+src.size);
            image.recipe = src.recipe;
        }
        last += added;
        generation = wire[4];
        out.swap(members);
        return true;
    }
};
} // namespace resident
