#pragma once

#include <stdint.h>
#include <memory>
#include <string>
#include <vector>

namespace batch { struct Request; }

struct RouteProfile {
    double computeMs = 0, uploadMs = 0, downloadMs = 0, validateMs = 0;
};

// Indices refer to the same process-local GPU list used by OpenCL.
std::vector<std::string> gpu_names();

class OpenCL {
public:
    OpenCL(unsigned index, const std::string& source);
    ~OpenCL();

    // Synchronous. The caller validates each full frame before dispatch.
    // One resident pair: FAR1 updates seeds, FAV1/FAV2 update route choices.
    // Any other dispatch replaces or drops the pair.
    void run(const batch::Request& request, std::vector<uint32_t>& output, RouteProfile* profile = nullptr);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};
