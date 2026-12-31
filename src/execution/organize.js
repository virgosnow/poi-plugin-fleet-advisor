'use strict';
const {enterScreen}=require('./navigation');
const {navigatePages}=require('./picker_navigation');

const P = require('../domain/fleet/organize_planner');
const {resolvePlan,fleets}=P;
const G = Object.freeze({filters: [632,697,761,825,889,953,1017,1081], filterY: 166,
  sort: [1160,199], first: [663,677], next: [1025,677]});

function simulateChange(current, fleet, slot, target) {
  if (!Number.isInteger(fleet) || fleet < 1 || fleet > current.length) throw new Error('Invalid fleet');
  const result = current.map(f => ({ships: f.ships.slice(), mission: f.mission}));
  const dest = result[fleet-1].ships;
  if (target === -2) {
    // The game's clear-escorts button sends index 0 and ship ID -2.
    if (slot !== 0 || dest.length < 2) throw new Error('No escorts to clear or invalid bulk slot');
    dest.splice(1);
    return result;
  }
  if (!Number.isInteger(slot) || slot < 0 || slot > 5) throw new Error('Invalid fleet slot');
  if (target === -1) {
    // The native picker detach button compacts the remaining escorts.
    // Trimming never removes a flagship or creates an empty fleet.
    if (slot === 0 || slot >= dest.length) throw new Error('Invalid escort removal');
    dest.splice(slot, 1);
    return result;
  }
  target = P.instanceId(target);
  if (slot > dest.length) throw new Error('Cannot create a gap in fleet');
  const old = dest[slot];
  for (const source of result) {
    const at = source.ships.indexOf(target);
    if (at >= 0) {
      if (old) source.ships[at] = old;
      else source.ships.splice(at, 1);
      break;
    }
  }
  dest[slot] = target;
  return result;
}

// The game prohibits two instances of one ship (including remodels) in a
// fleet. Combine its remodel links with the reading used by recommendation
// selection, since branching remodels do not always share a direct link.
function familyLookup(state, roster) {
  const masters=state.const.$ships||{},parent=new Map(),readings=new Map();
  const find=id=>{if(!parent.has(id))parent.set(id,id);const p=parent.get(id);if(p!==id)parent.set(id,find(p));return parent.get(id);};
  const join=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent.set(b,a);};
  for(const [key,master] of Object.entries(masters)){
    const id=Number(key),after=Number(master.api_aftershipid),reading=master.api_yomi;
    if(!Number.isSafeInteger(id)||id<=0)continue;
    find(id);if(after>0&&masters[after])join(id,after);
    if(typeof reading==='string'&&reading.trim()){
      const value=reading.normalize('NFKC').trim();
      if(readings.has(value))join(id,readings.get(value));else readings.set(value,id);
    }
  }
  const ships=new Map(roster.map(ship=>[ship.id,ship]));
  return id=>{
    const ship=ships.get(id);
    if(!ship||!masters[ship.masterId])throw new Error('Ship identity unavailable for organization');
    return find(Number(ship.masterId));
  };
}

