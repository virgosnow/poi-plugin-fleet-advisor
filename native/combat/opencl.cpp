#include "opencl.hpp"
#include "route_batch.hpp"

#include <stdexcept>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <algorithm>
#include <array>
#include <cstddef>
#include <mutex>
#include <type_traits>
#include <utility>

namespace {
using std::size_t;
using Int = int32_t;
using UInt = uint32_t;
using Flags = uint64_t;
using Platform = struct _cl_platform_id*;
using Device = struct _cl_device_id*;
using Context = struct _cl_context*;
using Queue = struct _cl_command_queue*;
using Program = struct _cl_program*;
using Kernel = struct _cl_kernel*;
using Buffer = struct _cl_mem*;
using Event = struct _cl_event*;
using ContextCallback = void (WINAPI*)(const char*, const void*, size_t, void*);
using BuildCallback = void (WINAPI*)(Program, void*);

constexpr Int deviceNotFound = -1;
constexpr Int platformNotFound = -1001;
constexpr Flags deviceTypeGpu = 1u << 2;
constexpr UInt deviceName = 0x102B;
constexpr intptr_t contextPlatform = 0x1084;
constexpr UInt programBuildLog = 0x1183;
constexpr Flags memReadOnly = 1u << 2;
constexpr Flags memCopyHostPtr = 1u << 5;
constexpr UInt blocking = 1;
constexpr Flags queueProfilingEnable = 1u << 1;
constexpr UInt profilingStart = 0x1282, profilingEnd = 0x1283;

constexpr size_t maxSourceBytes = 4u << 20;
constexpr UInt maxPlatforms = 64;
constexpr UInt maxDevices = 256;

using Module = std::unique_ptr<std::remove_pointer_t<HMODULE>, decltype(&FreeLibrary)>;

Module loadModule() {
    wchar_t directory[MAX_PATH + 1];
    const UINT length = GetSystemDirectoryW(directory, MAX_PATH + 1);
    if (!length || length > MAX_PATH) {
        throw std::runtime_error("OpenCL: cannot locate the Windows system directory");
    }
    const auto path = std::wstring(directory, length) + L"\\OpenCL.dll";
    Module module(LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32), FreeLibrary);
    if (!module) {
        const auto error = GetLastError();
        throw std::runtime_error("OpenCL: cannot load System32\\OpenCL.dll (Win32 " +
                                 std::to_string(error) + ")");
    }
    return module;
}

// Only the OpenCL 1.2 entry points used here. No OpenCL import library.
struct Api {
    Module module = loadModule();

    template<class F>
    F resolve(const char* name) const {
        const auto proc = GetProcAddress(module.get(), name);
        if (!proc) throw std::runtime_error(std::string("OpenCL.dll: missing ") + name);
        return reinterpret_cast<F>(reinterpret_cast<void*>(proc));
    }

#define CL_PROC(result, name, ...) result (WINAPI *name)(__VA_ARGS__) = resolve<decltype(name)>(#name)
    CL_PROC(Int, clGetPlatformIDs, UInt, Platform*, UInt*);
    CL_PROC(Int, clGetDeviceIDs, Platform, Flags, UInt, Device*, UInt*);
    CL_PROC(Int, clGetDeviceInfo, Device, UInt, size_t, void*, size_t*);
    CL_PROC(Context, clCreateContext, const intptr_t*, UInt, const Device*, ContextCallback, void*, Int*);
    CL_PROC(Int, clReleaseContext, Context);
    CL_PROC(Queue, clCreateCommandQueue, Context, Device, Flags, Int*);
    CL_PROC(Int, clReleaseCommandQueue, Queue);
    CL_PROC(Int, clGetEventProfilingInfo, Event, UInt, size_t, void*, size_t*);
    CL_PROC(Int, clReleaseEvent, Event);
    CL_PROC(Program, clCreateProgramWithSource, Context, UInt, const char**, const size_t*, Int*);
    CL_PROC(Int, clBuildProgram, Program, UInt, const Device*, const char*, BuildCallback, void*);
    CL_PROC(Int, clGetProgramBuildInfo, Program, Device, UInt, size_t, void*, size_t*);
    CL_PROC(Int, clReleaseProgram, Program);
    CL_PROC(Kernel, clCreateKernel, Program, const char*, Int*);
    CL_PROC(Int, clReleaseKernel, Kernel);
    CL_PROC(Int, clGetKernelWorkGroupInfo, Kernel, Device, UInt, size_t, void*, size_t*);
    CL_PROC(Buffer, clCreateBuffer, Context, Flags, size_t, void*, Int*);
    CL_PROC(Int, clReleaseMemObject, Buffer);
    CL_PROC(Int, clSetKernelArg, Kernel, UInt, size_t, const void*);
    CL_PROC(Int, clEnqueueNDRangeKernel, Queue, Kernel, UInt, const size_t*, const size_t*,
            const size_t*, UInt, const Event*, Event*);
    CL_PROC(Int, clEnqueueWriteBuffer, Queue, Buffer, UInt, size_t, size_t, const void*, UInt, const Event*, Event*);
    CL_PROC(Int, clEnqueueReadBuffer, Queue, Buffer, UInt, size_t, size_t, void*, UInt, const Event*, Event*);
#undef CL_PROC
};

