// Gather before overwriting carryBase: local slot order can be any permutation
// of the journey's global slots. advancedBaseWaves resets baseCounts to the
// tagged original counts, then clears the tag only for slots actually flown.
static inline void prepareJourneyBase(Input t, Battle* b, uint offset, uint appendix) {
    const uint own = t[offset+1];
    for (uint i = 0; i < own; ++i) {
        const uint count = b->carryBase[t[appendix+i]] & 31u, capacity = t[offset+6+i] & 31u;
        b->baseCounts[i] = count < capacity ? count : capacity;
    }
    uint row = appendix+own, slot = 0, group = 0;
    while (slot < own) {
        const uint end = slot+t[row];
        row += 3; // group size, host-only recon multiplier
        uint sum = 0, maximum = 0;
        for (; slot < end; ++slot) {
            const uint count = b->baseCounts[slot];
            b->carryBase[slot] = count;
            sum += t[row+4+count];
            maximum += t[row+4+18];
            row += 23;
        }
        // Resolve once per arrival, not after the first concentrated launch.
        b->wavePower[group++] = t[row+sum];
        row += maximum+1;
    }
    b->hasArrival = 1;
}

// V5: enemy rows hold [ship, slot, recon, power[0..initial]]. Recon counts
// towards air control but never draws for losses. Only a pre-LBAS jet sinking
// removes a row; ships sunk by a base still contribute in later waves.
static inline void advancedBaseWaves(Input t, Battle* b, uint offset) {
    const uint n = t[5], foes = t[offset+2], profiles = t[offset+3];
    const uint initial = offset+6, enemy = initial+12, maximum = t[offset+54];
    const uint rules = offset+55, planes = rules+n;
    for (uint i = 0; i < t[offset+1]; ++i) b->baseCounts[i] = t[initial+i];
    uint enemyPower = 0, aa = planes;
    for (uint i = 0; i < foes; ++i) {
        const uint count = t[offset+4] && !b->hp[6+t[aa]] ? 0 : t[enemy+i];
        b->enemyCounts[i] = count;
        enemyPower += t[aa+3+count];
        aa += 4+t[enemy+i];
    }
    for (uint i = 0; i < t[4]; ++i) if (b->hp[i]*4 <= (t[1] == 6 ? t[28+i] : t[ship(i)])) return;
    uint group = aa+19*profiles, slot = 0, groupId = 0;
    for (uint w = 0; w < t[offset]; w += t[group+1], slot += t[group+2], group += t[group+4], ++groupId) {
        const uint rid = t[group], slots = t[group+2], states = group+5;
        uint canAsw = t[group+3];
        if (b->hasArrival) {
            uint pos = states+maximum+1;
            canAsw = 0;
            for (uint i=0;i<slots;++i) {
                const uint flags=t[pos+1];
                if ((flags & 4u) && b->carryBase[slot+i]) canAsw=1;
                pos += 3+((flags & 6u) ? (t[initial+slot+i]&31u)*n*4 : 0);
            }
        }
        for (uint repeat = 0; repeat < t[group+1]; ++repeat) {
            uint surface[12], subs[12], ns = 0, nu = 0;
            for (uint i = 0; i < n; ++i) if (b->hp[6+i]) {
                if (t[1] == 6 ? (t[49+6*(6+i)] & 2u) : (t[ship(6+i)+2] & 4u)) subs[nu++] = i;
                else surface[ns++] = i;
            }
            if (!ns && !nu) return;
            if (!ns && !canAsw) continue;
            uint z = t[states+enemyPower];
            if (b->hasArrival) {
                const uint ours=b->wavePower[groupId];
                z = !ours && !enemyPower ? 0 : ours >= 3*enemyPower ? 1 : 2*ours >= 3*enemyPower ? 3 :
                    3*ours > 2*enemyPower ? 5 : 3*ours > enemyPower ? 7 : 10;
            }
            if (z) {
                enemyPower = 0;
                uint row = planes;
                for (uint i = 0; i < foes; ++i) {
                    uint count = b->enemyCounts[i];
                    if (count && !t[row+2]) {
                        const uint a = pick(b,12-z);
                        const uint c = pick(b,12-z);
                        // JS adds 1e-10 to undo rounding at integral boundaries.
                        count -= count*(7*a+13*c)/200;
                        b->enemyCounts[i] = count;
                    }
                    enemyPower += t[row+3+count];
                    row += 4+t[enemy+i];
                }
            }
            uint row = states+maximum+1;
            for (uint i = 0; i < slots; ++i) {
                const uint slotId = t[row], flags = t[row+1], crit = t[row+2];
                // Route slots retain bit 5 in baseCounts only until first flown.
                // Zero-count air combat slots still consume the stage-one draw.
                const uint start = t[initial+slot+i] & 31u, table = row+3;
                row = table+((flags & 6u) ? start*n*4 : 0);
                // floor(k*(3+4*rng())/120), exactly one draw even when the
                // slot is too small to lose a plane. Never use last wave's count.
                uint count = b->hasArrival ? b->carryBase[slot+i] : start;
                if ((flags & 1u) && z) {
                    const uint k = count*z;
                    count -= (3*k+pick(b,4*k))/120;
                }
                if ((flags & 2u) && count && profiles) {
                    const uint defense = aa+19*pick(b,profiles);
                    uint lost = draw(b) < 0x80000000u ? t[defense+count] : 0;
                    if (draw(b) < 0x80000000u) lost += t[defense];
                    count = count > lost ? count-lost : 0;
                }
                b->baseCounts[slot+i] = count;
                if (!count) continue;
                const uint asw = nu && (flags & 4u);
                if (!asw && (!(flags & 2u) || !ns)) continue;
                const uint target = asw ? subs[pick(b,nu)] : surface[pick(b,ns)];
                const uint roll = draw(b), threshold = t[rules+target];
                const uint high = threshold && draw(b) >= threshold;
                mark(b,0,4096+rid*256+slotId*8+target);
                if (roll >= 0xc0000000u) continue;
                // Pools are frozen for a wave. Overkill consumes an armor roll
                // but at zero HP there is no scratch roll.
                const uint hp = b->hp[6+target];
                if (!hp) { draw(b); continue; }
                const uint ptr = t[table+4*((count-1)*n+target)+2*high+(roll < crit)];
                const uint value = damage(t,b,ptr,0,hp);
                b->hp[6+target] = value >= hp ? 0 : hp-value;
            }
        }
    }
}

