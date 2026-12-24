#pragma once
#include "batch.hpp"

#include <set>
#include <string_view>

namespace batch {
constexpr unsigned pageWords = 256, maxExpandedWords = 16777216;
constexpr unsigned routeEntryWords = 3;

struct Reduction {
    unsigned encounters = 0;
    Words variants; // Empty for an ordinary compact member.
};

inline bool validRouteDimensions(const Words& data, unsigned tag = route::batchTag) {
    if (data.size() < headerWords || data[0] != tag || data[1] != version ||
        data[2] != data.size() || !data[3] || data[3] > 16384 || !data[4] || data[4] > maxTeams)
        return false;
    return data[3] <= maxCount / data[4] && data[5] && data[5] <= maxExpandedWords;
}

// Only the host constructs this layout: [FAK1, 1, size, samples, n, expanded,
// outputWords], then n (FAP1 offset, output offset, owner) triples and complete
// FAP1 frames. The larger internal limit must never apply to stdin.
inline bool validExpandedRouteHeader(const Request& request) {
    const auto& data = request.input;
    return request.tag == route::batchTag && validRouteDimensions(data) &&
           data.size() == headerWords + routeEntryWords*data[4] + data[5] && data[6] == request.resultWords;
}

// Normalize a word stream into the same single-member device directory as
// FAK1. Copy runs may overlap but can only refer to already decoded words.
inline unsigned expandBlocks(Words& wire) {
    if (wire.size()<7 || wire[4]<route::header || wire[4]>maxExpandedWords) return 0;
    const unsigned length=wire[4];
    Words packet(length);
    unsigned pos=5, at=0;
    while (pos<wire.size()) {
        const unsigned code=wire[pos++], count=code & 0x7fffffffu;
        if (!count || count>length-at) return 0;
        if (code>>31) {
            if (count<4 || pos>=wire.size() || !wire[pos] || wire[pos]>at) return 0;
            const unsigned distance=wire[pos++];
            for (unsigned i=0;i<count;++i,++at) packet[at]=packet[at-distance];
        } else {
            if (count>wire.size()-pos) return 0;
            std::copy_n(wire.data()+pos,count,packet.data()+at);pos+=count;at+=count;
        }
    }
    if (at!=length || packet[1]!=2 || packet[3]!=wire[3]) return 0;
    std::vector<unsigned> owners;
    const unsigned out=route::validatePacket(packet,&owners,true);
    if (!out || out>maxResultWords) return 0;
    const unsigned start=headerWords+routeEntryWords;
    wire.resize(start+length);
    const unsigned directory[]={route::batchTag,version,start+length,packet[3],1,length,out,start,0,1};
    std::copy_n(directory,start,wire.data());
    std::copy(packet.begin(),packet.end(),wire.begin()+start);
    return out;
}

// Validate the entire wire directory before allocating the expanded buffer.
// Even the final partial page of each member participates in deduplication.
inline unsigned expandRoutes(Words& wire, std::vector<Reduction>* reductions = nullptr) {
    const unsigned tag = reductions ? route::waveTag : route::batchTag;
    if (!validRouteDimensions(wire,tag) || !validHeader(wire.data())) return 0;
    const unsigned n = wire[4], expanded = wire[5], pages = wire[6];
    const unsigned entryWords = reductions ? 5 : 3;
    unsigned refs = headerWords + entryWords*n;
    if (refs > wire.size() || !pages || pages > (wire.size()-refs)/pageWords) return 0;
    if (reductions) reductions->resize(n);
    unsigned total = 0, refCount = 0, lastOwner = 0;
    for (unsigned i = 0; i < n; ++i) {
        const auto* member = wire.data()+headerWords+entryWords*i;
        const unsigned length = member[0], owner = member[1], count = member[2];
        // A single dictionary-compressed journey may use the full expansion
        // budget. The wire cap and each embedded FAC1 table cap stay unchanged.
        if (length < route::header || length > expanded-total ||
            owner <= lastOwner || owner > maxTeams || count < (length+pageWords-1)/pageWords ||
            count > (length+pageWords-1)/pageWords+512*6) return 0;
        if (reductions) {
            // FAK2 extends each triple with (encounters, labels). The labels
            // follow the entire directory, before the common page references.
            const unsigned encounters = member[3], labels = member[4];
            if (encounters > 16 || labels > 512 || labels > wire.size()-refs || (!labels && encounters)) return 0;
            auto& plan = (*reductions)[i];
            plan.encounters = encounters;
            plan.variants.assign(wire.begin()+refs,wire.begin()+refs+labels);
            refs += labels;
        }
        lastOwner = owner;
        total += length;
        refCount += count;
    }
    const unsigned pageStart = refs+refCount;
    if (total != expanded || pageStart + pages*pageWords != wire.size()) return 0;

    unsigned next = 0;
    std::set<std::string_view> dictionary;
    for (unsigned j = refs; j < pageStart; ++j) {
        const unsigned id = wire[j] & 0xffffffu;
        if (id > next || id >= pages) return 0;
        if (id == next) {
            const auto* page = wire.data()+pageStart+id*pageWords;
            if (!dictionary.emplace(reinterpret_cast<const char*>(page), pageWords*sizeof(*page)).second) return 0;
            ++next;
        }
    }
    if (next != pages) return 0;

    const unsigned start = headerWords + routeEntryWords*n;
    Words device, packet;
    device.reserve(start+expanded);
    device.resize(start);
    std::copy_n(wire.data(), 6, device.data());
    device[0] = route::batchTag;
    device[2] = start+expanded;
    std::vector<unsigned> rowSteps;
    unsigned ref = refs, output = 0;
    for (unsigned i = 0; i < n; ++i) {
        const auto* member = wire.data()+headerWords+entryWords*i;
        const unsigned length = member[0];
        packet.resize(length);
        unsigned at = 0;
        for (unsigned j = 0; j < member[2]; ++j) {
            const unsigned code = wire[ref++], take = (code >> 24)+1;
            const auto* page = wire.data()+pageStart+(code & 0xffffffu)*pageWords;
            if (take > length-at) return 0;
            for (unsigned k = take; k < pageWords; ++k) if (page[k]) return 0;
            std::copy_n(page, take, packet.data()+at);
            at += take;
        }
        if (at != length || packet[3] != wire[3]) return 0;
        const unsigned words = route::validatePacket(packet, &rowSteps, true, tag);
        if (!words || words > maxResultWords-output) return 0;
        if (reductions) {
            const auto& plan = (*reductions)[i];
            if (!plan.variants.empty() && !route::validVariants(packet,rowSteps,plan.encounters,plan.variants)) return 0;
        }
        auto* entry = device.data()+headerWords+routeEntryWords*i;
        entry[0] = static_cast<unsigned>(device.size());
        entry[1] = output;
        entry[2] = member[1];
        output += words;
        device.insert(device.end(), packet.begin(), packet.end());
    }
    device[6] = output;
    wire.swap(device);
    return output;
}
} // namespace batch
