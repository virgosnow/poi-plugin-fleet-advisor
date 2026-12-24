// Anti-air interception includes submarines. Air attack targets are a separate
// ordered subset of the pre-volley defenders, possibly empty (no target draw).
static inline uint airSurfaceTargets(Input t, const uint* live, uint count, uint* surface) {
    uint n = 0;
    for (uint j = 0; j < count; ++j)
        if (!(t[ship(live[j])+2] & 4u)) surface[n++] = live[j];
    return n;
}

// Only enemy depth charges use scenarioPower's endpoint draw. Even the
// [0,0] follow-up night scratch consumes it, after target selection. The
// supported carrier has referencePower, and uses the same tier table directly.
static inline void enemyAswPowerRoll(Battle* b, uint flags) {
    if (!(flags & 32u)) draw(b);
}
