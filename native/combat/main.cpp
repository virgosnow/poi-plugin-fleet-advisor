#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <fcntl.h>
#include <io.h>

#include <algorithm>
#include <charconv>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <future>
#include <iterator>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

#include "opencl.hpp"
#include "battle.cl"
#include "route_batch.hpp"
#include "route_pool.hpp"
#include "route_summary.hpp"
#include "score.hpp"
#include "compiler.hpp"
#include "node_stream.hpp"

namespace {
using batch::Words;
using Clock = std::chrono::steady_clock;
using Milliseconds = std::chrono::duration<double, std::milli>;
constexpr uint32_t timedRoute = 0x46415054; // FAPT: FAP1 payload, four extra doubles in the reply.
static_assert(route::resultWords == FAC_STEP_WORDS && route::compactWords == FAC_COMPACT_STEP &&
              route::detailPrefix == FAC_ROUTE_PREFIX);
static_assert(route::continuation == FAC_ROUTE_CONTINUATION && route::continuationWords == FAC_ROUTE_STATE_WORDS &&
              route::header == FAC_ROUTE_HEADER && route::wideWords == FAC_WIDE_STEP && route::wideCompact == FAC_WIDE_COMPACT);
static_assert(route::batchTag == FAC_ROUTE_BATCH && batch::headerWords == FAC_ROUTE_BATCH_HEADER &&
              batch::routeEntryWords == FAC_ROUTE_BATCH_ENTRY);

unsigned parseNumber(std::string_view text) {
    unsigned value;
    const auto end = text.data() + text.size();
    const auto parsed = std::from_chars(text.data(), end, value);
    if (parsed.ec != std::errc{} || parsed.ptr != end)
        throw std::runtime_error("Expected an unsigned decimal integer");
    return value;
}

std::string kernelSource() {
    std::wstring path(32768, L'\0');
    const DWORD size = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
    if (!size || size >= path.size()) throw std::runtime_error("Cannot locate combat.exe");
    path.resize(size);
    std::ifstream file(std::filesystem::path(path).parent_path() / L"battle.cl", std::ios::binary);
    if (!file) throw std::runtime_error("Cannot open battle.cl next to combat.exe");
    return std::string(std::istreambuf_iterator<char>(file), {});
}

void writeBytes(const void* data, size_t size) {
    if (std::fwrite(data, 1, size, stdout) != size) throw std::runtime_error("Output write failed");
}

void flushOutput() {
    if (std::fflush(stdout)) throw std::runtime_error("Output flush failed");
}

void listDevices() {
    constexpr char hex[] = "0123456789abcdef";
    std::string json = "[";
    for (const auto& name : gpu_names()) {
        if (json.size() > 1) json += ',';
        json += '"';
        for (unsigned char c : name) {
            if (c < 0x20) {
                json += "\\u00";
                json += hex[c >> 4];
                json += hex[c & 15];
            } else {
                if (c == '"' || c == '\\') json += '\\';
                json += static_cast<char>(c);
            }
        }
        json += '"';
    }
    json += "]\n";
    writeBytes(json.data(), json.size());
    flushOutput();
}

void readWords(uint32_t* dest, unsigned count) {
    if (std::fread(dest, sizeof(uint32_t), count, stdin) != count)
        throw std::runtime_error("Incomplete frame body");
}

// FAH1 wraps a single direct compact route. The version, variant metadata
// and pool lifetime belong to the wire, not to the GPU kernel or FAV replay.
struct JourneyChannel {
    route::RowPool pool;
    Words wire;
    batch::Reduction plan;
    std::vector<batch::Reduction> wave;
    std::optional<compiler::Session> session;
    std::optional<node_stream::Session> nodes;
    compiler::Counts counts;