function planOrganizationSteps(state,plan) {
  const family=familyLookup(state,plan.roster),targetFamilies=plan.targets.map(family);
  if(new Set(targetFamilies).size!==targetFamilies.length)throw new Error('Duplicate target ship family');
  const valid=fleets=>fleets.every(f=>{
    const identities=f.ships.map(family);return new Set(identities).size===identities.length;
  });
  if(!valid(plan.current))throw new Error('Current fleet has duplicate ship families');
  const complete=fleets=>{
    const ships=fleets[plan.fleet-1].ships;
    return ships.length===plan.targets.length&&plan.targets.every((id,i)=>ships[i]===id);
  };
  // A cross-fleet exchange can send a duplicate family back to the donor.
  // Bring the incoming ship into a free slot first, or exchange it for an
  // outgoing escort. Then move it within the destination fleet. This avoids
  // enumerating permutations of all the unrelated ships still to be fitted.
  function stageTransfer(current,index,ship){
    const ships=current[plan.fleet-1].ships;
    if(!current.some((f,i)=>i!==plan.fleet-1&&f.ships.includes(ship)))return null;
    for(let slot=Math.min(5,ships.length);slot>index;slot--){
      if(slot<ships.length&&plan.targets.includes(ships[slot]))continue;
      const staged=simulateChange(current,plan.fleet,slot,ship);
      if(!valid(staged))continue;
      const next=simulateChange(staged,plan.fleet,index,ship);
      if(valid(next))return {slot,next};
    }
    return null;
  }
  // Plan the entire sequence before input. A failed shortcut discards its
  // simulated prefix and the general search starts from the original fleets.
  let current=plan.current,ordinary=[];
  for(let i=0;i<plan.targets.length;i++)if(current[plan.fleet-1].ships[i]!==plan.targets[i]){
    const ship=plan.targets[i],next=simulateChange(current,plan.fleet,i,ship);
    if(valid(next))current=next;
    else{
      const transfer=stageTransfer(current,i,ship);
      if(!transfer){ordinary=null;break;}
      ordinary.push({slot:transfer.slot,ship});
      current=transfer.next;
    }
    ordinary.push({slot:i,ship});
  }
  if(ordinary){
    if(plan.targets.length===1&&current[plan.fleet-1].ships.length>1){
      ordinary.push({slot:0,ship:-2});current=simulateChange(current,plan.fleet,0,-2);
    }else while(current[plan.fleet-1].ships.length>plan.targets.length){
      const slot=current[plan.fleet-1].ships.length-1;ordinary.push({slot,ship:-1});
      current=simulateChange(current,plan.fleet,slot,-1);
    }
    if(complete(current))return ordinary;
  }
  // A conflicting escort may have to move before the flagship. Search whole
  // intermediate fleet states before input, allowing a verified escort
  // removal only when no shorter all-replacement sequence exists.
  const search=allowTemporary=>{
    const queue=[{fleets:plan.current,previous:-1,action:null}],seen=new Set([JSON.stringify(plan.current)]);
    for(let head=0;head<queue.length&&head<12000;head++){
      const node=queue[head],ships=node.fleets[plan.fleet-1].ships,actions=[];
      for(let i=0;i<plan.targets.length&&i<=ships.length;i++)if(ships[i]!==plan.targets[i])actions.push({slot:i,ship:plan.targets[i]});
      if(allowTemporary)for(let i=0;i<Math.min(6,ships.length+1);i++)for(const target of plan.targets)
        if(ships[i]!==target&&plan.targets[i]!==target)actions.push({slot:i,ship:target});
      for(let i=ships.length-1;i>0;i--)actions.push({slot:i,ship:-1});
      for(const action of actions){
        const next=simulateChange(node.fleets,plan.fleet,action.slot,action.ship),key=JSON.stringify(next);
        if(seen.has(key)||!valid(next))continue;
        seen.add(key);queue.push({fleets:next,previous:head,action});
        if(complete(next)){
          const steps=[];for(let at=queue.length-1;queue[at].previous>=0;at=queue[at].previous)steps.push(queue[at].action);
          return steps.reverse();
        }
      }
    }
    return null;
  };
  const steps=search(false)||search(true);
  if(steps)return steps;
  throw new Error('Safe organization sequence could not be established');
}

