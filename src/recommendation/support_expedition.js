'use strict';
const {context,holdDraftEquipment,shipFamilyKey,num}=require('./context');
const {questRequirements,createQuestChecker}=require('./quest_constraints');
const {evaluateExpedition}=require('../domain/expeditions/expeditions');
const {supportType,supportLabels,supportGoalRule,withSupportGoal,minimumSupportHulls,aviationHulls,patrolHulls,strikePlane,patrolPlane,aircraftCount}=require('../domain/expeditions/support');
const {aircraftPowers,forecastSupport,shellPower,shellingTarget}=require('../domain/expeditions/support_damage');
const {projectShip}=require('../domain/fleet/fleet_metrics');
const {availableEquipment,emptyLoadout}=require('./loadout/loadout_policy');
const {equipmentForFleet,assertFleetEquipment}=require('./loadout/equipment_borrowing');
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const {error}=require('../shared/errors');

const battleships=[8,9,10,12],carriers=[7,11,18],cruisers=[5,6],destroyers=[2];
const eqType=item=>item.master.api_type[2];
function fitAircraft({fitted,inventory,fleet,stock,used,assign,open,legal,usable},goal){
  const patrol=goal==='asw';
  const opportunities=[];
  const planes=inventory.filter(i=>(patrol?patrolPlane:strikePlane)(i.master));
  for(const entry of fitted.ships){
    const {stype,master,ship}=fleet.byId.get(entry.id);
    if(!patrol&&!aviationHulls.includes(stype))continue;
    const armed=entry.slots.some((id,k)=>patrolPlane(stock.get(id)?.master)&&aircraftCount(ship,master,k,id)>0);
    const slots=entry.slots.map((id,k)=>({k,capacity:master.api_maxeq?.[k]||0})).filter(s=>s.capacity&&open(entry,s.k));
    for(const [index,{k,capacity}] of slots.entries())opportunities.push({entry,k,capacity,ship,master,
      priority:patrol&&!armed&&index===0?(stype===7?2:patrolHulls.includes(stype)?1:0):0});
  }
  // Reserve distinct patrol hulls first, then put strong aircraft in large slots.
  opportunities.sort((a,b)=>b.priority-a.priority||a.k-b.k||b.capacity-a.capacity);
  const airScore=(ship,master,k,item)=>{
    const count=aircraftCount(ship,master,k,item.id);
    if(!count)return -1;
    if(!patrol&&!strikePlane(item.master))return 0;
    const powers=aircraftPowers(goal,item.master,count);
    return powers.length?(powers[0]+powers.at(-1))/2:0;
  };
  for(const {entry,k,ship,master} of opportunities){
    if(k>0&&entry.slots[k-1]<=0)continue;
    let best=null,bestScore=-1;
    for(const i of planes){
      if(used.has(i.id))continue;
      const score=airScore(ship,master,k,i);
      if(score>bestScore&&usable(entry,k,i)){best=i;bestScore=score;}
    }
    if(best)assign(entry,k,best.id);
  }
  // Fighters can protect a surface strike. Use spare slots, then compare them
  // with bombers so the only bomber is not stranded in a tiny slot.
  if(!patrol&&fitted.ships.some(entry=>entry.slots.some((id,k)=>{
    const {ship,master,stype}=fleet.byId.get(entry.id);
    return aviationHulls.includes(stype)&&strikePlane(stock.get(id)?.master)&&aircraftCount(ship,master,k,id)>0;
  }))){
    const fighters=inventory.filter(i=>[6,45,56].includes(eqType(i))&&i.master.api_tyku>0)
      .sort((a,b)=>b.master.api_tyku-a.master.api_tyku);
    for(const {entry,k,ship,master} of opportunities){
      if(!open(entry,k)||k>0&&entry.slots[k-1]<=0)continue;
      const next=fighters.find(i=>aircraftCount(ship,master,k,i.id)>0&&usable(entry,k,i));
      if(next)assign(entry,k,next.id);
    }
  }
  // Keep the fitted prefix and the trigger ships while pairing better aircraft with larger slots.
  const filled=opportunities.filter(({entry,k})=>entry.slots[k]>0).sort((a,b)=>b.capacity-a.capacity);
  for(let i=0;i<filled.length;i++){
    const a=filled[i];
    for(const b of filled.slice(i+1)){
      const one=stock.get(a.entry.slots[a.k]),two=stock.get(b.entry.slots[b.k]);
      const nextA=airScore(a.ship,a.master,a.k,two),nextB=airScore(b.ship,b.master,b.k,one);
      if(nextA<0||nextB<0||nextA+nextB<=airScore(a.ship,a.master,a.k,one)+airScore(b.ship,b.master,b.k,two))continue;
      if(!legal(a.entry,a.k,two)||!legal(b.entry,b.k,one))continue;
      a.entry.slots[a.k]=two.id;b.entry.slots[b.k]=one.id;
    }
  }
}
function fitShelling({fitted,inventory,fleet,stock,held,used,assign,open,usable},store){
  // Fund the main attackers before distributing spare guns and radars to escorts.
  const entries=fitted.ships.slice().sort((a,b)=>Number(fleet.byId.get(a.id).stype===2)-Number(fleet.byId.get(b.id).stype===2));
  for(const entry of entries){
    const {stype,ship,master}=fleet.byId.get(entry.id),carrier=carriers.includes(stype);
    if([13,14].includes(stype))continue;
    const bomber=i=>[7,8,57].includes(eqType(i));
    const candidates=inventory.filter(i=>i.master.api_houg>0||i.master.api_houm>0||carrier&&(bomber(i)||i.master.api_raig>0||i.master.api_baku>0));
    const armed=slots=>!carrier||slots.some((id,k)=>stock.has(id)&&bomber(stock.get(id))&&aircraftCount(ship,master,k,id)>0);
    const power=state=>shellPower(store,projectShip(store,entry.id,state)).power??0;
    const positions=[...entry.slots.keys(),'ex'];
    function select(k){
      const old=k==='ex'?entry.ex:entry.slots[k];
      // Compare the entire draft, including locked gear and the expansion slot.
      const rank=(state,item)=>[Number(armed(state.slots)),Math.min(shellingTarget,power(state)),
        item?.master.api_houm??0,Number(!!item&&item.master.api_houm>0&&[12,13,93].includes(eqType(item)))];
      let best=null,bestRank=rank(entry,stock.get(old));
      const seen=new Set();
      for(const i of candidates){
        if(used.has(i.id)||carrier&&bomber(i)&&(k==='ex'||!aircraftCount(ship,master,k,i.id)))continue;
        const instance=store.info.equips[i.id],key=instance.api_slotitem_id+':'+instance.api_level;
        if(seen.has(key)||!usable(entry,k,i))continue;
        seen.add(key);
        const state={slots:entry.slots.slice(),ex:entry.ex};
        if(k==='ex')state.ex=i.id;else state.slots[k]=i.id;
        const next=rank(state,i),different=next.findIndex((v,n)=>v!==bestRank[n]);
        if(different>=0&&next[different]>bestRank[different]){best=i;bestRank=next;}
      }
      if(best){used.delete(old);assign(entry,k,best.id);}
    }
    for(const k of positions){
      if(open(entry,k)&&(k!=='ex'||ship.api_slot_ex)&&!(k>0&&entry.slots[k-1]<=0))select(k);
    }
    // Later guns or expansion gear can make an earlier gun redundant.
    if(power(entry)>=shellingTarget){
      for(const k of positions)if(!held.get(entry.id)?.keep?.[k]&&(k==='ex'?entry.ex:entry.slots[k])>0)select(k);
    }
    if(!armed(entry.slots)){
      for(const k of [...entry.slots.keys(),'ex']){
        if(held.get(entry.id)?.keep?.[k])continue;
        used.delete(k==='ex'?entry.ex:entry.slots[k]);
        if(k==='ex')entry.ex=-1;else entry.slots[k]=-1;
      }
    }
  }
}
function finishSlots({fitted,inventory,fleet,stock,held,assign,open,usable},scheme,missionId){
  // Use remaining slots for an applicable communication bonus or a mandatory lock prefix.
  const leaders=fitted.ships.slice(0,2);
  const alreadyEquipped=masterId=>leaders.some(e=>[...e.slots,e.ex].some(id=>stock.get(id)?.master.api_id===masterId));
  const morale=fitted.ships.map(e=>fleet.byId.get(e.id).ship.api_cond);
  const canImproveArrival=Number(missionId)===33||morale[0]<50&&morale.slice(1).filter(n=>n>=50).length<3;
  for(const entry of fitted.ships){
    const {ship}=fleet.byId.get(entry.id),kept=held.get(entry.id);
    const previous=scheme.ships.find(s=>s.id===entry.id);
    for(const k of [...entry.slots.keys(),'ex']){
      if(!open(entry,k)||k==='ex'&&!ship.api_slot_ex)continue;
      if(k>0&&entry.slots[k-1]<=0)continue;
      let next;
      if(canImproveArrival&&leaders.includes(entry)){
        for(const id of [531,532]){
          if(alreadyEquipped(id)||id===532&&!alreadyEquipped(531))continue;
          next=inventory.find(i=>i.master.api_id===id&&usable(entry,k,i));if(next)break;
        }
      }
      // A later manual lock needs a compact prefix. Keep only the slots required to reach it.
      if(!next&&k!=='ex'&&entry.slots.some((id,n)=>n>k&&id>0&&kept?.keep?.[n])){
        const original=stock.get((previous.slots??ship.api_slot)[k]);
        next=original&&usable(entry,k,original)?original:inventory.find(i=>usable(entry,k,i));
      }
      if(next)assign(entry,k,next.id);
    }
    const gap=entry.slots.indexOf(-1);
    if(gap!==-1)for(let k=gap+1;k<entry.slots.length;k++)if(!kept?.keep?.[k])entry.slots[k]=-1;
  }
}
function fitSupport(store,args,ctx){
  const {missionId,scheme,heldSlots=[]}=args;
  const held=new Map(heldSlots.filter(Boolean).map(s=>[s.id,s]));
  const fleet=ctx||context(store,{...args,fleet:scheme.fleet,fixedShipIds:scheme.ships.map(s=>s.id)},2);
  const inventory=equipmentForFleet(availableEquipment(store),scheme.ships,args.automaticFilters);
  const types=scheme.ships.map(s=>fleet.byId.get(s.id).stype);
  const goal=Object.hasOwn(supportLabels,args.goal)?args.goal:supportType(types)||'shelling';
  const fitted=emptyLoadout(store,scheme,heldSlots),stock=new Map(inventory.map(i=>[i.id,i]));
  const ids=fitted.ships.flatMap(s=>[...s.slots,s.ex]).filter(id=>id>0),used=new Set(ids);
  if(used.size!==ids.length)throw error('INVALID_QUERY','手动指定的装备重复');
  assertFleetEquipment(fitted,inventory,args.automaticFilters);
  const legal=(entry,k,i)=>canEquip(store,entry.id,i.id,k)&&
    (!i.sourceShipId||i.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,i.id,k));
  const usable=(entry,k,i)=>!used.has(i.id)&&legal(entry,k,i);
  const assign=(entry,k,id)=>{if(k==='ex')entry.ex=id;else entry.slots[k]=id;used.add(id);};
  const open=(entry,k)=>!held.get(entry.id)?.keep?.[k]&&(k==='ex'?entry.ex:entry.slots[k])<=0;
  const allocation={fitted,inventory,fleet,stock,held,used,assign,open,legal,usable};
  if(goal==='aviation'||goal==='asw')fitAircraft(allocation,goal);
  if(goal==='shelling')fitShelling(allocation,store);
  finishSlots(allocation,scheme,missionId);
  assertFleetEquipment(fitted,inventory,args.automaticFilters);
  fleet.preview.preview('fleet',fitted);
  const evaluation=withSupportGoal(evaluateExpedition(store,scheme.fleet,missionId,fitted),goal);
  const unmetGoal=evaluation.checks.some(check=>check.goal&&!check.sat);
  return {scheme:fitted,evaluation,income:null,warnings:unmetGoal?['当前编成或装备不满足所选支援目标']:[]};
}