const Api& api() {
    static const Api instance;
    return instance;
}

void check(Int status, const char* operation) {
    if (status != 0) {
        throw std::runtime_error(std::string(operation) + " failed (OpenCL error " +
                                 std::to_string(status) + ")");
    }
}

struct Gpu {
    Platform platform;
    Device device;
    std::string name;
};

std::string readName(Device device) {
    std::array<char, 4096> text{};
    check(api().clGetDeviceInfo(device, deviceName, text.size(), text.data(), nullptr),
          "clGetDeviceInfo(CL_DEVICE_NAME)");
    std::string name;
    for (char c : text) {
        if (!c || name.size() == 256) break;
        name += c >= ' ' && c <= '~' ? c : '?';
    }
    const auto first = name.find_first_not_of(' ');
    if (first == std::string::npos) return "OpenCL GPU";
    return name.substr(first, name.find_last_not_of(' ') - first + 1);
}

std::vector<Gpu> enumerate() {
    std::array<Platform, maxPlatforms> platforms{};
    UInt count = 0;
    const Int status = api().clGetPlatformIDs(maxPlatforms, platforms.data(), &count);
    if (status == platformNotFound) return {};
    check(status, "clGetPlatformIDs");
    if (count > maxPlatforms) throw std::runtime_error("OpenCL: too many platforms");

    std::vector<Gpu> result;
    for (UInt i = 0; i < count; ++i) {
        std::array<Device, maxDevices> ids{};
        UInt size = 0;
        const Int found = api().clGetDeviceIDs(platforms[i], deviceTypeGpu, maxDevices, ids.data(), &size);
        if (found == deviceNotFound) continue;
        check(found, "clGetDeviceIDs(GPU)");
        if (size > maxDevices - result.size()) throw std::runtime_error("OpenCL: too many GPUs");
        for (UInt j = 0; j < size; ++j) {
            result.push_back({platforms[i], ids[j], readName(ids[j])});
        }
    }
    std::stable_sort(result.begin(), result.end(), [](const Gpu& a, const Gpu& b) {
        return a.name < b.name;
    });
    return result;
}

const std::vector<Gpu>& devices() {
    // Pin the exact IDs, including ties between identically named adapters.
    static const auto list = enumerate();
    return list;
}

std::string buildLog(Program program, Device device) {
    size_t bytes = 0;
    const auto get = api().clGetProgramBuildInfo;
    Int status = get(program, device, programBuildLog, 0, nullptr, &bytes);
    if (!status && bytes > (1u << 20)) return "build log exceeds 1 MiB";
    std::string log(bytes && !status ? bytes : 0, '\0');
    if (!log.empty()) status = get(program, device, programBuildLog, bytes, log.data(), nullptr);
    if (status) return "clGetProgramBuildInfo failed (OpenCL error " + std::to_string(status) + ")";
    while (!log.empty() && !log.back()) log.pop_back();
    return log.empty() ? "no build log supplied" : log;
}

template<class T>
using Handle = std::unique_ptr<std::remove_pointer_t<T>, Int (WINAPI*)(T)>;

// Device timestamps measure execution, not queue wait, host allocation or IPC.
// The blocking read on the in-order queue completes all three events.
double eventMs(Event event) {
    uint64_t start = 0, end = 0;
    const auto get = api().clGetEventProfilingInfo;
    check(get(event, profilingStart, sizeof(start), &start, nullptr), "clGetEventProfilingInfo(START)");
    check(get(event, profilingEnd, sizeof(end), &end, nullptr), "clGetEventProfilingInfo(END)");
    if (end < start) throw std::runtime_error("OpenCL: invalid event timestamps");
    return static_cast<double>(end - start) / 1e6;
}
} // namespace

std::vector<std::string> gpu_names() {
    std::vector<std::string> names;
    for (const auto& gpu : devices()) names.push_back(gpu.name);
    return names;
}