async function restoreOrganization(session, scheme) {
  const host = session.host, plan = resolvePlan(host.getStore(), scheme);
  if (plan.done) return {ok: true, done: true, changed: 0};
  const steps=planOrganizationSteps(host.getStore(),plan);
  let expected = plan.current, changing = false, changes = 0;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const assertState = () => {
    if (P.rosterRevision(P.rosterFromStore(host.getStore())) !== plan.revision) throw new Error('Roster changed during run');
    if (!changing && !same(fleets(host.getStore()), expected)) throw new Error('Fleet state changed outside this run');
  };
  session.validate = assertState;
  // A failed preflight can leave `changing` set even though no input was
  // submitted. Recovery must still compare the entire expected fleet state.
  session.validateRecovery=()=>{
    if (P.rosterRevision(P.rosterFromStore(host.getStore())) !== plan.revision) throw new Error('Roster changed during run');
    if (!same(fleets(host.getStore()),expected)) throw new Error('Fleet state changed outside this run');
  };
  const commit = async (slot, ship, point) => {
    assertState();
    const after = simulateChange(expected, plan.fleet, slot, ship);
    changing = true;
    await session.input(point.x,point.y,{path: 'api_req_hensei/change', fleet: plan.fleet, j: slot, ship},'click',{settleMs:0});
    const deadline = session.now()+30000;
    while (!same(fleets(host.getStore()), after)) {
      if (session.now() >= deadline) throw new Error('Store did not confirm change; submission will not be repeated');
      await session.wait(50);
    }
    expected = after; changing = false; changes++;
    session.confirmMutation?.();
    await session.until('screen', {}, r => r.valid && r.mode === 'organization');
  };
  await enterScreen(session,'organization');
  let tab = await session.observe('orgtab', {fleet: plan.fleet});
  if (!tab.valid) {
    await session.input(202 + (plan.fleet-1)*45,178,undefined,'click',{settleMs:0,controlId:'organization.tab.'+plan.fleet});
    await session.until('orgtab', {fleet: plan.fleet});
  }
  // All slots share the union of the scheme's ship groups, including an
  // unchanged flagship. Keep verifying the actual selection on every open.
  const desired = plan.filter;
  const isNew = r => r.valid && r.sort.mode === 'new' && r.sort.direction === 'desc';
  const validList = r => isNew(r) && same(r.filter.states, desired.mask) && r.page.valid;
  // During setup the old filter may have a different page count. Once NEW
  // and the final filter match, require the page in these same stable frames.
  const readyPicker = r => r.valid && (!isNew(r) || !same(r.filter.states, desired.mask) || r.page.valid);
  for (const step of steps) {
    session.check(); assertState();
    const i=step.slot,target=step.ship;
    if(target===-2){
      session.onProgress({phase:'clear-escorts',fleet:plan.fleet});
      await session.input(625,178,undefined,'hover',{settleMs:0,controlId:'organization.clear'});
      const button=await session.until('orgclear',{fleet:plan.fleet});
      if(!button.tab?.valid||!button.commit)throw new Error('Clear-escorts button or destination tab not confirmed');
      await commit(0,-2,button.commit);continue;
    }
    if(target===-1){
      session.onProgress({phase:'remove-escort',fleet:plan.fleet,slot:i+1});
      await session.input(612+(i%2)*487,324+Math.floor(i/2)*172,undefined,'click',{settleMs:0,controlId:'organization.slot.'+i});
      const button=await session.until('orgdetach',{fleet:plan.fleet,slot:i});
      if(!button.tab?.valid||!button.commit)throw new Error('Escort removal button or destination tab not confirmed');
      await commit(i,-1,button.commit);continue;
    }
    if (expected[plan.fleet-1].ships[i] === target) {
      session.onProgress({phase:'organized',fleet:plan.fleet,slot:i+1,ship:target});
      continue;
    }
    const pos = P.locate(plan.roster, target, desired.mask);
    const pickerArg = {fleet: plan.fleet, total: pos.total,targetShip:target,targetSlot:i,mask:desired.mask};
    session.onProgress({phase: 'picker', fleet:plan.fleet, slot: i+1, target});
    await session.input(612+(i%2)*487,324+Math.floor(i/2)*172,undefined,'click',{settleMs:0,controlId:'organization.slot.'+i});
    let read = await session.until('picker', pickerArg, readyPicker);
    if (!read.tab || !read.tab.valid) throw new Error('Destination tab not confirmed in picker');
    const seenSorts=new Set();
    for (let count = 0; !(read.sort.mode === 'new' && read.sort.direction === 'desc'); count++) {
      if (count >= 5 || !read.sort.valid || read.sort.mode === 'unknown') throw new Error('NEW descending sort unavailable');
      const previous = JSON.stringify(read.sort);
      if(seenSorts.has(previous))throw new Error('Ship sorting repeated a state; stopping without retry');
      seenSorts.add(previous);
      await session.input(...G.sort,undefined,'click',{settleMs:0,controlId:'organization.sort'});
      read = await session.until('picker', pickerArg, r => readyPicker(r) && JSON.stringify(r.sort) !== previous);
    }
    for (let count = 0; ; count++) {
      if (count > 8) throw new Error('Filter change limit exceeded');
      if (Array.isArray(read.filter?.states) && read.filter.states.length === 8 && read.filter.states.every(v => v === 0)) {
        // Record the exceptional but valid control state without ship identities.
        try { session.onDiagnostic?.({phase:'organization-filter',stage:'all-disabled',fleet:plan.fleet,slot:i+1,states:read.filter.states.slice()}); } catch (_) {}
      }
      const next = P.nextFilter(read.filter.states, desired.mask);
      if (next < 0) break;
      const previous = read.filter.states.slice(); previous[next] ^= 1;
      await session.input(G.filters[next],G.filterY,undefined,'click',{settleMs:0,controlId:'organization.filter.'+next});
      read = await session.until('picker', pickerArg, r => readyPicker(r) && isNew(r) && same(r.filter.states, previous));
    }
    if (!validList(read)) throw new Error('Filtered NEW list not confirmed');
    await navigatePages(session,read.page,pos.page,{total:pos.total,first:G.first,forward:G.next,
      read:async predicate=>{
        read=await session.until('picker',pickerArg,r=>validList(r)&&predicate(r.page));
        return read.page;
      }});
    const arg = {row: pos.row, checkLevel:false, ...pickerArg, shipId:target,slot:i,mask: desired.mask, page: pos.page};
    // No input occurred since this stable picker read. The former level-free
    // rowidentity only repeated its sort/filter/page checks on another image.
    // Validate that proof directly; keep the fresh confirmation-card gate and
    // exact request/store checks after the row click.
    if(!Number.isInteger(pos.row)||pos.row<0||pos.row>9||!validList(read)||read.page.activePage!==pos.page)
      throw new Error('Filtered NEW list not confirmed');
    await session.input(870,259+43*pos.row,undefined,'click',{settleMs:0,controlId:'organization.row.'+pos.row});
    const card = await session.until('cardidentity', arg);
    if (!card.commit) throw new Error('Confirmation button not confirmed');
    await commit(i, target, card.commit);
    session.onProgress({phase:'organized',fleet:plan.fleet,slot:i+1,ship:target});
  }
  assertState();
  if (!same(fleets(host.getStore())[plan.fleet-1].ships, plan.targets)) throw new Error('Final fleet mismatch');
  return {ok: true, done: true, changed: changes};
}

module.exports = {resolvePlan, simulateChange, planOrganizationSteps, restoreOrganization};
