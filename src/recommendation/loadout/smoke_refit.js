'use strict';
const {isCombatMode}=require('../../domain/combat/sortie_goal');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const smoke=require('../../domain/combat/smoke');
const {reading,isAswWeapon,requiresAswPackages}=require('../../domain/combat/asw_combat');
const planning=require('../../domain/combat/smoke_planning');
const {preservesRouting}=require('../../application/joint_fitting_comparison');
const {reviewRoutes,runAssessmentBatch}=require('../assessment_groups');
const {routeBasis,sampleOutcome,victorySeeds,fitKey}=require('../boss_victory');
const {bossAswFits}=require('./boss_asw');
const {strikeFits}=require('./strike_aircraft');
const encounters=require('../boss_encounters');
const progress=require('../boss_progress');
const {branchProbabilities}=require('../boss_economy');
const {aswChallengers,groundEscortFits,reinforceOpener,multiAswArrival}=require('./asw_fitting');

const master=(store,id)=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
const type=item=>Number(item?.api_type?.[2]);
// Do not pull out attack aircraft, propulsion, cargo, installation weapons or
// the special attack participants' equipment. Prefer spare/utility positions.
const costs=new Map([[21,1],[27,1],[39,1],[4,2],[12,3],[13,3],[10,4],[5,5],[1,6],[2,6],[22,8],[45,9]]);
function legal(store,entry,k,item){
  try{return canEquip(store,entry.id,item.id,k)&&(!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,k));}
  catch(_){return false;} // Missing slot permissions cannot qualify a challenger.
}
// A four-slot escort can spend two slots on smoke without surrendering
// opening ASW. Keep the strongest effective pair, not the first two slots.
function aswPair(store,entry,keep){
  const weapons=entry.slots.flatMap((id,k)=>isAswWeapon(master(store,id))?[k]:[]);
  if(weapons.length<=2)return new Set(weapons);
  let best=weapons,power=-1;
  for(const i of weapons)for(const j of weapons){
    if(i>=j||weapons.some(k=>keep[k]&&k!==i&&k!==j))continue;
    const slots=entry.slots.map((id,k)=>weapons.includes(k)&&k!==i&&k!==j?-1:id);
    const attack=reading(store,{...entry,slots});
    if(attack.opening&&attack.power>power){best=[i,j];power=attack.power;}
  }
  return new Set(best);
}
function* variants(store,base,heldSlots,devices,inventory){
  const {scheme,scores}=base,holds=new Map(heldSlots.filter(Boolean).map(e=>[e.id,e.keep||{}]));
  const protectedIds=new Set(scores.specialAttack?.participants?.map(p=>p.id));
  const slots=[];
  for(const entry of scheme.ships){
    if(protectedIds.has(entry.id))continue;
    const keep=holds.get(entry.id)||{};
    const pair=aswPair(store,entry,keep),asw=pair.size;
    for(const [k,id] of entry.slots.entries()){
      if(keep[k]||pair.has(k))continue;
      const gear=master(store,id),kind=type(gear);
      const cost=id<=0?0:isAswWeapon(gear)?5:costs.get(kind);
      if(cost==null||!devices.some(item=>legal(store,entry,k,item)))continue;
      slots.push({entry,k,cost,asw});
    }
  }
  slots.sort((a,b)=>a.cost-b.cost||b.asw-a.asw||b.entry.slots.length-a.entry.slots.length);
  const leaders=[...new Set(slots.map(s=>s.entry))].map(e=>slots.find(s=>s.entry===e));
  const same=s=>slots.find(t=>t!==s&&t.entry===s.entry);
  // Round-robin across roles: a compact escort fit, a split pair, three
  // devices and a single must not crowd one another out of the pilot.
  const pairs=leaders.filter(s=>same(s)).sort((a,b)=>b.asw-a.asw);
  const layouts=[];
  for(const [i,leader] of leaders.entries()){
    if(devices.length>=2&&pairs[i])layouts.push([pairs[i],same(pairs[i])]);
    if(devices.length>=2&&leaders[i+1])layouts.push([leader,leaders[i+1]]);
    if(devices.length>=3&&!i&&slots.length>=3)layouts.push(slots.slice(0,3));
    layouts.push([leader]);
  }
  const mixed=requiresAswPackages(base.profile);
  const usedIds=new Set(scheme.ships.flatMap(e=>e.slots.concat(e.ex)));
  const spares=mixed?inventory.filter(item=>!usedIds.has(item.id)&&isAswWeapon(item.master))
    .sort((a,b)=>Number(b.master.api_tais||0)-Number(a.master.api_tais||0)):[];
  let reinforced=false;
  for(const positions of layouts){
    const ships=scheme.ships.map(e=>({...e,slots:e.slots.slice()}));
    const used=new Set();
    for(const {entry,k} of positions){
      const device=devices.find(item=>!used.has(item.id)&&legal(store,entry,k,item));
      if(!device)break;
      used.add(device.id);ships.find(e=>e.id===entry.id).slots[k]=device.id;
    }
    if(used.size!==positions.length||ships.some(e=>e.slots.some((id,k)=>k&&id>0&&e.slots[k-1]<=0)))continue;
    const projected=ships.map(e=>projectShip(store,e.id,e));
    if(!smoke.profile(store,projected)?.rate)continue;
    const changed=[...new Set(positions.map(s=>s.entry))];
    const preserves=changed.every(entry=>{
      const old=reading(store,entry),next=reading(store,ships.find(e=>e.id===entry.id));
      return !old.opening||next.opening===true&&(!mixed||!(old.synergy>1)||next.synergy>1);
    });
    if(!preserves)continue;
    const layout=positions.length===2&&changed.length>1?'spread':positions.length;
    if(!reinforced&&layout===2&&positions[0].asw===1&&spares.length){
      const entry=ships.find(e=>e.id===changed[0].id);
      const spare=slots.find(s=>s.entry===changed[0]&&!positions.includes(s));
      if(spare&&entry.slots.length===4){
        const k=spare.k;
        for(const item of spares){
          if(!legal(store,entry,k,item))continue;
          const refit={...entry,slots:entry.slots.slice()};refit.slots[k]=item.id;
          const attack=reading(store,refit);
          if(!attack.opening||!(attack.synergy>1))continue;
          yield {scheme:{...scheme,ships:ships.map(e=>e===entry?refit:e)},layout};
          reinforced=true;break;
        }
      }
    }
    yield {scheme:{...scheme,ships},layout};
  }
}

