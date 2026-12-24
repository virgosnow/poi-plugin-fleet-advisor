#pragma once
#include <deque>
#include "compiler.hpp"

namespace node_stream {
constexpr unsigned tag=0x46414932; // FAI2, immutable compiled nodes
using batch::Words;
struct Node {
    unsigned id=0,width=0;
    Words body;
};
// Rebind only the two repeat fields of a single, already matched squadron.
// Derive addresses here instead of accepting arbitrary patch destinations.
inline bool setRepeats(uint32_t* t,unsigned width,unsigned repeats){
    if(!repeats)return true;
    if(repeats>2 || width<=5289 || !t[5] || t[5]>12)return false;
    unsigned base=0;
    if(t[1]==5 && t[5289]<width-20)base=t[t[5289]+20];
    else if(t[1]==6 && (t[48]>>24)==0x80){
        const unsigned h=t[48]&0xffffffu;
        if(h<width && t[h]<width)base=t[t[h]];
    }
    if(!base || base<=t[7] || base>width-55-t[5] || !t[base] || t[base]>2 ||
       t[base+2]>36 || t[base+3]>12 || t[base+5]>width-base)return false;
    unsigned g=base+55+t[5]+19*t[base+3];
    for(unsigned i=0;i<t[base+2];++i){
        if(t[base+18+i]>256)return false;
        g+=4+t[base+18+i];
    }
    const unsigned end=base+t[base+5];
    if(g+5>end || t[g+4]!=end-g || t[g+1]!=t[base])return false;
    t[base]=t[g+1]=repeats;
    return true;
}
class Session {
    compiler::Tables tables;
    std::deque<Node> nodes;
    unsigned last=0,generation=0,retained=0;
    // Compact and dense frames share the same stored base and overlay list.
    // Each use must supply its own global aircraft mapping and live state.
    const Node* read(const Words& wire,unsigned& pos,unsigned width,compiler::Counts& stats){
        if(pos>=wire.size() || width<68 || width>batch::maxWords)return nullptr;
        const unsigned id=wire[pos++];
        if(id){
            if(id>last || last-id>=nodes.size())return nullptr;
            const auto& node=nodes[nodes.size()-1-(last-id)];
            return node.id==id && node.width==width ? &node : nullptr;
        }
        if(last==UINT32_MAX || wire.size()-pos<3)return nullptr;
        const unsigned patches=wire[pos++],recipes=wire[pos++],packed=wire[pos++];
        if(packed>width || !packed || patches<4 || patches>batch::maxWords-width || packed+patches>wire.size()-pos ||
           recipes>wire.size()-pos-packed-patches)return nullptr;
        const unsigned size=width+patches;
        while(nodes.size()>=512 || retained+size>batch::maxWords){
            retained-=static_cast<unsigned>(nodes.front().body.size());nodes.pop_front();
        }
        nodes.emplace_back();auto& node=nodes.back();
        node.id=++last;node.width=width;retained+=size;
        if(packed==width){
            node.body.assign(wire.begin()+pos,wire.begin()+pos+size);pos+=size;
        }else{
            node.body.resize(size);
            const unsigned end=pos+packed;
            for(unsigned base=0;base<width;base+=32){
                if(pos>=end)return nullptr;
                unsigned mask=wire[pos++];
                for(unsigned k=0;mask;++k,mask>>=1)if(mask&1){
                    if(base+k>=width || pos>=end || !wire[pos])return nullptr;
                    node.body[base+k]=wire[pos++];
                }
            }
            if(pos!=end)return nullptr;
            std::copy_n(wire.data()+pos,patches,node.body.data()+width);pos+=patches;
        }
        auto* data=node.body.data();const unsigned tiers=data[1]==6?5:4;
        if(patches<tiers || data[width]!=tiers || data[width+tiers-1]!=patches)return nullptr;
        if(!tables.compileNode(data,width,size,true,wire.data()+pos,wire.data()+pos+recipes,stats))return nullptr;
        pos+=recipes;
        // The sparse list is used to materialize narrow frames before the
        // ordinary validator sees them. Permit changes to data, never addresses.
        unsigned cursor=tiers;
        for(unsigned t=1;t<tiers;++t){
            const unsigned end=data[width+t];unsigned prev=0;
            if(end<cursor || end>patches || (end-cursor)%2)return nullptr;
            for(;cursor<end;cursor+=2){
                const unsigned at=data[width+cursor];
                if(at<=prev || at>=width)return nullptr;
                prev=at;
            }
        }
        return &node;
    }
public:
    unsigned expand(Words& wire,std::vector<batch::Reduction>& plans,compiler::Counts& stats){
        if(wire.size()<7 || wire[0]!=tag || wire[1]!=1 || wire[2]!=wire.size() || wire.size()>batch::maxWords ||
           !wire[4] || wire[4]!=generation+1 || !wire[5] || wire[5]>batch::maxTeams || !wire[6] || wire[6]>batch::maxExpandedWords)return 0;
        const auto samples=wire[3],count=wire[5],total=wire[6];
        if(!samples || samples>16384 || samples>batch::maxCount/count)return 0;
        const unsigned start=batch::headerWords+count*batch::routeEntryWords;
        Words device(start);device.reserve(start+total);
        device[0]=route::batchTag;device[1]=1;device[2]=start+total;device[3]=samples;device[4]=count;device[5]=total;
        unsigned pos=7;plans.resize(count);stats={};
        Words packet;std::vector<unsigned> steps;
        for(unsigned i=0;i<count;++i){
            if(wire.size()-pos<2)return 0;
            auto& plan=plans[i];plan.encounters=wire[pos++];const unsigned labels=wire[pos++];
            if(labels>512 || plan.encounters>16 || (!labels&&plan.encounters) || labels>wire.size()-pos)return 0;
            plan.variants.assign(wire.begin()+pos,wire.begin()+pos+labels);pos+=labels;
            if(wire.size()-pos<route::header)return 0;
            const auto* p=wire.data()+pos;
            const unsigned version=p[1],size=p[2],n=p[4],rows=p[6];
            if(p[0]!=route::tag || version<1 || version>3 || size>start+total-device.size() || p[3]!=samples ||
               !n || n>12 || !rows || rows>512 || (labels&&labels!=rows))return 0;
            const unsigned prefix=route::choiceStart(rows)+route::choiceLength(samples,n)+(version==3?samples*route::continuationWords:0);
            if(prefix>=size || prefix>wire.size()-pos)return 0;
            packet.assign(p,p+prefix);packet.reserve(size);pos+=prefix;
            for(unsigned j=0;j<rows;++j){
                const auto* row=p+route::header+j*route::rowWords;
                const unsigned offset=row[0],width=row[1],extra=row[2];
                if(offset!=packet.size() || offset>=size || width>size-offset)return 0;
                if(pos>=wire.size())return 0;
                const unsigned repeats=wire[pos++];
                const auto* node=read(wire,pos,width,stats);if(!node)return 0;
                const auto& body=node->body;
                if(version==1){
                    if(body[1]>=5 || repeats || width>(size-offset)/4)return 0;
                    for(unsigned t=0;t<4;++t){
                        const auto dst=packet.size();packet.insert(packet.end(),body.begin(),body.begin()+width);
                        if(t)for(unsigned k=body[width+t-1];k<body[width+t];k+=2)
                            packet[dst+body[width+k]]=body[width+k+1];
                    }
                }else{
                    if(body.size()>size-offset)return 0;
                    packet.insert(packet.end(),body.begin(),body.end());
                    if(!setRepeats(packet.data()+offset,width,repeats))return 0;
                }
                if(extra>size-packet.size() || extra>wire.size()-pos)return 0;
                packet.insert(packet.end(),wire.begin()+pos,wire.begin()+pos+extra);pos+=extra;
            }
            if(packet.size()!=size)return 0;
            const unsigned output=route::validatePacket(packet,&steps,true,route::waveTag);
            if(!output || output>batch::maxResultWords-device[6] ||
               (labels && !route::validVariants(packet,steps,plan.encounters,plan.variants)))return 0;
            const unsigned at=batch::headerWords+batch::routeEntryWords*i;
            device[at]=static_cast<unsigned>(device.size());device[at+1]=device[6];device[at+2]=i+1;
            device[6]+=output;device.insert(device.end(),packet.begin(),packet.end());
        }
        if(pos!=wire.size() || device.size()!=start+total)return 0;
        ++generation;wire.swap(device);return wire[6];
    }
};
} // namespace node_stream