struct OpenCL::Impl {
    const Api& cl = api();
    Handle<Context> context{nullptr, cl.clReleaseContext};
    Handle<Queue> queue{nullptr, cl.clReleaseCommandQueue};
    Handle<Queue> profileQueue{nullptr, cl.clReleaseCommandQueue};
    Device device = nullptr;
    Handle<Program> program{nullptr, cl.clReleaseProgram};
    Handle<Kernel> kernel{nullptr, cl.clReleaseKernel};
    Handle<Kernel> journey{nullptr, cl.clReleaseKernel};
    Handle<Kernel> journeyCompact{nullptr, cl.clReleaseKernel};
    Handle<Kernel> summary{nullptr, cl.clReleaseKernel};
    Handle<Buffer> residentIn{nullptr, cl.clReleaseMemObject};
    Handle<Buffer> residentOut{nullptr, cl.clReleaseMemObject};
    std::array<UInt, batch::headerWords> residentHeader{}; // Both normalized headers start with seven identity words.
    UInt residentGeneration = 0;
    bool residentCompact = false;
    size_t residentWords = 0;
    size_t width = 0;
    std::mutex mutex;

    Impl(unsigned index, const std::string& source) {
        const auto& list = devices();
        if (index >= list.size()) {
            throw std::out_of_range("OpenCL: GPU index " + std::to_string(index) +
                                    " out of range (" + std::to_string(list.size()) + " GPUs)");
        }
        const auto& gpu = list[index];
        device = gpu.device;
        const intptr_t props[] = {contextPlatform, reinterpret_cast<intptr_t>(gpu.platform), 0};
        Int status = 0;
        context.reset(cl.clCreateContext(props, 1, &gpu.device, nullptr, nullptr, &status));
        check(status, "clCreateContext");
        queue.reset(cl.clCreateCommandQueue(context.get(), gpu.device, 0, &status));
        check(status, "clCreateCommandQueue");
        const char* text = source.data();
        const size_t length = source.size();
        program.reset(cl.clCreateProgramWithSource(context.get(), 1, &text, &length, &status));
        check(status, "clCreateProgramWithSource");
        status = cl.clBuildProgram(program.get(), 1, &gpu.device, "-cl-std=CL1.2", nullptr, nullptr);
        if (status) {
            throw std::runtime_error("clBuildProgram (OpenCL C 1.2) failed on " + gpu.name +
                                     " (OpenCL error " + std::to_string(status) + "):\n" +
                                     buildLog(program.get(), gpu.device));
        }
        kernel.reset(cl.clCreateKernel(program.get(), "battle", &status));
        check(status, "clCreateKernel(battle)");
        journey.reset(cl.clCreateKernel(program.get(), "journey", &status));
        check(status, "clCreateKernel(journey)");
        journeyCompact.reset(cl.clCreateKernel(program.get(), "journeyCompact", &status));
        check(status, "clCreateKernel(journeyCompact)");
        summary.reset(cl.clCreateKernel(program.get(), "summary", &status));
        check(status, "clCreateKernel(summary)");
        constexpr UInt kernelGroupSize = 0x11B0, maxDimensions = 0x1003, maxSizes = 0x1005;
        UInt dims = 0;
        check(cl.clGetDeviceInfo(gpu.device, maxDimensions, sizeof(dims), &dims, nullptr), "OpenCL dimensions");
        if (!dims || dims > 64) throw std::runtime_error("Invalid OpenCL dimensions");
        std::vector<size_t> sizes(dims);
        check(cl.clGetDeviceInfo(gpu.device, maxSizes, sizeof(size_t)*dims, sizes.data(), nullptr), "OpenCL work item sizes");
        check(cl.clGetKernelWorkGroupInfo(summary.get(), gpu.device, kernelGroupSize,
                                          sizeof(width), &width, nullptr), "OpenCL summary group size");
        width = std::min<size_t>(64, std::min(width, sizes[0]));
        if (!width) throw std::runtime_error("No supported OpenCL group size");
    }
};

OpenCL::OpenCL(unsigned index, const std::string& source) {
    if (source.empty() || source.size() > maxSourceBytes || source.find('\0') != std::string::npos) {
        throw std::invalid_argument("OpenCL: expected nonempty kernel source without NULs, at most 4 MiB");
    }
    impl_ = std::make_unique<Impl>(index, source);
}

OpenCL::~OpenCL() = default;

