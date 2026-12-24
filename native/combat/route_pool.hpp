#pragma once
#include "batch.hpp"
#include <array>
#include <deque>

namespace route {
// One synchronous child stream. The caller still validates the complete FAP1
// and must clear/close on any downstream failure before reading another frame.
class RowPool {
    using Words = batch::Words;
    struct Row {
        std::array<std::uint32_t, rowWords-1> descriptor; // everything except the absolute offset
        unsigned offset, size;
    };
    struct Frame {
        unsigned generation, version, size;
        std::vector<Row> rows;
        Words body;
    };
    std::deque<Frame> frames;
    unsigned generation = 0, words = 0;
    static constexpr unsigned maxFrames = 4;

    static bool validBody(const std::uint32_t* data, unsigned length, unsigned width, bool wide) {
        if (width < 68 || width > length) return false;
        if (!wide) return length == 4*width;
        const unsigned tiers = data[1] == 6 ? 5 : 4;
        const auto* patches = data+width;
        if (length-width < tiers || patches[0] != tiers || patches[tiers-1] != length-width) return false;
        for (unsigned i = 1; i < tiers; ++i)
            if (patches[i] < patches[i-1] || (patches[i]-patches[i-1])%2) return false;
        return true;
    }

    // [0, generation, FAP1] or [1, generation, FAP1 prefix, (source, row)*, literals].
    // The prefix is unmodified through the last choice / v3 arrival. Never
    // consult the pending frame, including its already decoded literal rows.
    bool decode(const std::uint32_t* payload, unsigned length, Words& input) {
        if (!payload || length < 2+header || length > batch::maxWords || payload[0] > 1 ||
            !payload[1] || payload[1] != generation+1) return false;
        const bool indexed = payload[0] != 0;
        const auto* data = payload+2;
        const unsigned version = data[1], total = data[2], samples = data[3], steps = data[4], count = data[6];
        if (data[0] != tag || version < 1 || version > continuation || total >= batch::maxWords ||
            !samples || samples > 16384 || !steps || steps > 12 || !data[5] || data[5] > 6 || !count || count > 512 ||
            (indexed ? length >= total : length != total+2)) return false;
        const unsigned prefix = choiceStart(count)+choiceLength(samples,steps)+
                                (version == continuation ? samples*continuationWords : 0);
        unsigned pos = 2+prefix+(indexed ? 2*count : 0);
        if (prefix >= total || pos > length || data[header] != prefix) return false;
        if (!frames.empty() && frames.front().version != version) clear();
        Frame next{payload[1],version,total-prefix,{},{}};
        next.rows.reserve(count);
        input.reserve(total);
        input.assign(data,data+prefix);
        for (unsigned i = 0; i < count; ++i) {
            const auto* entry = data+header+i*rowWords;
            const unsigned start = entry[0], end = i+1 == count ? total : entry[rowWords];
            if (end <= start || end > total || entry[2] > end-start || entry[3] > 2 || entry[4] > 1) return false;
            const unsigned size = end-start;
            const auto* ref = data+prefix+(indexed ? 2*i : 0);
            if (indexed && ref[0]) {
                const auto source = std::find_if(frames.begin(),frames.end(),[&](const Frame& f) {
                    return f.generation == ref[0];
                });
                if (source == frames.end() || ref[1] >= source->rows.size()) return false;
                const auto& row = source->rows[ref[1]];
                if (row.size != size || !std::equal(row.descriptor.begin(),row.descriptor.end(),entry+1))
                    return false;
                const auto* first = source->body.data()+row.offset;
                input.insert(input.end(),first,first+size);
            } else {
                if ((indexed && ref[1]) || size > length-pos ||
                    !validBody(payload+pos,size-entry[2],entry[1],version != 1)) return false;
                input.insert(input.end(),payload+pos,payload+pos+size);
                pos += size;
            }
            next.rows.push_back({{entry[1],entry[2],entry[3],entry[4]},start-prefix,size});
        }
        if (pos != length || input.size() != total) return false;
        next.body.assign(input.begin()+prefix,input.end());
        generation = next.generation;
        words += next.size;
        frames.push_front(std::move(next));
        // Charge whole rows even when storage is shared, exactly as on the JS side.
        while (frames.size() > maxFrames || words > batch::maxWords) {
            words -= frames.back().size;
            frames.pop_back();
        }
        return true;
    }

public:
    void clear() {
        frames.clear();
        words = 0; // A protocol switch does not recycle generation numbers.
    }
    bool expand(const std::uint32_t* payload, unsigned length, std::vector<std::uint32_t>& input) {
        if (decode(payload,length,input)) return true;
        clear();
        input.clear();
        return false;
    }
};
} // namespace route