    void read(batch::Request& request, const uint32_t* h) {
        if (h[1] != 1 || h[2] < 8 || h[2] > batch::maxWords || !h[3] || h[3] > 16384)
            throw std::runtime_error("Invalid journey envelope");
        unsigned meta[3];
        readWords(meta,3);
        const unsigned flags = meta[0], rows = meta[2];
        const bool reduce = (flags & 1) != 0;
        auto& [encounters,variants] = plan;
        encounters = meta[1];
        if (!flags || flags > 3 || encounters > 16 || rows > 512 || h[2] <= 7+rows ||
            (reduce ? !rows || h[3] < 128 || h[3]%64 : rows || encounters))
            throw std::runtime_error("Invalid journey summary dimensions");
        variants.resize(rows);
        if (rows) readWords(variants.data(),rows);
        const unsigned length = h[2]-7-rows;
        auto& input = request.input;
        if (flags & 2) {
            wire.resize(length);
            readWords(wire.data(),length);
            if (!pool.expand(wire.data(),length,input)) throw std::runtime_error("Invalid journey row reference");
        } else {
            pool.clear();
            input.resize(length);
            readWords(input.data(),length);
        }
        request.tag = route::aggregate;
        if (input.size() < route::header || input.size() > batch::maxWords || input[3] != h[3] ||
            (reduce && input[6] != rows)) throw std::runtime_error("Invalid journey payload");
        request.resultWords = route::validatePacket(input,&request.rowSteps,true,request.tag);
        if (!request.resultWords || request.resultWords > batch::maxResultWords)
            throw std::runtime_error("Invalid journey packet");
        if (reduce && !route::validVariants(input,request.rowSteps,encounters,variants))
            throw std::runtime_error("Invalid journey encounter");
    }
};

// Windows x64 uses the wire format's little-endian uint32_t representation.
bool readFrame(batch::Request& request, std::optional<RouteProfile>& profile, JourneyChannel& channel) {
    uint32_t header[route::replayHeader];
    static_assert(route::replayHeader >= batch::headerWords);
    constexpr size_t prefix = 4 * sizeof(uint32_t);
    const size_t bytes = std::fread(header, 1, prefix, stdin);
    if (!bytes && std::feof(stdin) && !std::ferror(stdin)) return false;
    if (bytes != prefix) throw std::runtime_error("Incomplete frame header");
    profile.reset();
    const unsigned wireTag = header[0];
    if (wireTag == route::aggregate) {
        channel.read(request,header);
        return true;
    }
    if (request.tag == route::aggregate) channel.pool.clear();
    if (wireTag == timedRoute) profile.emplace();
    if (profile || route::isFull(wireTag)) header[0] = route::tag;
    if (wireTag == resident::tag || wireTag == node_stream::tag) {
        if (header[1] != 1 || header[2] < 7 || header[2] > batch::maxWords || !header[3] || header[3] > 16384)
            throw std::runtime_error("Invalid compiler header");
    } else if (!batch::validHeader(header,wireTag)) throw std::runtime_error("Invalid frame header");

    auto& input = request.input;
    unsigned start = 4;
    if (route::isReplay(wireTag)) {
        readWords(header + start, route::replayHeader - start);
        // Check against the last successful wire request, not just the normalized
        // FAP1 header: FAPT/FAP1 evict, and compact/detail may be the same size.
        if (!request.residentRoute() || header[1] != input[1] || route::isCompact(wireTag) != route::isCompact(request.tag) ||
            header[7] != request.routeGeneration || !std::equal(header + 3, header + 7, input.begin() + 3) ||
            header[2] != route::replayHeader + route::choiceLength(input[3], input[4]))
            throw std::runtime_error("Invalid frame: no matching resident route");
        readWords(input.data() + route::choiceStart(input[6]), header[2] - route::replayHeader);
        if (!route::validChoices(input, &request.rowSteps, true))
            throw std::runtime_error("Invalid frame: route choices");
        request.tag = wireTag;
        return true;
    }
    request.tag = wireTag;
    request.rowSteps.clear();
    if (request.tag == batch::full || request.tag == batch::reseed) {
        start = batch::headerWords;
        readWords(header + 4, start - 4);
        if (!batch::validBatchHeader(header)) throw std::runtime_error("Invalid frame batch header");
        if (request.tag == batch::reseed) {
            if (input.empty() || !request.multiple() || header[3] != input[3] ||
                header[4] != input[4] || header[5] != input[5])
                throw std::runtime_error("Invalid frame: no matching resident batch");
            readWords(input.data() + input[6], header[3]);
            return true;
        }
    }

    input.resize(header[2]);
    std::copy_n(header, start, input.data());
    readWords(input.data() + start, header[2] - start);
    if (request.tag == node_stream::tag) {
        if (!channel.nodes) channel.nodes.emplace();
        request.resultWords = channel.nodes->expand(input,channel.wave,channel.counts);
    } else if (request.tag == resident::tag) {
        if (!channel.session) channel.session.emplace();
        request.resultWords = channel.session->expand(input,channel.wave,channel.counts);
    } else if (request.tag == batch::blocks) {
        request.resultWords = batch::expandBlocks(input);
    } else if (request.tag == arrival::tag) {
        request.resultWords = arrival::check(input);
    } else if (wireTag == route::waveTag || request.routeBatch()) {
        request.resultWords = batch::expandRoutes(input,wireTag == route::waveTag ? &channel.wave : nullptr);
    } else if (request.journey()) {
        const auto startValidation = profile ? Clock::now() : Clock::time_point{};
        request.resultWords = route::validatePacket(input, route::isFull(wireTag) ? &request.rowSteps : nullptr,
                                                    route::isCompact(wireTag), wireTag);
        if (profile) profile->validateMs = Milliseconds(Clock::now() - startValidation).count();
    } else if (request.multiple()) {
        request.resultWords = batch::validateTables(input);
    } else {
        if (!validate(input)) throw std::runtime_error("Invalid frame body");
        request.resultWords = frame::resultWords(input[0], input[3], input[1], input[1] == 6 && (input[48] >> 31));
    }
    if (!request.resultWords || request.resultWords > batch::maxResultWords)
        throw std::runtime_error("Invalid frame body or result length");
    if (route::isFull(wireTag)) {
        if (request.routeGeneration == UINT32_MAX) throw std::runtime_error("Invalid frame: route generation exhausted");
        ++request.routeGeneration; // No further request is read if dispatch or reply fails.
    }
    return true;
}

void runCpu(const batch::Request& request, Words& results, unsigned threads) {
    const auto& input = request.input;
    const unsigned count = request.items();
    const auto runItem = request.journey() ? (route::isCompact(request.tag) ? simulateCompactRoute : simulateRoute)
        : request.multiple()
        ? (request.summary() ? summarizeBatchItem : simulateBatchItem)
        : (request.summary() ? summarize : simulate);
    const unsigned workers = std::min(count, threads);
    auto runSlice = [&](unsigned worker) {
        const unsigned end = count * (worker + 1) / workers;
        for (unsigned i = count * worker / workers; i < end; ++i)
            runItem(input.data(), results.data(), i);
    };
    std::vector<std::future<void>> tasks;
    for (unsigned i = 1; i < workers; ++i)
        tasks.push_back(std::async(std::launch::async, runSlice, i));
    runSlice(0);
    for (auto& task : tasks) task.get();
}

void serve(unsigned threads, OpenCL* gpu) {
    batch::Request request;
    Words results;
    std::optional<RouteProfile> profile;
    JourneyChannel channel;
    while (readFrame(request, profile, channel)) {
        const unsigned size = request.resultWords, replyTag = request.tag;
        const bool nodes = replyTag == node_stream::tag, compiled = nodes || replyTag == resident::tag;
        if (replyTag == batch::blocks || replyTag == route::waveTag || compiled) request.tag = route::batchTag;
        if (gpu) {
            results.resize(size);
            gpu->run(request, results, profile ? &*profile : nullptr);
        } else {
            results.assign(size, 0); // CPU summary accumulates into each row.
            const auto start = profile ? Clock::now() : Clock::time_point{};
            runCpu(request, results, threads);
            if (profile) profile->computeMs = Milliseconds(Clock::now() - start).count();
        }
        if (results.size() != size) throw std::runtime_error("Unexpected result length");

        if (replyTag == route::waveTag || compiled) {
            if (!route::summarizeWave(request.input,results,channel.wave))
                throw std::runtime_error("Invalid wave result");
        } else if (replyTag == route::aggregate && !channel.plan.variants.empty()) {
            const unsigned length = route::summarizeJourneys(request.input.data(),results.data(),size,channel.plan,0);
            if (!length) throw std::runtime_error("Invalid journey result");
            results.resize(length);
        }
        const auto& reply = results;
        const uint32_t header[] = {replyTag, replyTag == route::aggregate ? 1u : request.input[1],
                                   4u + static_cast<unsigned>(reply.size()) + (profile || nodes ? 8u : compiled ? 4u : 0u), request.input[3]};
        writeBytes(header, sizeof(header));
        writeBytes(reply.data(), reply.size() * sizeof(uint32_t));
        if (compiled) {
            const auto& c = channel.counts;
            const uint32_t counters[] = {c.damage,c.damageHits,c.attacks,c.attackHits};
            writeBytes(counters,sizeof(counters));
            if (nodes) {
                const uint32_t curves[] = {c.aviation,c.aviationHits,c.ground,c.groundHits};
                writeBytes(curves,sizeof(curves));
            }
        }
        if (profile) {
            const double times[] = {profile->computeMs, profile->uploadMs, profile->downloadMs, profile->validateMs};
            static_assert(sizeof(times) == 8 * sizeof(uint32_t));
            writeBytes(times, sizeof(times));
        }
        flushOutput();
    }
}
} // namespace