function safe(base,trial,option,landBases){
  const a=base.scores,b=trial.scores;
  return !(b.airRankingTier<a.airRankingTier||b.airGoalTier<a.airGoalTier||b.airGoalShortfall>a.airGoalShortfall||
    a.routeAirEstimate?.margins?.supremacy?.min>=0&&!(b.routeAirEstimate?.margins?.supremacy?.min>=0)||
    b.openingTorpedoCount<a.openingTorpedoCount||b.openingAswCount<a.openingAswCount||b.specialAttack?.bonus<a.specialAttack?.bonus||
    a.specialAttack?.bonus>0&&(a.specialAttack.label!==b.specialAttack?.label||
      JSON.stringify(a.specialAttack.participants)!==JSON.stringify(b.specialAttack?.participants)))&&
    preservesRouting(base,trial,option,landBases);
}

function defenseBasis(row,option,destination){
  const basis=routeBasis(row,option,destination);
  if(!basis||basis.paths.length===1||basis.probabilities)return basis;
  const probabilities=branchProbabilities(row.route,option,basis);
  return probabilities?{...basis,probabilities}:null;
}
function* smokeFits(store,base,heldSlots,devices,inventory,validate){
  const candidates=[],layouts=new Set();
  for(const {scheme,layout} of variants(store,base,heldSlots,devices,inventory)){
    const row=validate(scheme);
    if(!row)continue;
    candidates.push({row,first:!layouts.has(layout)});
    layouts.add(layout);if(candidates.length===8)break;
  }
  candidates.sort((a,b)=>Number(b.first)-Number(a.first));
  for(const {row} of candidates.slice(0,4))yield row;
}