void OpenCL::run(const batch::Request& request, std::vector<uint32_t>& output, RouteProfile* profile) {
    const auto& input = request.input;
    if (input.size() < batch::headerWords || input[2] != input.size() ||
        (request.routeBatch() ? !batch::validExpandedRouteHeader(request) : !batch::validHeader(input.data(), request.tag)) ||
        (profile && (!request.journey() || request.routeBatch() || request.residentRoute() || input[1] == route::continuation)) ||
        (request.multiple() ? !batch::validBatchHeader(input.data()) : !request.journey() && request.tag != arrival::tag && !frame::supported(input[0])) ||
        output.empty() || output.size() != request.resultWords || output.size() > batch::maxResultWords) {
        throw std::invalid_argument("OpenCL: invalid combat buffer dimensions");
    }
    auto& state = *impl_;
    const std::lock_guard<std::mutex> lock(state.mutex); // Protect both the buffers and kernel arguments.
    const auto& cl = state.cl;
    if (profile && !state.profileQueue) {
        Int status = 0;
        state.profileQueue.reset(cl.clCreateCommandQueue(state.context.get(), state.device, queueProfilingEnable, &status));
        check(status, "clCreateCommandQueue(profiling)");
    }
    const auto queue = profile ? state.profileQueue.get() : state.queue.get();
    Event event = nullptr;
    Handle<Event> upload(nullptr, cl.clReleaseEvent);
    const size_t inBytes = input.size() * sizeof(UInt);
    const size_t outBytes = output.size() * sizeof(UInt);
    auto in = std::move(state.residentIn);
    auto out = std::move(state.residentOut);
    const bool replay = route::isReplay(request.tag), compact = route::isCompact(request.tag);
    if (replay || request.tag == batch::reseed) {
        if (!in || !out || state.residentWords != output.size() ||
            !std::equal(state.residentHeader.begin(), state.residentHeader.end(), input.begin()) ||
            (replay ? !request.journey() || state.residentGeneration != request.routeGeneration ||
                      state.residentCompact != compact : !request.multiple()))
            throw std::invalid_argument("OpenCL: no matching resident input");
        const unsigned start = replay ? route::choiceStart(input[6]) : input[6];
        const unsigned length = replay ? route::choiceLength(input[3], input[4]) : input[3];
        // Blocking transfers never retain a pointer into the caller's vector.
        check(cl.clEnqueueWriteBuffer(queue, in.get(), blocking, start * sizeof(UInt),
                                      length * sizeof(UInt), input.data() + start, 0, nullptr, nullptr),
              replay ? "clEnqueueWriteBuffer(choices)" : "clEnqueueWriteBuffer(seeds)");
    } else {
        // Drop the old pair before allocating its replacement, even for a single frame.
        in.reset();
        out.reset();
        Int status = 0;
        // COPY_HOST_PTR has no event and may defer a transfer into the launch.
        // Only timed routes use a separate, explicitly measurable write.
        in.reset(cl.clCreateBuffer(state.context.get(), profile ? memReadOnly : memReadOnly | memCopyHostPtr,
                                   inBytes, profile ? nullptr : const_cast<UInt*>(input.data()), &status));
        check(status, "clCreateBuffer(input)");
        out.reset(cl.clCreateBuffer(state.context.get(), 0, outBytes, nullptr, &status));
        check(status, "clCreateBuffer(output)");
        if (profile) {
            check(cl.clEnqueueWriteBuffer(queue, in.get(), blocking, 0, inBytes, input.data(), 0, nullptr, &event),
                  "clEnqueueWriteBuffer(route)");
            upload.reset(event);
        }
    }
    const Buffer src = in.get(), dst = out.get();
    const bool summary = request.summary();
    const auto kernel = request.journey() ? (compact ? state.journeyCompact.get() : state.journey.get())
                                          : (summary ? state.summary.get() : state.kernel.get());
    check(cl.clSetKernelArg(kernel, 0, sizeof(src), &src), "clSetKernelArg(battle, input)");
    check(cl.clSetKernelArg(kernel, 1, sizeof(dst), &dst), "clSetKernelArg(battle, output)");
    const size_t global = request.items() * (summary ? state.width : 1);
    check(cl.clEnqueueNDRangeKernel(queue, kernel, 1, nullptr, &global, summary ? &state.width : nullptr,
                                    0, nullptr, profile ? &event : nullptr), "clEnqueueNDRangeKernel(battle)");
    Handle<Event> compute(event, cl.clReleaseEvent);
    check(cl.clEnqueueReadBuffer(queue, dst, blocking, 0, outBytes, output.data(), 0, nullptr, profile ? &event : nullptr),
          "clEnqueueReadBuffer(output)");
    if (profile) {
        Handle<Event> download(event, cl.clReleaseEvent);
        profile->uploadMs = eventMs(upload.get());
        profile->computeMs = eventMs(compute.get());
        profile->downloadMs = eventMs(download.get());
    }
    if (request.multiple() || request.residentRoute()) {
        state.residentGeneration = request.routeGeneration;
        state.residentCompact = compact;
        state.residentIn = std::move(in);
        state.residentOut = std::move(out);
        std::copy_n(input.data(), batch::headerWords, state.residentHeader.data());
        state.residentWords = output.size();
    }
}

#else

struct OpenCL::Impl {};
std::vector<std::string> gpu_names() { return {}; }
OpenCL::OpenCL(unsigned, const std::string&) { throw std::runtime_error("OpenCL requires Windows"); }
OpenCL::~OpenCL() = default;
void OpenCL::run(const batch::Request&, std::vector<uint32_t>&, RouteProfile*) {
    throw std::runtime_error("OpenCL requires Windows");
}

#endif
