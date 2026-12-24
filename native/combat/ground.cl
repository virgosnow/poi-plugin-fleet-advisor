// Installation targets only. v4 has 5 daytime words per pair; v5 adds 9
// night words. A zero hit threshold blocks the target for this phase only.
static inline uint groundRow(Input t, uint offset, uint id, uint victim, uint night) {
    return offset+(t[1] == 5 ? 14 : 5)*(id*6+victim-6)+night*5;
}
static inline uint groundAllowed(Input t, uint offset, uint id, uint victim, uint night) {
    return (!night || t[1] == 5) && t[groundRow(t,offset,id,victim,night)] != 0;
}

static inline void groundShot(Input t, Battle* b, uint offset, uint id, uint victim, uint tier, uint second, uint night) {
    uint row = groundRow(t,offset,id,victim,night), hits = 1, ptr = row+2+tier;
    if (night) {
        // Select the victim before testing activation. Even a guaranteed
        // cut-in consumes its roll. A second hit never acquires a new victim.
        uint special = 0;
        if (t[row+4]) {
            uint roll = draw(b);
            special = t[row+4] == 2 || roll < t[row+5];
            if (special) {
                hits = t[row+6];
                // DD gun/torpedo/radar: ceil(2^32 * 2/3), after activation.
                if (hits == 3) hits = 1 + (draw(b) < 0xaaaaaaabu);
            }
        }
        // Contact was resolved before the first night turn. Only the damage
        // pointers change; a one-hit cut-in is still the special branch.
        if (b->contact[0]) {
            uint pair = (b->contact[0]-1)*36+id*6+victim-6;
            ptr = offset+36*14+4*pair+2*special+tier;
        } else if (special) ptr = row+7+tier;
        mark(b,3,129+id*8+victim%6);
    } else mark(b,2,1+id*8+victim%6+second*512);
    for (uint i = 0; i < hits && b->hp[victim]; ++i)
        strike(t,b,id,victim,row,t[ptr]);
}