int main(int argc, char** argv) {
    try {
        if (_setmode(_fileno(stdout), _O_BINARY) == -1)
            throw std::runtime_error("Cannot set binary stdout");
        if (argc == 2 && std::string_view(argv[1]) == "--list") {
            listDevices();
            return 0;
        }
        if (_setmode(_fileno(stdin), _O_BINARY) == -1)
            throw std::runtime_error("Cannot set binary stdin");
        if (argc == 2 && std::string_view(argv[1]) == "--score") return score::serve();
        if (argc != 3 || (std::string_view(argv[1]) != "--cpu" && std::string_view(argv[1]) != "--gpu"))
            throw std::runtime_error("Usage: combat.exe --list | --cpu N | --gpu INDEX | --score");
        const unsigned value = parseNumber(argv[2]);
        if (std::string_view(argv[1]) == "--cpu") {
            if (!value || value > 64) throw std::runtime_error("CPU thread count must be 1..64");
            serve(value, nullptr);
        } else {
            OpenCL gpu(value, kernelSource());
            serve(0, &gpu);
        }
        return 0;
    } catch (const std::exception& error) {
        std::fprintf(stderr, "combat: %s\n", error.what());
    } catch (...) {
        std::fprintf(stderr, "combat: unknown error\n");
    }
    return 1;
}
