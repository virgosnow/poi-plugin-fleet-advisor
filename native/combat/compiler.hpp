#pragma once
#include <algorithm>
#include <cstring>
#include <vector>
#include "resident.hpp"
#include "damage_builder.hpp"
#include "surface_builder.hpp"
#include "aviation_builder.hpp"
#include "ground_builder.hpp"

namespace compiler {
using Values = std::vector<std::uint32_t>;
using Ptr = const std::uint32_t*;
struct Counts {
    uint32_t damage = 0, damageHits = 0, attacks = 0, attackHits = 0;
    uint32_t aviation = 0, aviationHits = 0, ground = 0, groundHits = 0;
};
inline double scalar(Ptr words) {
    double value;
    static_assert(sizeof(value) == 2*sizeof(*words));
    std::memcpy(&value, words, sizeof(value));
    return value;
}

// Direct mapping bounds memory and makes an eviction local to the changed
// attack. The hash only selects a slot; each hit compares all numeric inputs.
class Rows {
    struct Row { Values key, value; };
    std::vector<Row> slots;
public:
    explicit Rows(unsigned size) : slots(size) {}
    template<class Build>
    Ptr get(Ptr key, unsigned count, unsigned size, uint32_t& hits, Build build) {
        uint32_t hash = 2166136261u;
        for (unsigned i=0; i<count; ++i) hash = (hash ^ key[i])*16777619u;
        auto& row = slots[(hash ^ (hash >> 16)) % slots.size()];
        if (row.key.size() == count && row.value.size() == size && std::equal(row.key.begin(),row.key.end(),key)) {
            ++hits;
        } else {
            row.key.clear();
            row.value.assign(size,0);
            if (!build(row.value.data())) return nullptr;
            row.key.assign(key,key+count);
        }
        return row.value.data();
    }
};

class Tables {
    // Large fractional tables are rare. Keep them out of the common AM cache.
    Rows armor{16384}, fractional{256}, attacks{16384}, aviation{512}, ground{1024};
public:
    bool compileNode(uint32_t* table, unsigned width, unsigned span, bool wide, Ptr r, Ptr end, Counts& stats) {
        if (width < 68 || width > span || table[6] != width || table[7] >= width || table[table[7]] != 0x53435231u) return false;
        const unsigned tiers = table[1] == 6 ? 5 : 4;
        if (wide ? span-width < tiers : tiers != 4 || width > span/4) return false;
        auto* patches = table+width;
        if (wide) {
            if (patches[0] != tiers) return false;
            for (unsigned t=1; t<tiers; ++t)
                if (patches[t] < patches[t-1] || patches[t] > span-width || (patches[t]-patches[t-1])%2) return false;
        }
        unsigned prior = table[7]+1;
        // Index the sparse overlays once. A volley visits three HP bands in
        // actor order, while the device stores the patches in address order.
        constexpr unsigned actionsEnd = 68+4*12*3*6*4;
        unsigned positions[3][actionsEnd]{};
        if (wide && tiers == 4) for(unsigned t=1;t<4;++t){
            for(unsigned j=patches[t-1];j<patches[t] && patches[j]<actionsEnd;j+=2)
                positions[t-1][patches[j]]=j+1;
        }
        while (r < end) {
            if (end-r < 2) return false;
            const unsigned kind = r[0], offset = r[1];
            if (offset < prior || offset >= width) return false;
            if ((kind >> 29) == 1 || (kind >> 29) == 2) {
                const bool air = (kind >> 29) == 1;
                const unsigned n = kind & 0x1fffffffu;
                if (!n || n > (air?128u:32u) || end-r < 3+n) return false;
                const unsigned words = r[2];
                if (!words || words > (air?4096u:1040u) || words > width-offset) return false;
                ++(air ? stats.aviation : stats.ground);
                const auto value = (air ? aviation : ground).get(r+3,n,words,air ? stats.aviationHits : stats.groundHits,
                    [&](uint32_t* dst){return air ? buildAviation(dst,words,r+3,n) : buildGround(dst,words,r+3,n);});
                if (!value) return false;
                for (unsigned t=0;t<(wide?1u:4u);++t) std::copy_n(value,words,table+t*width+offset);
                prior=offset+words;r+=3+n;
                continue;
            }
            const bool surface = (kind >> 31) != 0;
            const unsigned bands = (kind >> 30) == 3 ? 3 : 1;
            const unsigned length = surface ? 3*bands : kind;
            if (!length || length > width-offset) return false;
            prior = offset+length;
            if (!surface) {
                if (length > 1537 || end-r < 9) return false;
                const double defense = scalar(r+3), power = scalar(r+5), ammo = scalar(r+7);
                ++stats.damage;
                const auto value = (length <= 65 ? armor : fractional).get(r+2,7,length,stats.damageHits,
                    [&](uint32_t* dst){return buildDamage(dst,length,defense,power,ammo,r[2]);});
                if (!value) return false;
                for (unsigned t=0;t<(wide?1u:4u);++t) std::copy_n(value,length,table+t*width+offset);
                r += 9;
                continue;
            }
            const unsigned n = kind & 0x3fffffffu;
            if (!n || n > 11 || end-r < 4+n || tiers != 4 || r[3] > 63 || (r[3]&3)) return false;
            if (r[2]<68 || r[2]>=actionsEnd || (r[2]-68)%4 || ((r[2]-68)/24)%3) return false;
            ++stats.attacks;
            const auto values = attacks.get(r+3,n+1,11*bands,stats.attackHits,[&](uint32_t* dst){
                for(unsigned b=0;b<bands;++b,dst+=11)
                    if(!buildSurface(r+4,n,r[3]|b,dst,dst+3))return false;
                return true;
            });
            if (!values) return false;
            for(unsigned b=0;b<bands;++b){
                const unsigned slot=r[2]+b*24,ptr=offset+b*3;
                if(slot+4>table[7] || table[slot]!=2 || table[slot+3]!=ptr)return false;
                const auto* value=values+b*11;
                for(unsigned t=0;t<4;++t){
                    const auto* rate=value+3+t*2;
                    if(rate[1]>rate[0])return false;
                    if(!wide || !t){
                        auto* dst=table+t*width;
                        std::copy_n(value,3,dst+ptr);
                        std::copy_n(rate,2,dst+slot+1);
                    }else for(unsigned k=0;k<2;++k){
                        const unsigned pos=positions[t-1][slot+1+k];
                        if(pos)patches[pos]=rate[k];
                        else if(rate[k]!=value[3+k])return false;
                    }
                }
            }
            r+=4+n;
        }
        return true;
    }
public:
    bool compile(Values& data, const Values& extra, batch::Reduction& plan, Counts& stats) {
        if (data.size()<route::header || data[0]!=route::tag || data[1]<1 || data[1]>3 || data[2]!=data.size() ||
            !data[6] || data[6]>512 || extra.size()<2 || extra[0]>16 || (extra[1] && extra[1]!=data[6]) ||
            (!extra[1] && extra[0]) || extra[1]>extra.size()-2) return false;
        const unsigned rows=data[6], start=route::choiceStart(rows);
        if (data.size()<=start || !data[3] || data[3]>16384 || !data[4] || data[4]>12) return false;
        unsigned cursor=start+route::choiceLength(data[3],data[4])+(data[1]==3 ? data[3]*route::continuationWords : 0);
        plan.encounters=extra[0];
        plan.variants.assign(extra.begin()+2,extra.begin()+2+extra[1]);
        unsigned pos=2+extra[1];
        for(unsigned i=0;i<rows;++i){
            if(pos>=extra.size())return false;
            const unsigned len=extra[pos++], at=route::header+route::rowWords*i;
            const unsigned next=i+1<rows?data[at+route::rowWords]:static_cast<unsigned>(data.size());
            if(len>extra.size()-pos || data[at]!=cursor || next<=cursor || next>data.size() || data[at+2]>next-cursor)return false;
            if(len && !compileNode(data.data()+cursor,data[at+1],next-cursor-data[at+2],data[1]>=2,
                                   extra.data()+pos,extra.data()+pos+len,stats))return false;
            cursor=next;pos+=len;
        }
        return pos==extra.size();
    }
};

// Rebuild the exact device directory used by FAK2. Formulas and caches are
// host-only, so OpenCL still requires neither FP64 nor a new battle kernel.
class Session {
    resident::Pool pool;
    Tables tables;
public:
    unsigned expand(Values& wire,std::vector<batch::Reduction>& plans,Counts& counts){
        std::vector<resident::Member> entries;
        if(wire.size()<7 || !pool.expand(wire,entries) || entries.empty() || entries.size()>batch::maxTeams)return 0;
        const auto n=static_cast<unsigned>(entries.size()),samples=wire[3];
        if(!samples || samples>16384 || samples>batch::maxCount/n)return 0;
        const unsigned start=batch::headerWords+n*batch::routeEntryWords;
        Values device(start);
        device[0]=route::batchTag;device[1]=1;device[3]=samples;device[4]=n;
        plans.resize(n);counts={};
        std::vector<unsigned> steps;
        for(unsigned i=0;i<n;++i){
            auto& packet=entries[i].data;
            auto& plan=plans[i];
            if(packet.size()<route::header || packet[3]!=samples || packet.size()>batch::maxExpandedWords-device[5] ||
                !tables.compile(packet,entries[i].extra,plan,counts))return 0;
            const unsigned size=route::validatePacket(packet,&steps,true,route::waveTag);
            if(!size || size>batch::maxResultWords-device[6] ||
               (!plan.variants.empty() && !route::validVariants(packet,steps,plan.encounters,plan.variants)))return 0;
            const unsigned at=batch::headerWords+batch::routeEntryWords*i;
            device[at]=static_cast<unsigned>(device.size());device[at+1]=device[6];device[at+2]=i+1;
            device[5]+=static_cast<unsigned>(packet.size());device[6]+=size;
            device.insert(device.end(),packet.begin(),packet.end());
        }
        device[2]=static_cast<unsigned>(device.size());wire.swap(device);return wire[6];
    }
};
} // namespace compiler
