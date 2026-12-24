#pragma once
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <stdexcept>
#include <vector>
#include "score_fit.hpp"
#include "score_projection.hpp"

// FASB: a single bounded, offline request. Neither side sends instance IDs,
// slot permissions, inventory choices, nor floating-point ranking weights.
namespace score {
using Word = int32_t;
using Words = std::vector<Word>;
constexpr Word tag = 0x46415342, version = 2, maxWords = 4194304;
inline void check(bool ok) { if (!ok) throw std::runtime_error("Invalid score frame"); }
struct Reader {
    const Words& input;
    size_t at = 6;
    Word take(Word lo, Word hi) {
        check(at < input.size());
        const auto v = input[at++];
        check(lo <= v && v <= hi);
        return v;
    }
    Words list() {
        const auto n = take(0, 256);
        Words values;
        for (int i = 0; i < n; ++i) values.push_back(take(0, 65535));
        return values;
    }
};
inline bool has(const Words& values, Word x) {
    return std::find(values.begin(), values.end(), x) != values.end();
}
struct Hull { Word id, type, cls; Words ancestors; };
struct Item { Word id, star, type, radar; };
struct Rule {
    std::array<Word,8> bonus{};
    Word num, remodel, radar, required, level;
    Words ids, types, ships, hullTypes, classes, countries, bases, partners, partnerTypes;
    Rule(Reader& in, int columns) {
        for (int k = 0; k < columns; ++k) bonus[k] = in.take(-100,100);
        num = in.take(0,6); remodel = in.take(0,10); radar = in.take(0,15);
        required = in.take(0,6); level = in.take(0,10);
        ids = in.list(); types = in.list(); ships = in.list(); hullTypes = in.list();
        classes = in.list(); countries = in.list(); bases = in.list();
        partners = in.list(); partnerTypes = in.list();
        check(ids.empty() != types.empty() && partners.empty() == (required == 0));
    }
    bool matches(const Hull& h) const {
        return (ships.empty() || has(ships,h.id)) && (hullTypes.empty() || has(hullTypes,h.type)) &&
            (classes.empty() || has(classes,h.cls)) && (countries.empty() || has(countries,h.cls)) &&
            (bases.empty() || std::any_of(bases.begin(),bases.end(),[&](Word id){return has(h.ancestors,id);}));
    }
    // Five independent 3-bit counters. Six slots including expansion means
    // addition never carries into an adjacent field. A required set counts
    // ALL copies, but only one has to reach its separate star threshold.
    Word features(const Item& e) const {
        Word mask = e.star >= remodel && (ids.empty() ? has(types,e.type) : has(ids,e.id)) ? 1 : 0;
        if (has(partners,e.id)) mask |= 8 | (e.star >= level ? 64 : 0);
        if (radar && (e.radar & radar) == radar) mask |= 512;
        if (has(partnerTypes,e.type)) mask |= 4096;
        return mask;
    }
};
inline Words compile(const Words& input) {
    Reader in{input};
    const int nh = input[3], ng = input[4], nr = input[5];
    check(nh > 0 && nh <= 1024 && ng > 0 && ng <= 4096 && nr > 0 && nr <= 4096);
    check(nh * ng <= 262144 && ng * nr <= 8388608 && nh * nr <= 1048576);
    std::vector<Item> items;
    for (int i = 0; i < ng; ++i) items.push_back({in.take(1,65535),in.take(0,10),in.take(1,255),in.take(0,15)});
    const bool project = input[1] == 3;
    const int columns = project ? 8 : 7, end = project ? 12 : 7;
    std::vector<EquipmentStats> stats;
    if (project) for (int i = 0; i < ng; ++i) stats.emplace_back(in);
    std::vector<Hull> hulls;
    for (int i = 0; i < nh; ++i) hulls.push_back({in.take(1,65535),in.take(1,255),in.take(0,65535),in.list()});
    std::vector<Rule> rules;
    for (int i = 0; i < nr; ++i) rules.emplace_back(in,columns);
    check(in.at == input.size());
    // Build each equipment-to-rule index once, then join to each unique hull.
    // Fold the exact empty-slot result into seven signed columns. Only
    // interactions retain sparse (rule, feature) pairs for outfit-time deltas.
    std::vector<Words> features(ng);
    for (int i = 0; i < ng; ++i) for (int j = 0; j < nr; ++j) {
        const Word f = rules[j].features(items[i]);
        if (f) features[i].push_back((j << 15) | f);
    }
    Words out(input.begin(),input.begin()+6);
    Words enabled(nr);
    size_t work = 0;
    for (const auto& hull : hulls) {
        for (int j = 0; j < nr; ++j) enabled[j] = rules[j].matches(hull);
        for (int i = 0; i < ng; ++i) {
            const auto& index = features[i];
            work += index.size(); check(work <= 33554432);
            const auto start = out.size();
            out.resize(start+end+1);
            for (const auto packed : index) {
                const auto j = packed >> 15;
                if (!enabled[j]) continue;
                const auto& r = rules[j];
                const auto f = packed & 32767;
                if (r.num || r.required || r.radar || !r.partnerTypes.empty()) out.push_back(packed);
                if ((f & 1) && r.num <= 1 && (!r.required || (r.required == 1 && (f & 64))) &&
                    (!r.radar || (f & 512)) && (r.partnerTypes.empty() || (f & 4096)))
                    for (int k = 0; k < columns; ++k) out[start+k] += r.bonus[k];
            }
            if (project) {
                // Raw + standalone blue. Context-dependent rules are corrected
                // by the same sparse feature counts as the affinity scorer.
                out[start+8] = stats[i].fire + out[start];
                out[start+9] = stats[i].torpedo + out[start+1];
                out[start+10] = stats[i].avoid + out[start+3];
                out[start+11] = stats[i].armor + out[start+5];
            }
            check(out.size() <= maxWords);
            out[start+end] = static_cast<Word>(out.size());
        }
    }
    out[2] = static_cast<Word>(out.size());
    if (project) for (int i = 0; i < ng; ++i) stats[i].append(out,items[i].type,items[i].star);
    return out;
}
inline int serve() {
    Words input(6);
    check(std::fread(input.data(),sizeof(Word),6,stdin) == 6);
    constexpr Word gunTag = 0x46415347;
    const bool guns = input[0] == gunTag;
    if (guns) input[0] = tag;
    check(input[0] == tag && (input[1] == version || (guns && input[1] == 3)) && input[2] >= 6 && input[2] <= maxWords);
    input.resize(input[2]);
    check(std::fread(input.data()+6,sizeof(Word),input.size()-6,stdin) == input.size()-6);
    check(std::fgetc(stdin) == EOF && !std::ferror(stdin));
    auto out = compile(input);
    if (guns) {
        appendGunFits(out);
        check(out.size() == size_t(out[2])+112+(input[1] == 3 ? 8*input[4] : 0));
        out[0] = gunTag;
    }
    check(std::fwrite(out.data(),sizeof(Word),out.size(),stdout) == out.size() && !std::fflush(stdout));
    return 0;
}
} // namespace score