// One squadron, ordinary surface targets, no enemy aircraft. Only the last
// wave actually flown writes back losses; skipped nodes keep the initial counts.
static inline void baseWaves(Input t, Battle* b, uint offset) {
    if (t[1] == 5) { advancedBaseWaves(t,b,offset); return; }
    const uint waves = t[offset], rid = t[offset+1], slots = t[offset+2];
    const uint profiles = t[offset+3], route = b->routeBase, n = t[5];
    uint z = route ? 0 : t[offset+4], start[4];
    for (uint i = 0; i < 4; ++i) {
        uint count = t[offset+5+i];
        if (route && i < slots) {
            const uint carried = b->carryBase[t[route+i]];
            if (carried < count) count = carried;
            z |= (t[route+4+i] >> count) & 1u;
        }
        // Both waves at this node launch with the same arrival counts.
        start[i] = b->baseCounts[i] = count;
    }
    for (uint i = 0; i < t[4]; ++i) if (b->hp[i]*4 <= t[ship(i)]) return;
    for (uint w = 0; w < waves; ++w) {
        uint live[6], count = 0;
        for (uint i = 0; i < n; ++i) if (b->hp[6+i]) live[count++] = i;
        if (!count) break;
        uint row = offset+10;
        for (uint i = 0; i < slots; ++i) {
            const uint initial = start[i], slotId = t[row], crit = t[row+1];
            const uint table = row+2+3*profiles;
            row = table+2*n*t[offset+5+i]; // damage rows use the original capacity
            // Supremacy draws even for an empty slot; only 18 planes can lose
            // one (rng >= 11/12). Zero vs zero draws none. AA requires survivors.
            const uint lost = z && draw(b) >= 0xeaaaaaabu && initial == 18;
            if (!initial) continue;
            const uint profile = pick(b,profiles);
            const uint defender = route ? route+8+19*profile : table-3*profiles+3*profile;
            uint down = lost;
            if (draw(b) < 0x80000000u) down += t[defender+(route ? initial-lost : lost)];
            if (draw(b) < 0x80000000u) down += t[defender+(route ? 0 : 2)];
            const uint planes = down >= initial ? 0 : initial-down;
            b->baseCounts[i] = planes;
            if (!planes) continue;
            const uint target = live[pick(b,count)], victim = 6+target;
            const uint roll = draw(b);
            mark(b,0,4096+rid*256+slotId*8+target);
            if (roll >= 0xc0000000u) continue;
            // The target pool is frozen for this wave. A hit on an already
            // sunk ship consumes the armor roll but never a scratch roll.
            const uint hp = b->hp[victim];
            if (!hp) { draw(b); continue; }
            const uint ptr = t[table+2*((planes-1)*n+target)+(roll < crit)];
            const uint value = damage(t,b,ptr,0,hp);
            b->hp[victim] = value >= hp ? 0 : hp-value;
        }
    }
}
