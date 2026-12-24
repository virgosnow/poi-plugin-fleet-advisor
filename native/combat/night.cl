// Once per night, before either fleet attacks. State selection is shared;
// scout rolls stop at the first success and sunk scouts consume no draw.
static inline void nightContact(Input t, Battle* b, uint offset) {
    b->contact[0] = b->contact[1] = 0;
    uint states = t[offset+1];
    if (!states) return;
    uint mask = t[offset+18+(states > 1 ? pick(b,states) : 0)];
    uint start = offset+18+states;
    for (uint side = 0; side < 2; ++side) {
        uint end = start+4*t[offset+2+side];
        if (mask & (1u << side)) {
            for (uint k = start; k < end; k += 4) {
                if (t[k] != 12 && !b->hp[t[k]]) continue;
                uint roll = draw(b);
                if (t[k+2] || roll < t[k+1]) {
                    b->contact[side] = t[k+3];
                    break;
                }
            }
        }
        start = end;
    }
}

// Victim selection precedes the range/CI draws. The last row is unconditional
// and consumes no mode draw. Numeric zero skips; a zero-power object strikes.
static inline void nightShot(Input t, Battle* b, uint offset, uint id, uint victim, uint tier) {
    uint side = id >= 6, n = t[5-side];
    uint pos = offset+t[offset+6+id], tests = t[pos++];
    uint width = 3+6*n*t[offset+4+side];
    for (uint i = 0; i < tests; ++i) {
        uint roll = draw(b);
        if (t[pos+1] || roll < t[pos]) break;
        pos += width;
    }
    uint hits = t[pos+2];
    if (!hits) return;
    if (hits == 4) hits = 1+(draw(b) < 0x80000000u);
    uint shot = pos+3+3*((2*b->contact[side]+tier)*n+victim%6);
    mark(b,3,129+id*8+victim%6);
    for (uint i = 0; i < hits && b->hp[victim]; ++i)
        strike(t,b,id,victim,shot,t[shot+2]);
}
