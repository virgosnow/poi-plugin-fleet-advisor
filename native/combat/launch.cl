// Snapshot eligibility separately for each volley, after all earlier waves.
// Within a volley strike reads live HP, including overkill on a selected ship.
static inline void launchVolley(Input t, Battle* b, uint offset, uint tag) {
    const uint slots = t[offset], n = t[5];
    if (!slots) return;
    uint live[12], count = 0;
    for (uint j = 0; j < n; ++j) if (b->hp[6+j] && !(t[1] == 6 ? (t[49+6*(6+j)] & 2u) : (t[ship(6+j)+2] & 4u))) live[count++] = j;
    uint row = offset+2;
    for (uint j = 0; j < slots; ++j) {
        const uint id = t[row], modes = t[row+1];
        // Even a singleton or wiped-out slot draws once before canAct/selection.
        const uint mode = row+4+pick(b,modes)*n;
        if (t[mode] && b->hp[id] && count) {
            const uint target = live[pick(b,count)];
            // A selected installation wastes the launch, not another target draw.
            if (t[1] == 6 || !(t[ship(6+target)+2] & 256u)) {
                mark(b,0,t[1] == 6 && tag == 513u ? 1+id*16+target+7*512 : tag+id*8+target);
                strike(t,b,id,6+target,row+2,t[mode+target]);
            }
        }
        row += 4+modes*n;
    }
}

static inline void friendlyLaunch(Input t, Battle* b, uint offset) {
    launchVolley(t,b,offset,513u);
}
static inline void jetLaunch(Input t, Battle* b, uint offset) {
    launchVolley(t,b,offset,1025u);
}