// Prefer the standard 2 DD + 3 BB + 1 CV shelling formation. Smaller
// artillery formations let limited rosters and fixed ships participate too.
function recommendSupport(store,args){
  const {missionId,fixedFlagshipId,limit=3,goal='success',heldSlots=[]}=args;
  const locks=heldSlots.filter(s=>s&&(s.pin||Object.keys(s.keep||{}).length));
  const fixedShipIds=[...new Set([...(args.fixedShipIds||[]),...locks.map(s=>s.id)])];
  const ctx=context(store,{...args,fixedShipIds},2),fixed=ctx.fixed.map(id=>ctx.byId.get(id));
  const matches=createQuestChecker(store,questRequirements(args.questCodes||[]));
  const requested=Object.hasOwn(supportLabels,goal)?goal:'shelling';
  const {formation}=supportGoalRule(requested),aerial=formation==='aviation';
  const strength=r=>(aerial?(r.master.api_maxeq||[]).reduce((sum,v)=>sum+Math.sqrt(v),0):
    requested==='torpedo'?0:num(r.ship.api_karyoku))+r.level/3;
  const priority=r=>strength(r)+(r.ship.api_cond>=50?(missionId===33?90:15):0);
  const pool=ctx.roster.slice().sort((a,b)=>priority(b)-priority(a)||a.id-b.id);
  const escorts=[2,3,4],lightCarrier=[7];
  const fullFleets={shelling:[[battleships,battleships,battleships,carriers],[battleships,battleships,battleships,battleships],[battleships,battleships,cruisers,cruisers]],
    aviation:[[carriers,carriers,aviationHulls,aviationHulls],[aviationHulls,aviationHulls]],
    asw:[[lightCarrier,lightCarrier,carriers,carriers],[lightCarrier,patrolHulls,aviationHulls,aviationHulls],[lightCarrier,[1],[1],carriers]],
    torpedo:[[escorts,escorts,escorts,escorts]]};
  const templates=[...fullFleets[requested],...minimumSupportHulls(requested)].map(groups=>[destroyers,destroyers,...groups]);
  const results=[],seen=new Set();
  for(const template of templates){
    const rows=fixed.slice(),families=new Set(rows.map(shipFamilyKey)),needs=template.slice();
    for(const row of rows){const i=needs.findIndex(group=>group.includes(row.stype));if(i>=0)needs.splice(i,1);}
    for(const group of needs){
      if(rows.length>=6)break;
      const next=pool.find(row=>group.includes(row.stype)&&!families.has(shipFamilyKey(row)));
      if(next){rows.push(next);families.add(shipFamilyKey(next));}
    }
    if(supportType(rows.map(r=>r.stype))!==formation)continue;
    rows.sort((a,b)=>Number(b.id===fixedFlagshipId)-Number(a.id===fixedFlagshipId)||
      Number(b.ship.api_cond>=50)-Number(a.ship.api_cond>=50)||strength(b)-strength(a));
    if(locks.some(s=>s.holdPosition!==false&&heldSlots.indexOf(s)>=rows.length))continue;
    const scheme=holdDraftEquipment(store,{fleet:ctx.fleet,ships:rows.map(r=>({id:r.id}))},heldSlots);
    if(fixedFlagshipId&&scheme.ships[0].id!==fixedFlagshipId)continue;
    const key=scheme.ships.map(s=>s.id).join(',');
    if(seen.has(key))continue;
    seen.add(key);
    const result=fitSupport(store,{...args,goal:requested,scheme},ctx);
    if(!matches(result.scheme)||result.evaluation.checks.some(c=>!c.sat&&c.type!=='resupply'))continue;
    const power=rows.reduce((sum,r)=>sum+strength(r),0);
    const arrival=(result.evaluation.support.arrivalPercent??0)/100;
    const attacks=requested==='shelling'?forecastSupport(store,result.scheme,requested,result.evaluation.support).rows:null;
    const projected=attacks?.length&&attacks.every(row=>row.powers.length&&(row.powers[0]===0||Number.isFinite(row.hitPercent)))?
      attacks.reduce((sum,row)=>sum+row.powers[0]*(row.hitPercent??0)/100,0)*arrival:null;
    results.push({result,score:power*arrival,projected});
  }
  const byHit=results.every(row=>Number.isFinite(row.projected));
  results.sort((a,b)=>(byHit?b.projected-a.projected:0)||b.score-a.score);
  return {missionId,goal,fleet:ctx.fleet,recommendations:results.slice(0,limit).map(({result},i)=>({...result,rank:i+1})),
    search:{kind:'boundedHeuristic',globalOptimal:false,evaluated:seen.size,reason:supportLabels[requested]},
    ...(!results.length?{reason:'可用舰娘、装备及保留条件下未找到'+supportLabels[requested]+'编成'}:{})};
}
module.exports={fitSupport,recommendSupport};