// Each round challenges the previous winner on the same dispatch, complete
// path distribution and Boss-final seed prefix. Never compare pilot rates to
// a final, or count a smoke benefit already provided by a better ASW outfit.
function* compareRouteDefenseSteps({store,base,option,goal,inventory,heldSlots=[],landBases,makeTrial,batchScreens=false}){
  if(!goal||!option)return base;
  const strike=base.scheme.ships.some(e=>e.slots.some(id=>[7,8].includes(type(master(store,id)))));
  const escorts=base.scheme.ships.length>=4;
  if(!escorts&&!strike)return base;
  const hasSmoke=base.scheme.ships.some(e=>e.slots.concat(e.ex).some(id=>smoke.isSmoke(master(store,id))));
  const stock=escorts&&inventory.some(item=>isAswWeapon(item.master));
  const asw=!hasSmoke&&stock&&base.profile?.counts?.asw?.maximum>0&&!multiAswArrival(base.profile)&&
    base.profile.counts.surface?.maximum>0;
  const devices=hasSmoke||!escorts?[]:inventory.filter(item=>smoke.isSmoke(item.master)&&Number.isInteger(store.info.equips[item.id]?.api_level));
  const bossFits=stock?bossAswFits(store,base.scheme,inventory,{profile:base.profile,heldSlots,goal}):[];
  const defense=asw||devices.length||bossFits.length;
  if(!defense&&!strike)return base;
  const basis=defenseBasis(base,option,goal.destination);
  if(!basis)return base;
  const previous=base.questPlan,paths=basis.paths.length;
  const mode=progress.mode(base.route,goal);
  const batches=previous?previous.samples/(64*paths):16;
  if(!Number.isInteger(batches)||batches<16||batches*paths>512)return base;
  landBases=previous?.proposal?.bases||landBases;
  // A Boss finalist already completed on this dispatch and seed prefix need
  // not be measured again. Other dispatches and pilot prefixes don't count.
  const sameDispatch=(previous?.comparisons||[]).filter(row=>
    row.samples===previous.samples&&JSON.stringify(row.targets)===JSON.stringify(previous.targets)&&
    Number.isFinite(row.winRate)&&Number.isFinite(row.arrivalRate));
  const seenAsw=new Set(sameDispatch.filter(row=>row.ships).map(fitKey));
  const selectedOption=require('../../domain/combat/sortie_goal').forGoal(option,goal);
  const input=row=>({option:selectedOption,landBases,samples:64,timeBudgetMs:1200,
    report:{valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}}});
  const seeds=victorySeeds(batches);
  let winner=base,baseline=previous;
  function validateAsw(scheme){
    const key=fitKey(scheme);
    if(seenAsw.has(key))return null;
    seenAsw.add(key);return validate(scheme);
  }
  function validate(scheme){
    const trial=makeTrial(scheme);
    return trial&&safe(winner,trial,option,landBases)&&
      JSON.stringify(defenseBasis(trial,option,goal.destination))===JSON.stringify(basis)?trial:null;
  }
  function* review(row,requireSmoke){
    const results=yield {kind:'assessment',args:{area:row.route.area},input:input(row),items:seeds};
    if(results.length!==batches)return null;
    let wins=0,arrivals=0;
    const readings=[];
    for(const result of results){
      if(result?.status!=='estimated'||result.refinementTimedOut||requireSmoke&&!planning.hasPlan(result))return null;
      const value=sampleOutcome(result.diagnostics,basis,goal);if(!value)return null;
      wins+=value.wins;arrivals+=value.arrivals;readings.push(value);
    }
    const encounterRisk=previous&&encounters.summarize({basis,batches,wins,arrivals,
      encounters:encounters.extend({batches:0},readings)},goal.rank);
    const stats=progress.extend({},readings,mode);
    return {winRate:wins/(64*batches),arrivalRate:arrivals/(64*batches),
      ...(stats?{progress:progress.rates({batches,progress:stats})}:{}),
      ...(encounterRisk?{encounterRisk}:{}),...(paths===1&&basis.probability===1?{wins,arrivals}:{})};
  }
  const rank=progress.rank;
  function* compete(name,rows,samples,minimum,roadAsw=false){
    const requireSmoke=name==='smoke',ranked=[];
    const candidates=Array.from(rows).filter(Boolean);
    const results=yield* screen(candidates,samples);
    for(const [i,row] of candidates.entries()){
      const result=results[i];
      if(!result||requireSmoke&&!planning.hasPlan(result))continue;
      ranked.push({row,result,...result.value});
    }
    progress.normalizeTransport(ranked);
    if(roadAsw){
      // One more cheap screen on the best opener. Reallocate from the new
      // inventory state rather than merging two potentially conflicting fits.
      ranked.sort(rank);
      const lead=ranked[0]?.row||base;
      const extra=reinforceOpener(store,lead.scheme,inventory,{heldSlots,
        protectedIds:base.scores.specialAttack?.participants?.map(p=>p.id)});
      const escort=extra||ranked.length&&planning.aswHotspots(ranked[0].result).length&&
        aswChallengers(store,lead.scheme,inventory,{profile:lead.profile,heldSlots})[0];
      const row=escort&&validateAsw(escort),result=row&&(yield* screen([row],samples))[0];
      if(result)ranked.push({row,result,...result.value});
    }
    if(!ranked.length)return;
    baseline??=yield* review(winner,false);
    if(!baseline)return;
    let best=baseline,selected=winner;
    progress.normalizeTransport([baseline,...ranked]);
    ranked.sort(rank);
    for(const {row} of ranked.slice(0,batches*paths>64?1:2)){
      const value=yield* review(row,requireSmoke);
      if(!value||value.winRate-baseline.winRate<minimum||value.arrivalRate<baseline.arrivalRate||
        baseline.progress&&!value.progress)continue;
      progress.normalizeTransport([value,best]);
      const order=progress.rankRates(value,best);
      if(order>0)continue;
      if(order===0&&
        !(name==='strike-aircraft'&&row.scores.carrierStrikeProxy>selected.scores.carrierStrikeProxy&&
          row.route.airControl?.fleetAirPower?.min>=selected.route.airControl?.fleetAirPower?.min))continue;
      if(name==='boss-asw'&&sameDispatch.some(other=>other.winRate>value.winRate||
        other.winRate===value.winRate&&other.arrivalRate>=value.arrivalRate))continue;
      best=value;selected=row;
    }
    if(selected===winner)return;
    if(previous){
      const {comparisons=[],proposal,encounterRisk,...old}=winner.questPlan,summary={...old,...best,name};
      selected={...selected,questPlan:{...summary,proposal,comparisons:[...comparisons,{...summary,ships:selected.scheme.ships}]}};
    }
    winner=selected;baseline=best;
  }
  function* screen(rows,samples=64){
    if(!rows.length)return [];
    const jobs=rows.map(row=>({kind:'assessment',args:{area:row.route.area},screen:true,
      input:{...input(row),samples},items:[0]}));
    const group={kind:'assessment',grouped:true,args:jobs[0].args,items:jobs};
    const readings=batchScreens?yield group:runAssessmentBatch(store,group);
    return readings.map(([result])=>{
      if(result?.status!=='estimated'||result.refinementTimedOut)return null;
      const value=sampleOutcome(result.diagnostics,basis,goal,samples);
      return value?{...result,value:{...value,progress:progress.extend({},[value],mode)}}:null;
    });
  }
  const pilot=defense&&(yield* screen([base],asw||bossFits.length?256:64))[0];
  // The submarine can cost S without causing a single retreat. Merge the
  // two shortlists before screening, keeping one matched ASW review budget.
  const roadAsw=pilot&&asw&&planning.aswHotspots(pilot).length>0;
  if(pilot&&(roadAsw||bossFits.length)){
    const roadFits=roadAsw?aswChallengers(store,base.scheme,inventory,{profile:base.profile,heldSlots}):[];
    const rows=bossFits.concat(roadFits).map(validateAsw);
    yield* compete(bossFits.length?'boss-asw':'asw-escort',rows,256,.01,roadAsw);
  }
  if(roadAsw&&isCombatMode(mode)&&!goal.code&&winner===base){
    const refits=groundEscortFits(store,base.scheme,inventory,{profile:base.profile,heldSlots,
      protectedIds:base.scores.specialAttack?.participants?.map(p=>p.id)});
    yield* compete('ground-escort',refits.map(validateAsw),256,0);
  }
  if(pilot&&devices.length&&planning.hotspots(winner===base?pilot:(yield* screen([winner]))[0],winner.route.area).length){
    const stars=item=>Number(store.info.equips[item.id].api_level);
    devices.sort((a,b)=>Number(b.master.api_name.includes('改'))-Number(a.master.api_name.includes('改'))||stars(b)-stars(a)||a.id-b.id);
    yield* compete('smoke',smokeFits(store,winner,heldSlots,devices,inventory,validate),64,.02);
  }
  if(strike){
    const validateStrike=scheme=>{
      const row=validate(scheme);
      if(!row)return null;
      const readiness=winner.scores.aswCombat?.readiness;
      if(Number.isFinite(readiness)&&!(row.scores.aswCombat?.readiness>=readiness))return null;
      return row;
    };
    const fits=strikeFits(store,winner,inventory,heldSlots,basis.paths,validateStrike);
    // Test complete jet packages on the actual winner. Do not multiply the
    // hull search by jet combinations or trade away a required carrier CI.
    if(basis.paths.length===1&&inventory.some(i=>[56,57].includes(type(i.master)))&&
      require('../../domain/combat/jet_aviation').steelAvailable(store)>0){
      const {jetLoadouts}=require('./jet_fitting');
      const jets=jetLoadouts(store,winner.scheme,inventory,{heldSlots,limit:6});
      let added=0;
      for(const scheme of jets){
        const row=validateStrike(scheme);
        if(!row)continue;
        fits.push(row);
        if(++added===2)break;
      }
    }
    yield* compete('strike-aircraft',fits,256,0);
  }
  return winner;
}
function compareRouteDefense(args){
  const steps=compareRouteDefenseSteps(args);
  let step=steps.next();
  while(!step.done)step=steps.next(runAssessmentBatch(args.store,step.value));
  return step.value;
}
module.exports={compareRouteDefense,compareRouteDefenseSteps,reviewRoutes,runAssessmentBatch,safeDefenseFit:safe};
