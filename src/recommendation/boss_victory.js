'use strict';
const {isCombatMode}=require('../domain/combat/sortie_goal');
const {ownedShipMaster}=require('../domain/fleet/owned_ship_master');
const plans=require('../domain/routes/route_plans');
const land=require('./land_base');
const {dispatchSamples}=require('./dispatch_samples');
const baseEconomy=require('./land_base_economy');
const {createLandBaseCombatSelector}=require('../application/land_base_combat_choice');
const {assessCombat,assessVictorySeeds,assessComparison,simulationCache}=require('../application/combat_assessment');
const {preservesRouting}=require('../application/joint_fitting_comparison');
const draftFleet=require('../application/draft_fleet');
const {equipmentForFleet}=require('./loadout/equipment_borrowing');
const {scoutAlternatives}=require('./loadout/boss_scout');
const {selectCombatFit}=require('./loadout/boss_fitting');
const bossEconomy=require('./boss_economy');
const bossOrder=require('./boss_order');
const encounters=require('./boss_encounters');
const progress=require('./boss_progress');
const bossScreen=require('./boss_screen');
const {chooseAdaptiveSteps,selectedBasis}=require('./adaptive_quest');

function objective(quests,area,phase,destination){
  if(!destination)return null;
  const goals=quests.flatMap(quest=>(quest.goals||[]).filter(g=>g.kind==='bossWin'&&g.map===area&&
    (!g.node||g.node===destination)&&(!g.phase||phase==='gauge'+g.phase)).map(g=>({...g,code:quest.code})));
  const rank=goals.some(g=>g.rankMin==='S')?'S':goals.some(g=>g.rankMin==='A')?'A':quests.length?null:'S';
  if(!rank)return null;
  const code=[...new Set(goals.map(g=>g.code))].sort().join('+')||null;
  return {code,rank,destination,objectiveKey:JSON.stringify([area,phase||'',code,rank])};
}

const fitKey=scheme=>JSON.stringify(scheme.ships.map(s=>[s.id,s.slots,s.ex]));
const hullKey=scheme=>scheme.ships.map(s=>s.id).sort((a,b)=>a-b).join(',');

function strongestSalvo(viable,executable){
  return viable.filter(r=>r.scores?.specialAttack?.bonus>0)
    .sort((a,b)=>b.scores.specialAttack.bonus-a.scores.specialAttack.bonus).find(executable);
}
// Reserve a second outfit on the same hulls as well as a different fleet.
// The existing search order still determines which of each kind is tried.
function reserveFits(viable,ordinary,executable,profile){
  if(!ordinary)return [];
  const key=hullKey(ordinary.scheme),original=fitKey(ordinary.scheme),fits=new Map();
  for(const row of viable){
    const name=hullKey(row.scheme)===key?'search-outfit':'search-fleet';
    if(fits.has(name)||name==='search-outfit'&&fitKey(row.scheme)===original||!executable(row))continue;
    fits.set(name,{name,scheme:row.scheme});
    if(fits.size===2)break;
  }
  // A strength-ranked prefix can omit a fleet that trades surface power for
  // opening ASW, installation damage or an AA cut-in. Let the same combat
  // scenarios decide whether those alternatives actually help this route.
  const surfaceOnly=profile?.status==='known'&&profile.counts?.asw?.maximum===0&&profile.counts?.mixedAsw?.maximum===0;
  for(const [name,value] of [
    ['search-asw',row=>row.scores?.openingAswCount],
    ['search-ground',row=>row.scores?.groundAttack?.bonus],
    ['search-aa',row=>row.scores?.antiAirDefense?.value-(ordinary.scores?.antiAirDefense?.value||0)]
  ]){
    if(name==='search-asw'&&surfaceOnly)continue;
    const candidate=viable.filter(row=>fitKey(row.scheme)!==original&&Number.isFinite(value(row))&&value(row)>0)
      .sort((a,b)=>value(b)-value(a)).find(executable);
    if(candidate&&!Array.from(fits.values()).some(fit=>fitKey(fit.scheme)===fitKey(candidate.scheme)))
      fits.set(name,{name,scheme:candidate.scheme});
  }
  // Air-first search can leave a 5-5 salvo fleet behind several near-identical
  // carrier or floatplane fits. Give it an actual trial before ruling it out.
  if(ordinary.route?.area==='5-5'){
    const salvo=strongestSalvo(viable,executable);
    if(salvo&&fitKey(salvo.scheme)!==original&&![...fits.values()].some(f=>fitKey(f.scheme)===fitKey(salvo.scheme)))
      fits.set('search-salvo',{name:'search-salvo',scheme:salvo.scheme});
  }
  return [...fits.values()];
}

function* singleSlotFits(store,scheme,inventory,holds,reference){
  // Interleave ships so a five-slot battleship cannot consume an entire
  // shortlist before a cruiser gets to try its first water fighter.
  const byShip=new Map(),nightScouts=[],seen=new Set();
  const used=new Set(scheme.ships.flatMap(s=>s.slots.concat(s.ex)));
  const type=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type;
  const seaplane=t=>[10,11,45].includes(t?.[2]);
  function add(id,proposal,restoreNightScout=false){
    const key=fitKey(proposal);if(seen.has(key))return;
    seen.add(key);
    if(restoreNightScout){nightScouts.push(proposal);return;}
    if(!byShip.has(id))byShip.set(id,[]);
    byShip.get(id).push(proposal);
  }
  for(const ship of scheme.ships){
    const other=reference?.ships.find(s=>s.id===ship.id),keep=holds.find(h=>h?.id===ship.id)?.keep;
    const observed=store.info.ships[ship.id],slots=[...ship.slots.keys(),'ex'];
    function replace(k,replacement){
      const id=k==='ex'?ship.ex:ship.slots[k];
      if(keep?.[k]||!type(replacement)||used.has(replacement)||type(id)?.[3]===50)return;
      const fitted={...ship,slots:ship.slots.slice()};
      if(k==='ex')fitted.ex=replacement;else fitted.slots[k]=replacement;
      add(ship.id,{...scheme,ships:scheme.ships.map(s=>s===ship?fitted:s)},type(replacement)[3]===50);
    }
    if(other)for(const k of slots)replace(k,k==='ex'?other.ex:other.slots[k]);
    if(!observed)continue;
    for(const k of slots)replace(k,k==='ex'?observed.api_slot_ex:observed.api_slot?.[k]);
    // A fitted ship may have reordered its guns or aircraft. Try its own
    // unused equipment in matching roles as well as its observed slot.
    for(const replacement of observed.api_slot||[]){
      const incoming=type(replacement);
      if(!incoming||used.has(replacement))continue;
      for(const [k,id] of ship.slots.entries()){
        const outgoing=type(id);
        const radarSlot=incoming[3]===50&&[12,13].includes(outgoing?.[2])&&
          ownedShipMaster(store,observed)?.api_maxeq?.[k]>0;
        if(outgoing&&(radarSlot||outgoing[2]===incoming[2]||seaplane(outgoing)&&seaplane(incoming)))replace(k,replacement);
      }
    }
  }
  for(const trial of scoutAlternatives(store,scheme,inventory,holds)){
    const changed=trial.ships.find((s,i)=>s!==scheme.ships[i]);add(changed.id,trial);
  }
  // A restored night scout competes before general substitutions consume
  // the bounded shortlist. The combat pilot still decides which fits advance.
  yield* nightScouts;
  const groups=[...byShip.values()];
  for(let i=0;groups.some(group=>i<group.length);i++)
    for(const group of groups)if(group[i])yield group[i];
}

function* fleetFits(store,ctx,inventory,args,winner,reserved,check){
  const imported=draftFleet.importFleet(store,ctx.fleet);
  const current=imported.status==='ready'?draftFleet.scheme(imported.slots,ctx.fleet):null;
  const sources=[{name:'search',scheme:winner.scheme}];
  if(current&&check(current)){
    yield {name:'equipped',scheme:current};
    if(fitKey(current)!==fitKey(winner.scheme))sources.push({name:'equipped',scheme:current});
  }
  yield* reserved;
  const alternate=reserved.find(fit=>fit.name==='search-fleet');
  if(alternate&&!sources.some(fit=>fitKey(fit.scheme)===fitKey(alternate.scheme)))sources.push(alternate);
  for(const source of sources){
    const stock=equipmentForFleet(inventory,source.scheme.ships,args.automaticFilters);
    let kept=0;
    const reference=source.name==='search'?null:winner.scheme;
    const limit=source===alternate?2:6;
    for(const scheme of singleSlotFits(store,source.scheme,stock,args.heldSlots||[],reference)){
      if(!check(scheme))continue;
      yield {name:source.name+'-single-slot',scheme};
      if(++kept===limit)break;
    }
  }
}

// A combat assessment is conditional on the modelled paths. Count other
// exits as failed departures only when the route resolver confirms that
// those exits cannot reach the Boss on another path.
function routeBasis(row,option,destination){
  if(option.fallback&&option.adaptivePlan)return selectedBasis(row,option,destination);
  const paths=plans.fleetPaths(row.route,option);
  if(!paths.length||paths.some(p=>p.at(-1)!==destination))return null;
  const {chance}=plans.optionPlanning(row.route,option);
  const probability=chance?.probability??(chance?.min===1?1:null);
  if(!(probability>0&&probability<=1)||probability<1&&
    (!Number.isFinite(row.route.probability)||Math.abs(row.route.probability-probability)>1e-8))return null;
  return {paths,probability};
}

function sampleOutcome(d,basis,goal,samples=64){
  if(!d||d.branchUncertain)return null;
  const rows=d.branches||[{path:basis.paths[0],weight:1,journeys:d.journeys,target:d.target,cost:d.cost}];
  if(!Array.isArray(rows)||rows.length!==basis.paths.length)return null;
  const expected=new Set(basis.paths.map(p=>p.join('>')));
  let wins=0,arrivals=0,weight=0,unmatched=false,incomplete=false;
  for(const row of rows){
    if(!Array.isArray(row?.path))return null;
    const target=row.target,arrivalOnly=goal.rank==='arrival';
    const visits=arrivalOnly?row.journeys?.completed:target?.visits;
    const count=arrivalOnly?visits:goal.rank==='A'?target?.aOrBetter:target?.sVictories;
    if(!expected.delete(row.path.join('>'))||row.journeys?.samples!==samples||
      (arrivalOnly?row.path.at(-1):target?.id)!==goal.destination||
      !Number.isInteger(count)||!Number.isInteger(visits)||count<0||count>visits||
      visits>samples||!Number.isFinite(row.weight)||row.weight<=0)return null;
    const probabilities=basis.probabilities||basis.economyProbabilities||basis.encounterProbabilities;
    if(probabilities||rows.length>1){
      const probability=probabilities?.[row.path.join('>')];
      if(!Number.isFinite(probability)||Math.abs(row.weight-probability/basis.probability)>1e-8||
        row.probability!==undefined&&(!Number.isFinite(row.probability)||Math.abs(row.probability-probability)>1e-8)){
        if(basis.probabilities)return null;
        if(basis.economyProbabilities)unmatched=true;
        else incomplete=true; // No verified weights for a reusable prefix.
      }
    }
    wins+=row.weight*count;arrivals+=row.weight*visits;weight+=row.weight;
  }
  if(Math.abs(weight-1)>1e-8)return null;
  const pool=!unmatched&&goal.rank!=='arrival'&&encounters.read(rows,basis,samples);
  // Combined enemies have verified S and flagship counts but no A model.
  // Cache the S prefix only. Keep it ineligible for encounter tie-breaks.
  const combinedS=!incomplete&&!unmatched&&!pool&&goal.rank==='S'&&rows.length===1&&
    rows[0].target?.aOrBetter===undefined&&!!encounters.read(rows,basis,samples,true);
  // Some callers supply only a total path chance. The modelled weights
  // still determine the relative combat rates, but cannot certify a prefix.
  const modelWeights=incomplete&&!basis.encounterProbabilities&&!unmatched;
  if(!pool&&goal.rank!=='arrival'&&rows.some(row=>row.target?.encounters))incomplete=true;
  const stats=progress.sample(rows,basis.probability,goal.rank==='arrival');
  // A-or-better counts alone cannot stand in for the S term.
  if(goal.rank==='A'&&stats?.s==null)return null;
  return {...(stats?{progress:stats}:{}),wins:wins*basis.probability,arrivals:arrivals*basis.probability,...(unmatched?{unmatched:true}:{}),
    ...(incomplete?{incomplete:true}:{}),...(modelWeights?{modelWeights:true}:{}),...(combinedS?{combinedS:true}:{}),...(pool?{encounters:pool}:{})};
}

// Each preset keeps a squadron on the objective. The other squadron may
// cover one or two nodes. The two lower-route fleets share a path but have
// different needs. Never apply a preset to an adaptive or changed path.
const upperSupport={path:'ACDGM',waves:['CC','GG']};
const dispatchPresets={
  'guide:6-5-01':{path:'BFIJM',waves:['FI']},
  'guide:6-5-02':{path:'BFIJM',waves:['II']},
  'guide:6-5-04':{path:'BCDGM',waves:['DD','CC']},
  'guide:6-5-06':upperSupport,
  'guide:6-5-upper-dual':upperSupport
};
function presetDispatches(option,paths,bases,risks,forward,samples){
  const preset=dispatchPresets[option.key],teams=bases.filter(base=>base.mode===1&&base.targets?.some(Boolean));
  if(!preset||paths.length!==1||paths[0].join('')!==preset.path||teams.length!==2||teams.some(b=>b.targetsLocked))return null;
  const anchor=teams.find(b=>b.targets.every(id=>id==='M'))||teams[0];
  const cover=targets=>bases.map(b=>!teams.includes(b)?b:{...b,targets:b===anchor?['M','M']:targets});
  const options=[cover(['M','M']),...preset.waves.map(pair=>cover([...pair]))];
  // Reserve one additional trial for a fleet-specific hazard. Prefer a real
  // refit from the planner (notably ASW), then a reachable concentrated wave.
  const threat=risks.find(r=>r.severe>=samples*.1&&!teams.some(b=>b.targets.includes(r.id))&&
    !preset.waves.some(pair=>pair.includes(r.id)));
  if(threat){
    const refit=forward.changed&&[forward.bases,...(forward.alternatives||[])].find(candidate=>
      candidate.some(base=>base.targets?.includes(threat.id)));
    options.push(refit||cover([threat.id,threat.id]));
  }
  return options;
}

const {victorySettings}=require('./route_probe');
// Only complete numerical prefixes survive a search. Allocation, route checks
// and dispatch validation still run. The backing table versions code, enemy
// data and masters; include the selected profile and actual ordered seeds too.
function victoryCache(store,option,goal,proposal,seeds,settings){
  const context=simulationCache(store,proposal?'landBaseVictory':'bossVictory',4096);
  if(!context)return null;
  return {table:context.table,key:(plan,until)=>context.key(plan.report.scheme,plan.dispatch?.bases,
    ['victory-v9',option,goal,plan.report.route,plan.report.metrics,plan.row.profile,plan.row.settingsKey,
      plan.basis,victorySettings,settings,seeds.slice(0,until)],plan.report.route.area)};
}

function prepareSupport(store,{report,option,routeNodes,bases}){
  const proposal=land.recommendLandBases(store,{area:report.route.area,routeNodes,scheme:report.scheme,bases});
  return createLandBaseCombatSelector({assess:assessComparison})({store,report,option,proposal}).proposal;
}
function victorySeeds(count){
  let seed=4026727;
  return Array.from({length:count},()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0);
}
// On the actual winning fleet compare matching pilot seeds, even for a plan
// that previously flew only with a different loadout. Never compare a short
// pilot directly with the incumbent's full series or use it as a final score.
function squadronFinalists(best,trials,pilot){
  const field=[best,...trials];
  if(field.some(p=>p.incomplete||p.unmatched||p.batches<pilot||
    !bossOrder.validSeries(p,p.batches,p.basis.probability)))return trials;
  const score=p=>p.series.slice(0,pilot).reduce((total,[wins])=>total+wins,0);
  const ordered=field.map(plan=>({plan,wins:score(plan)})).sort((a,b)=>b.wins-a.wins);
  const keep=new Set(ordered.slice(0,3).map(row=>row.plan)),groups=new Set();
  for(const {plan,wins} of ordered){
    const team=plan.dispatch.bases.find(b=>b.mode===1&&b.targets?.some(Boolean));
    const change=team.slots.some(s=>s.planned&&!s.withinBase)?'stock':team.slots.some(s=>s.planned)?'swap':'unchanged';
    const key=JSON.stringify([team.targets,change]);
    if(!groups.has(key)||ordered[0].wins-wins<=.035*64*pilot*plan.basis.probability)keep.add(plan);
    groups.add(key);
  }
  return trials.filter(plan=>keep.has(plan));
}

function* choosePlanSteps(store,option,candidates,bases,goal,{assess=assessCombat,batchSupport=false,batches=64,pilotBatches=0,onProgress,retainFinalists,supportEntries,slotGroups,aircraftGroups,continuity,surfaceCover,clearedFits,gunFits,escortFits,roleFits,orderFits,armorFits,dispatchReviewBatches=64,economy=false,economyFits,saiunFits,nightFits}={}){
  const ordinary=candidates[0].row,baseline=routeBasis(ordinary,option,goal.destination);
  if(!baseline)return ordinary;
  const mode=progress.mode(ordinary.route,goal);
  const gauge=mode==='kill',combat=isCombatMode(mode);
  const {successes}=progress;
  const compareEconomy=!gauge&&economy&&bossEconomy.ordinaryBoss(option,goal,ordinary.route);
  const compareOrder=!gauge&&!!orderFits&&batches>=16&&batches<=64&&['A','S'].includes(goal.rank);
  // Multiple random journeys multiply the cost of every outfit and dispatch.
  // Bound the number of whole trials, not the official samples per trial.
  const adaptive=option.fallback&&option.adaptivePlan;
  let remaining=adaptive&&baseline.paths.length>1?Math.floor(4096/(baseline.paths.length*(1+(bases?.length||0)))):Infinity;
  if(remaining<batches)return ordinary;
  const report=row=>({valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}});
  let proposal=null;
  let dispatches=[];
  if(bases?.length){
    const area=ordinary.route.area,routeNodes=plans.orderedPathNodes(baseline.paths);
    const input={report:report(ordinary),option,routeNodes,bases};
    if(batchSupport){
      // Register the coordinator's table before workers return their numerical
      // comparisons. The selected allocation itself is always revalidated here.
      simulationCache(store,'combatComparison',512);
      proposal=yield {kind:'base-plans',args:{area,phase:ordinary.route.phase},input};
    }else proposal=prepareSupport(store,input);
    if(proposal?.bases)proposal={...proposal,bases:land.improveSurfacePatrols(store,{area,routeNodes,scheme:ordinary.scheme,bases:proposal.bases})};
    if(!proposal?.bases||adaptive&&proposal.bases.some(base=>base.targets?.some(id=>id&&!routeNodes.includes(id)))||
      !land.validatePlan(store,{area,scheme:ordinary.scheme,bases:proposal.bases}).valid)return ordinary;
  }
  dispatches.push(proposal);
  if(proposal){
    const active=base=>base.mode===1&&base.targets?.some(Boolean)&&!base.targetsLocked;
    const boss=goal.destination;
    const compare=assess===assessCombat?assessComparison:assess;
    const reading=compare({store,report:report(ordinary),option,landBases:proposal.bases,samples:64});
    const forward=land.prioritizeTargets(store,{area:ordinary.route.area,routeNodes:plans.orderedPathNodes(baseline.paths),
      scheme:ordinary.scheme,bases:proposal.bases,diagnostics:reading?.diagnostics});
    const routeNodes=new Set(plans.orderedPathNodes(baseline.paths));
    const risks=(reading?.diagnostics?.nodes||[]).filter(node=>node.id!==boss&&routeNodes.has(node.id)&&
      Number.isInteger(node.visits)&&node.visits>0&&Number.isInteger(node.severe)&&node.severe>0&&node.severe<=node.visits)
      .sort((a,b)=>b.severe-a.severe).slice(0,2);
    const presets=ordinary.route.area==='6-5'&&boss==='M'&&
      presetDispatches(option,baseline.paths,proposal.bases,risks,forward,reading?.diagnostics?.journeys?.samples);
    const options=presets||[proposal.bases.map(base=>active(base)?{...base,targets:[boss,boss]}:base)];
    if(!presets&&forward.changed)options.push(forward.bases,...(forward.alternatives||[]));
    if(!presets)for(const base of proposal.bases.filter(active))for(const risk of risks){
      // Concentrating both waves is a candidate, not a promise that this
      // squadron can attack the node; validation and simulation decide.
      options.push(proposal.bases.map(item=>item===base?{...item,targets:[risk.id,risk.id]}:item));
    }
    if(!presets&&risks.length===2){
      const order=plans.orderedPathNodes(baseline.paths),targets=risks.map(risk=>risk.id)
        .sort((a,b)=>order.indexOf(a)-order.indexOf(b));
      for(const base of proposal.bases.filter(active))
        options.push(proposal.bases.map(item=>item===base?{...item,targets}:item));
    }
    const seen=new Set([JSON.stringify(proposal.bases.map(b=>b.targets))]);
    for(let variant of options){
      variant=land.improveSurfacePatrols(store,{area:ordinary.route.area,routeNodes:plans.orderedPathNodes(baseline.paths),
        scheme:ordinary.scheme,bases:variant});
      const key=JSON.stringify(variant.map(b=>b.targets));
      if(seen.has(key)||!land.validatePlan(store,{area:ordinary.route.area,scheme:ordinary.scheme,bases:variant}).valid)continue;
      seen.add(key);dispatches.push({...proposal,bases:variant});
    }
    // Compare the existing squadron on the actual initial targets AND on a
    // concentrated Boss plan if one was generated. Otherwise a split-wave
    // seed could never fairly challenge the winning double-Boss dispatch.
    const concentrated=dispatches.find(dispatch=>dispatch!==proposal&&dispatch.bases.some(base=>
      base.targets?.length===2&&base.targets.every(id=>id===goal.destination)));
    const existingSeen=new Set();
    for(const seed of [proposal,concentrated].filter(Boolean))
      for(const variant of [seed.bases,...baseEconomy.existingDispatches(store,ordinary.route.area,seed.bases)]){
        const key=JSON.stringify(variant);if(existingSeen.has(key))continue;existingSeen.add(key);
        if(!land.validatePlan(store,{area:ordinary.route.area,scheme:ordinary.scheme,bases:variant}).valid)continue;
        if(variant!==seed.bases)dispatches.push({...seed,bases:variant,warnings:baseEconomy.warningsFor(variant,seed.warnings)});
        for(const fit of land.existingAircraftCandidates(store,{area:ordinary.route.area,
          routeNodes:plans.orderedPathNodes(baseline.paths),scheme:ordinary.scheme,bases:variant})){
          const fitKey=JSON.stringify(fit);if(existingSeen.has(fitKey))continue;existingSeen.add(fitKey);
          dispatches.push({...seed,bases:fit,warnings:baseEconomy.warningsFor(fit,seed.warnings)});
        }
      }
  }
  const strikeTargets=proposal&&!gauge&&!goal.code&&!adaptive&&goal.rank==='S'&&baseline.paths.length===1&&
    !bases.some(base=>base.targetsLocked||base.modeLocked||base.slots?.some(slot=>slot.locked))&&
    land.singleStrikeTargets(store,ordinary.route.area,plans.orderedPathNodes(baseline.paths),goal.destination,dispatches);
  const largeStrikeField=strikeTargets&&pilotBatches===8&&batches===32&&dispatches.length>12;
  if(largeStrikeField){
    dispatches=land.screenSingleSquadron(store,strikeTargets,dispatches);
    pilotBatches=4;
  }
  const capture=!!supportEntries&&combat&&!proposal;
  const plansByFit=new Map();
  function register({name,row}){
    const key=fitKey(row.scheme);
    if(plansByFit.has(key))return plansByFit.get(key);
    const basis=row===ordinary?baseline:routeBasis(row,option,goal.destination);
    if(row!==ordinary&&(!basis||JSON.stringify(basis.paths)!==JSON.stringify(baseline.paths)||
      !preservesRouting(ordinary,row,option,proposal?.bases)||
      proposal&&!land.validatePlan(store,{area:row.route.area,scheme:row.scheme,bases:proposal.bases}).valid))return null;
    if(basis.paths.length>1&&!basis.probabilities){
      const probabilities=bossEconomy.branchProbabilities(row.route,option,basis);
      if(compareEconomy||compareOrder)basis.economyProbabilities=probabilities;
      else basis.encounterProbabilities=probabilities;
    }
    const fittedReport=report(row);
    const variants=dispatches.filter(dispatch=>dispatch===proposal||row===ordinary||
      land.validatePlan(store,{area:row.route.area,scheme:row.scheme,bases:dispatch.bases}).valid);
    const plans=variants.map(dispatch=>({name,row,basis,report:fittedReport,dispatch,wins:0,arrivals:0,batches:0}));
    plansByFit.set(key,plans);return plans;
  }
  for(const candidate of candidates)register(candidate);
  const seeds=victorySeeds(Math.max(batches,dispatchReviewBatches));
  const cache=assess===assessCombat?victoryCache(store,option,goal,proposal,seeds,
    {batches,pilotBatches,dispatchReviewBatches,compareOrder,compareEconomy}):null;
  const transportField=new Set();
  function measured(plans){
    if(mode==='transport'){
      for(const plan of plans)transportField.add(plan);
      progress.normalizeTransport([...transportField]);
    }
    return plans;
  }
  function* measure(plans,until,stage){
    plans=[...new Set(plans)];
    if(Number.isFinite(remaining)){
      // A pilot cannot exhaust the full comparison. Keep the incumbent and
      // the top complete alternatives, even if a cached prefix saves time.
      const pilot=stage==='boss-pilot',reserve=pilot?Math.max(batches-until,Math.floor(remaining/2)):0;
      if(stage==='boss-final'&&original.batches<batches)plans=[original,...plans.filter(p=>p!==original)];
      plans=plans.filter(plan=>{
        const cost=until-plan.batches;
        if(remaining-cost<reserve)return false;
        remaining-=cost;return true;
      });
    }
    const inputs=[],items=[];
    for(const [index,plan] of plans.entries()){
      inputs.push({report:plan.report,basis:plan.basis,landBases:plan.dispatch?.bases,...(capture?{capture:true}:{})});
      if(cache&&plan.batches<until&&!plan.unmatched&&(!plan.incomplete||plan.combinedS)){
        plan.cacheKey=cache.key(plan,until);
        const saved=cache.table.lookup(plan.cacheKey);
        if(saved&&(!saved.combinedS||saved.combinedS===true&&goal.rank==='S'&&plan.basis.paths.length===1&&saved.encounters===null)&&
          saved.batches===until&&saved.wins>=0&&saved.wins<=saved.arrivals&&saved.arrivals<=64*until*plan.basis.probability+1e-8&&
          Number.isFinite(saved.wins)&&Number.isFinite(saved.arrivals)&&
          (!compareOrder||bossOrder.validSeries(saved,until,plan.basis.probability))&&
          (saved.encounters===null||encounters.summarize({...saved,basis:plan.basis,batches:until},goal.rank))){
          plan.batches=until;plan.wins=saved.wins;plan.arrivals=saved.arrivals;plan.encounters=saved.encounters;
          plan.progress=saved.progress;
          if(saved.combinedS){plan.combinedS=true;plan.incomplete=true;}
          if(compareOrder)plan.series=saved.series;
          continue;
        }
      }
      for(let i=plan.batches;i<until;i++)items.push([index,seeds[i]]);
    }
    if(!items.length)return measured(plans);
    onProgress?.({stage,completed:0,total:items.length});
    const batch={kind:stage,args:{area:ordinary.route.area,phase:ordinary.route.phase},items,inputs,goal,option};
    const readings=proposal&&assess===assessCombat&&inputs.length>1?
      yield* dispatchSamples(store,batch):yield batch;
    // Commit only complete, contiguous suffixes. A failed pilot can be
    // reintroduced by a sibling fit; never resume it after a missing seed.
    for(let start=0;start<items.length;){
      const plan=plans[items[start][0]],count=until-plan.batches;
      const suffix=Array.from({length:count},(_,i)=>readings?.[start+i]);start+=count;
      if(suffix.length!==count||suffix.some(r=>!Number.isFinite(r?.wins)||!Number.isFinite(r.arrivals)||
        r.wins<0||r.wins>r.arrivals||r.arrivals>64*plan.basis.probability+1e-8))continue;
      if(capture){
        // Keep the prefix immutable across cloned review trials. Cached
        // numerical prefixes can be absent here and are regenerated on demand.
        const entries=new Map(plan.entries);
        for(const [i,r] of suffix.entries())if(r.entries)entries.set(seeds[plan.batches+i],r.entries);
        plan.entries=entries;
      }
      const pool=encounters.extend(plan,suffix);
      plan.combinedS=(!plan.batches||plan.combinedS===true)&&readings.length===items.length&&suffix.every(v=>v.combinedS===true);
      // Optional encounter evidence can be absent for a whole route. If it
      // disappears mid-series, keep the ordinary score but don't persist it.
      if(readings.length!==items.length||!pool&&(plan.encounters||suffix.some(r=>r.encounters)))plan.incomplete=true;
      plan.encounters=pool;
      plan.progress=progress.extend(plan,suffix,mode);
      if(compareOrder)plan.series=(plan.series||[]).concat(suffix.map(r=>[r.wins,r.arrivals]));
      for(const reading of suffix){
        if(reading.unmatched)plan.unmatched=true;
        if(reading.incomplete)plan.incomplete=true;
        plan.wins+=reading.wins;plan.arrivals+=reading.arrivals;
      }
      plan.batches=until;
      if(cache&&!plan.unmatched&&(!plan.incomplete||plan.combinedS)&&(!pool||encounters.summarize(plan,goal.rank)))
        cache.table.put(plan.cacheKey,{combinedS:plan.combinedS,batches:until,wins:plan.wins,arrivals:plan.arrivals,encounters:pool,progress:plan.progress,
          ...(compareOrder?{series:plan.series}:{})});
    }
    return measured(plans.filter(p=>p.batches===until));
  }
  const ranked=progress.rank;
  const original=plansByFit.get(fitKey(ordinary.scheme))[0];
  // A single sortie squadron can have many near-identical equipment swaps.
  // Screen dispatches once, retaining every target pattern, the incumbent and
  // the strongest no-transfer option. Never prune from partial observations.
  let withheld=[],competitive;
  const deferred=[];
  if(proposal&&!adaptive&&!goal.code&&pilotBatches>0&&pilotBatches<batches&&
    dispatches.length>(strikeTargets?6:12)&&plansByFit.size>4&&land.mapFor(ordinary.route.area)?.maxSortieSquadrons===1){
    const field=plansByFit.get(fitKey(ordinary.scheme));
    const measured=yield* measure(field,pilotBatches,'boss-pilot');
    if(measured.length===field.length&&measured.every(p=>!p.incomplete&&!p.unmatched&&p.batches===pilotBatches)){
      const ordered=measured.slice().sort(ranked);
      const keep=new Set([proposal,...ordered.slice(0,strikeTargets?2:5).map(p=>p.dispatch)]);
      // A different set of ships still gets every target pattern. For extra
      // outfits on the same ships, defer distant alternatives until review.
      if(largeStrikeField)competitive=new Set(keep);
      const targets=new Set();
      let savedTransfer=false;
      for(const plan of ordered){
        const {dispatch}=plan;
        if(competitive&&progress.compare(plan.progress,ordered[0].progress,plan.wins,ordered[0].wins)<=.04*64*pilotBatches*baseline.probability)competitive.add(dispatch);
        const active=dispatch.bases.filter(b=>b.mode===1&&b.targets?.some(Boolean));
        const key=JSON.stringify(active.map(b=>b.targets));
        if(!targets.has(key)){targets.add(key);keep.add(dispatch);}
        if(!savedTransfer&&active.every(b=>b.slots.every(s=>!s.planned))){
          keep.add(dispatch);competitive?.add(dispatch);savedTransfer=true;
        }
      }
      withheld=field.filter(p=>!keep.has(p.dispatch));
      for(const [key,plans] of plansByFit)plansByFit.set(key,plans.filter(p=>keep.has(p.dispatch)));
      dispatches.splice(0,dispatches.length,...dispatches.filter(d=>keep.has(d)));
    }
  }
  let finalists=[],pilot=[];
  if(competitive){
    const seenHulls=new Set();
    for(const plans of plansByFit.values()){
      const hull=hullKey(plans[0].row.scheme);
      for(const p of plans){
        if(!seenHulls.has(hull)||competitive.has(p.dispatch))finalists.push(p);
        else deferred.push(p);
      }
      seenHulls.add(hull);
    }
  }else finalists=[...plansByFit.values()].flat();
  // Keep the original and the strongest challenger of each kind. A second
  // independent set of seeds resolves close outfits without repeating every
  // pilot simulation on every possible ship and every map.
  if(pilotBatches>0&&pilotBatches<batches&&plansByFit.size>4){
    // Large ordinary fields share 4 then 8 batches. Only the contenders
    // advance, always extending the same prefix to the full 32 batches.
    const staged=mode&&!proposal&&!adaptive&&pilotBatches===8&&batches===32&&finalists.length>=12;
    if(staged){
      const early=yield* measure(finalists,4,'boss-pilot');
      const budget=early.length===finalists.length&&bossScreen.screen(early,4,original);
      if(budget){
        // Preserve a representative of each tactic, including rare salvos.
        const roles=new Set();
        for(const p of early.slice().sort(ranked))if(!roles.has(p.name)){
          roles.add(p.name);budget.keep.add(p);
        }
        finalists=finalists.filter(p=>budget.keep.has(p));
      }
    }
    pilot=(yield* measure(finalists,pilotBatches,'boss-pilot')).sort(ranked);
    if(!pilot.includes(original))return ordinary;
    // Rank each outfit by its best dispatch, then give every surviving
    // dispatch for each shortlisted outfit the full set of identical seeds.
    const hulls=hullKey(ordinary.scheme),seen=new Set([original.row]);
    const challengers=pilot.filter(p=>{
      if(seen.has(p.row))return false;
      seen.add(p.row);return true;
    });
    const same=challengers.find(p=>hullKey(p.row.scheme)===hulls);
    const other=challengers.find(p=>hullKey(p.row.scheme)!==hulls);
    // A route-specific escort refit must get a full matched comparison even
    // when a short pilot favors an unrelated single-slot or hull change.
    const escortRows=new Set(candidates.filter(c=>c.name==='route-escort')
      .map(c=>plansByFit.get(fitKey(c.row.scheme))?.[0].row));
    const escort=pilot.find(p=>escortRows.has(p.row));
    const balancedRows=new Set(candidates.filter(c=>c.name==='ground-surface-balance')
      .map(c=>plansByFit.get(fitKey(c.row.scheme))?.[0].row));
    const balanced=pilot.find(p=>balancedRows.has(p.row));
    const balloonRows=new Set(candidates.filter(c=>c.name==='balloon')
      .map(c=>plansByFit.get(fitKey(c.row.scheme))?.[0].row));
    const balloon=pilot.find(p=>balloonRows.has(p.row));
    // A weak pilot on the original hulls must not eliminate every way to
    // clear the Boss submarine. Keep the strongest observed plan too.
    const mixedRows=new Set(candidates.filter(c=>['boss-asw','boss-asw-cover','armored-asw'].includes(c.name))
      .map(c=>plansByFit.get(fitKey(c.row.scheme))?.[0].row));
    const mixed=pilot.find(p=>p.row!==ordinary&&mixedRows.has(p.row));
    const armoredRows=new Set(candidates.filter(c=>c.name==='search-armored'||c.name==='armored-asw')
      .map(c=>plansByFit.get(fitKey(c.row.scheme))?.[0].row));
    const armored=pilot.find(p=>armoredRows.has(p.row));
    const selected=new Set([original,balanced,escort,mixed,challengers[0],armored,same,other,...challengers].filter(Boolean).map(p=>p.row));
    const rows=new Set([...selected].slice(0,4));
    if(balloon)rows.add(balloon.row);
    const pt=pilot.find(p=>p.name==='pt');
    if(pt)rows.add(pt.row);
    // Rare kills are easy to miss during the short pilot. Keep one full
    // paired comparison for the best night package and the salvo itself.
    const salvo=pilot.find(p=>p.name==='armor-salvo'||p.name==='search-salvo');
    const night=pilot.find(p=>p.name==='salvo-ci')||pilot.find(p=>p.name==='night-ci');
    if(salvo)rows.add(salvo.row);
    if(night)rows.add(night.row);
    const support=pilot.find(p=>p.name==='night-support'||p.name==='salvo-radar');
    if(support)rows.add(support.row);
    const mixedDefense=pilot.find(p=>p.name==='aaci-hybrid'||p.name==='aaci-double');
    if(mixedDefense)rows.add(mixedDefense.row);
    const defense=pilot.find(p=>p.name==='search-aa');
    if(defense)rows.add(defense.row);
    const nightLeader=bossScreen.nightReserve(pilot);
    if(nightLeader)rows.add(nightLeader.row);
    const budget=staged&&pilot.length===finalists.length&&bossScreen.screen(pilot,pilotBatches,original);
    if(budget){
      for(const p of budget.leaders)rows.add(p.row);
      // Keep dedicated escort and installation comparisons. Slot siblings
      // below also receive full matched trials, even if screened out here.
      for(const p of [balanced,escort,mixed,balloon,pt,defense,nightLeader])if(p)budget.keep.add(p);
    }
    finalists=pilot.filter(p=>rows.has(p.row)&&(!budget||budget.keep.has(p)));
  }
  // Expand just one shortlisted outfit. Each sibling uses the same snapshot,
  // dispatch and batch seeds, even if the pilot would have eliminated it.
  const comparisonCandidates=candidates.slice();
  if(slotGroups){
    const tried=new Set(),shortlist=new Set(finalists);
    // Build the existing slot comparison on the original escort equipment
    // first. Its route-refitted siblings can then be compared one change at a time.
    const anchors=finalists.filter(p=>p.name!=='route-escort').concat(finalists.filter(p=>p.name==='route-escort'));
    findGroup: for(const anchor of anchors){
      if(tried.has(anchor.row))continue;
      tried.add(anchor.row);
      for(const group of slotGroups(anchor)){
        const siblings=group.map(candidate=>{
          const known=plansByFit.has(fitKey(candidate.row.scheme)),plans=register(candidate);
          if(!known&&plans)comparisonCandidates.push(candidate);
          return plans;
        });
        if(siblings.some(plans=>!plans?.some(p=>p.dispatch===anchor.dispatch)))continue;
        for(const plans of siblings)for(const plan of plans)shortlist.add(plan);
        break findGroup;
      }
    }
    finalists=[...shortlist];
  }
  // Compare only identical hulls and loadouts on the same pilot seeds.
  // Retain every shortlisted fit and close dispatch. Unmeasured siblings
  // still get their full trial. Restore deferred plans on the winning fit.
  if(strikeTargets&&pilot.length&&pilot.every(p=>!p.incomplete&&!p.unmatched&&p.batches===pilotBatches)){
    const leaders=new Map();
    for(const plan of pilot)if(!leaders.has(plan.row))leaders.set(plan.row,plan);
    finalists=finalists.filter(plan=>{
      const lead=leaders.get(plan.row);
      if(plan===original||!lead||plan.batches!==pilotBatches||
        progress.compare(plan.progress,lead.progress,plan.wins,lead.wins)<=.025*64*pilotBatches)return true;
      deferred.push(plan);return false;
    });
  }
  const completed=yield* measure(finalists,batches,'boss-final');
  if(!completed.includes(original))return ordinary;
  let best=selectCombatFit(store,completed.slice().sort(ranked),original);
  // Compare the winning fleet with observation-aircraft alternatives on the
  // same dispatch and all the same seeds. One ship at a time bounds the work
  // and allows a later ship to use the winning prior allocation.
  if(aircraftGroups){
    const visited=new Set();
    for(let n=0;n<6;n++){
      const group=aircraftGroups(best,visited).find(g=>!visited.has(g.shipId));
      if(!group)break;
      visited.add(group.shipId);
      const trials=[];
      for(const candidate of group.candidates){
        const known=plansByFit.has(fitKey(candidate.row.scheme)),plans=register(candidate);
        if(!known&&plans)comparisonCandidates.push(candidate);
        const plan=plans?.find(p=>p.dispatch===best.dispatch);
        if(plan&&plan!==best)trials.push(plan);
      }
      const measured=yield* measure(trials,batches,'boss-aircraft');
      for(const plan of measured)if(!completed.includes(plan))completed.push(plan);
      best=selectCombatFit(store,[best,...measured].sort(ranked),best);
    }
  }
  // Challenge the *fitted* winner on its own dispatch. Keep the pilot on
  // the same seed prefix, then complete one challenger per distinct role.
  if(continuity&&batches>=16&&batches<=64&&!best.unmatched){
    const roles=new Map();
    for(const candidate of continuity(best)){
      const key=fitKey(candidate.row.scheme),known=plansByFit.has(key),plans=register(candidate);
      if(!known&&plans)comparisonCandidates.push(candidate);
      const plan=plans?.find(p=>p.dispatch===best.dispatch);
      if(!plan||plan===best||plan.unmatched||completed.includes(plan))continue;
      roles.set(plan,candidate.name);
    }
    const trials=[...roles.keys()],screen=pilotBatches||8;
    yield* measure(trials.filter(p=>p.batches<screen),screen,'boss-pilot');
    const distinct=new Map();
    for(const p of trials.filter(p=>p.batches===screen&&!p.unmatched).sort(ranked)){
      const role=roles.get(p);
      if(!distinct.has(role))distinct.set(role,p);
    }
    const selected=new Set([distinct.get('armored-carrier'),...distinct.values()].filter(Boolean));
    const reviewed=yield* measure([...selected].slice(0,3),batches,'boss-final');
    for(const p of reviewed)if(!p.unmatched)completed.push(p);
    best=selectCombatFit(store,[best,...reviewed.filter(p=>!p.unmatched)].sort(ranked),best);
  }
  // A deck or gun refit must prove its value on the same seed prefix and
  // dispatch. On kill gauges let the score weigh arrival against finishing.
  function* challenge(fits,stage){
    const trials=fits.map(registerExtra).filter(p=>p&&p!==best&&p.batches<=best.batches&&bossOrder.comparable(best,p));
    if(!trials.length)return;
    const measured=yield* measure(trials,best.batches,stage);
    const valid=measured.filter(p=>!p.incomplete&&!p.unmatched&&(gauge||p.arrivals>=best.arrivals));
    for(const plan of valid)if(!completed.includes(plan))completed.push(plan);
    best=selectCombatFit(store,[best,...valid].sort(ranked),best);
  }
  if(clearedFits&&best.basis.paths.length===1&&!best.incomplete&&!best.unmatched)
    yield* challenge(clearedFits(best.row),'boss-aircraft');
  // Compare against the complete field once, not after every aircraft swap.
  // Keep the incumbent role guard and never stack an economic concession on
  // top of an encounter-based one.
  // Restore the entire dispatch field on the winning fit, reusing the
  // incumbent's pilot prefix only when the ship equipment really matches.
  if(withheld.length||deferred.some(p=>p.row===best.row)){
    const {row,name,basis,report}=best;
    const trials=deferred.filter(p=>p.row===row&&!completed.includes(p));
    for(const pilotPlan of withheld){
      const {dispatch}=pilotPlan;
      dispatches.push(dispatch);
      if(row===ordinary)trials.push(pilotPlan);
      else if(land.validatePlan(store,{area:row.route.area,scheme:row.scheme,bases:dispatch.bases}).valid)
        trials.push({name,row,basis,report,dispatch,wins:0,arrivals:0,batches:0});
    }
    let review=trials;
    if(competitive&&compareOrder&&trials.length>12){
      yield* measure(trials.filter(p=>p.batches<pilotBatches),pilotBatches,'boss-pilot');
      review=squadronFinalists(best,trials,pilotBatches);
    }
    const reviewed=yield* measure(review,batches,'boss-final');
    const valid=reviewed.filter(p=>!p.unmatched&&!p.incomplete);
    completed.push(...valid);
    const registered=plansByFit.get(fitKey(row.scheme));
    for(const plan of valid)if(!registered.includes(plan))registered.push(plan);
    best=selectCombatFit(store,[best,...valid].sort(ranked),best);
  }
  const combatBest=best;
  if(!gauge)best=encounters.choose(combatBest,completed.slice().sort(ranked),goal.rank);
  let preferred=best!==combatBest;
  // Extend only a close pair on the winning fleet, using the same seed prefix.
  // At low win rates a flat two-point band can admit even a zero-win plan.
  if(dispatches.length>1&&successes(best)>0&&batches>=32&&dispatchReviewBatches>batches){
    const margin=Math.min(64*batches*.02,successes(best)*.2);
    const close=[best,...completed.filter(p=>p!==best&&p.row===best.row&&p.dispatch&&
      progress.compare(p.progress,best.progress,p.wins,best.wins)<=margin).sort(ranked).slice(0,1)];
    if(close.length>1){
      // A failed or interrupted review must not leave partial counts mixed
      // with the initial equal-sized comparison.
      const trials=close.map(plan=>({...plan}));
      const reviewed=yield* measure(trials,dispatchReviewBatches,'boss-dispatch');
      if(reviewed.length===trials.length){
        for(let i=0;i<close.length;i++)Object.assign(close[i],trials[i]);
        close.sort(ranked);
        best=gauge?close[0]:encounters.choose(close[0],close,goal.rank);
        preferred=best!==close[0]||best.row!==combatBest.row;
      }
    }
  }
  function registerExtra(candidate){
    const known=plansByFit.has(fitKey(candidate.row.scheme)),plans=register(candidate);
    if(!known&&plans)comparisonCandidates.push(candidate);
    return plans?.find(p=>p.dispatch===best.dispatch);
  }
  const comparableWinner=plan=>!plan.unmatched&&successes(plan)>0&&
    (plan.basis.paths.length===1||!!plan.basis.probabilities||!!plan.basis.economyProbabilities);
  // Do not spend another margin after the role or encounter guard has already
  // kept a lower-scoring plan. A longer dispatch review has its own sample set.
  if(!gauge&&surfaceCover&&!preferred&&comparableWinner(best)&&!best.incomplete&&
    !completed.some(p=>p.batches===best.batches&&p.wins>best.wins)){
    const {coverCandidates,preferCover}=require('./loadout/surface_cover');
    const settings={...surfaceCover,option,bases:best.dispatch?.bases};
    const fits=coverCandidates(store,best.row,settings,goal.destination);
    // The air-first search may have overloaded its cruisers with fighters.
    // Give that fleet one balanced challenger before discarding its escorts.
    if(original!==best&&original.row.scores?.airGoalTier===3&&hullKey(original.row.scheme)!==hullKey(best.row.scheme)&&
      bossOrder.comparable(best,original)&&original.row.route.airControl?.fleetAirPower?.slots?.some(s=>s.aircraftType===45)){
      const balanced=coverCandidates(store,original.row,settings,goal.destination).find(c=>c.row.scores.airGoalTier<3);
      if(balanced)fits.push(balanced);
    }
    const trials=fits.map(registerExtra).filter(p=>p&&p!==best&&bossOrder.comparable(best,p));
    if(trials.length){
      const measured=yield* measure(trials,best.batches,'boss-aircraft');
      for(const plan of measured)if(!completed.includes(plan))completed.push(plan);
      best=preferCover(best,measured,goal.destination);
      preferred=best.wins<Math.max(...completed.filter(p=>p.batches===best.batches).map(p=>p.wins));
    }
  }
  if(gunFits&&comparableWinner(best)&&!best.incomplete)yield* challenge(gunFits(best),'boss-final');
  if(escortFits&&combat&&!preferred&&!proposal&&comparableWinner(best)&&!best.incomplete)
    yield* challenge(escortFits(best.row),'boss-final');
  if(compareOrder&&!preferred&&comparableWinner(best)){
    const field=completed.filter(p=>p.batches===best.batches).sort(ranked);
    if(field[0]===best)best=bossOrder.safer(store,option,best,field,goal.rank);
    preferred=best!==field[0];
  }
  if(!preferred&&(compareEconomy||adaptive&&combat&&economyFits&&bossEconomy.comfortable(best))){
    const anchor=best;
    best=yield* bossEconomy.compare(store,option,best,{economyFits,register:registerExtra,completed,pilot,measure});
    preferred=best!==anchor;
  }
  // Optimize the actual departing outfit, including reserved, equipped and
  // economic winners. No second hull search or cross-product of dispatches.
  if(compareOrder&&comparableWinner(best)){
    const priorities=new Map();
    for(const candidate of orderFits(best).slice(0,2)){
      if(!(candidate.priority>0)||!bossOrder.sameFit(best.row,candidate.row)||
        !preservesRouting(best.row,candidate.row,option,best.dispatch?.bases))continue;
      const plan=registerExtra(candidate);
      if(plan&&plan!==best&&bossOrder.comparable(best,plan))priorities.set(plan,candidate.priority);
    }
    const trials=yield* measure([...priorities.keys()],best.batches,'boss-final');
    for(const plan of trials)if(!plan.unmatched&&!completed.includes(plan))completed.push(plan);
    best=bossOrder.choose(best,trials,priorities,goal.rank,preferred);
  }
  // Kill gauges may have zero S victories. Keep the winning dispatch and
  // compare up to two hulls, two single-ship refits and two fleet orders.
  // Do not trade away an earlier safety decision or compare unequal samples.
  if(armorFits&&!preferred&&best.progress&&!best.incomplete&&!best.unmatched&&best.batches>=16&&
    best.batches<=64&&(best.basis.paths.length===1||best.basis.probabilities||best.basis.economyProbabilities)){
    for(const stage of (gauge?['hulls','guns','order']:['hulls','order'])){
      const field=new Set();
      for(const candidate of armorFits(best,stage).slice(0,2)){
        const plan=registerExtra(candidate);
        if(plan&&plan!==best&&plan.batches<=best.batches&&bossOrder.comparable(best,plan))field.add(plan);
      }
      if(!field.size)continue;
      const measured=yield* measure([...field],best.batches,'boss-final');
      const valid=measured.filter(p=>p.progress&&!p.incomplete&&!p.unmatched);
      for(const plan of valid)if(!completed.includes(plan))completed.push(plan);
      const better=valid.filter(p=>ranked(p,best)<0&&(gauge||p.arrivals>=best.arrivals)).sort(ranked);
      if(better.length)best=gauge?better[0]:encounters.choose(better[0],[...better,best],goal.rank);
    }
  }
  // Test the real trade on the winning fleet and dispatch. Changing course
  // also changes enemy fire, en-route survival and the opportunity cost of a slot.
  if(saiunFits&&combat&&!best.incomplete&&!best.unmatched&&
    require('./loadout/saiun').worthTrial(best.progress?.engagements)){
    const trials=saiunFits(best).map(registerExtra).filter(p=>p&&p!==best&&
      p.batches<=best.batches&&bossOrder.comparable(best,p));
    if(trials.length){
      const measured=yield* measure(trials,best.batches,'boss-aircraft');
      for(const p of measured)if(!completed.includes(p))completed.push(p);
      const improved=measured.filter(p=>!p.incomplete&&!p.unmatched&&p.progress&&
        (!best.progress.cost||p.progress.cost)&&successes(p)*best.arrivals>successes(best)*p.arrivals&&
        progress.value(p.progress,p.wins)>progress.value(best.progress,best.wins));
      if(improved.length)best=improved.sort(ranked)[0];
    }
  }
  // Spend no more than the same small combat margin once. Compare only the
  // same fleet, route and completed matched samples; preserve all prior
  // safety/role decisions and prefer lower known setup cost, then operations.
  if(!preferred&&best.dispatch&&!best.incomplete&&!best.unmatched&&best.batches>0&&successes(best)>0){
    const reference=best,rate=plan=>successes(plan)/(64*plan.batches),arrival=plan=>plan.arrivals/(64*plan.batches);
    for(const plan of completed){
      if(plan===reference||plan.row!==reference.row||!plan.dispatch||plan.incomplete||plan.unmatched||
        plan.batches!==reference.batches||!baseEconomy.closeRates(rate(reference),rate(plan))||
        !baseEconomy.closeRates(arrival(reference),arrival(plan)))continue;
      if(progress.compare(plan.progress,best.progress,plan.wins,best.wins)<=0&&
        baseEconomy.cheaper(store,ordinary.route.area,plan.dispatch.bases,best.dispatch.bases))best=plan;
    }
  }
  // Tiny score leads are common against very tough flagships. Reuse the
  // existing prefix and extend at most three matched outfits on a single path.
  if(gauge&&baseline.paths.length===1&&batches>=32&&dispatchReviewBatches>batches&&
    best.batches===batches&&best.progress&&!best.incomplete&&!best.unmatched){
    const close=completed.filter(p=>p.batches===batches&&p.progress&&!p.incomplete&&!p.unmatched&&
      Math.abs(progress.compare(p.progress,best.progress,p.wins,best.wins))<=2).sort(ranked);
    const night=close.find(p=>p.name==='salvo-ci'||p.name==='night-ci'||p.name==='night-support'||p.name==='salvo-radar');
    const finisher=close.find(p=>['luck-ci','native-night','escort-ci','finisher-late','finisher-early'].includes(p.name));
    if((night||finisher)&&close.length>1){
      const field=[...new Set([best,finisher,night,...close].filter(Boolean))].slice(0,3);
      const trials=field.map(p=>({...p}));
      const reviewed=yield* measure(trials,dispatchReviewBatches,'boss-final');
      if(reviewed.length===trials.length&&reviewed.every(p=>p.progress&&!p.unmatched&&!p.incomplete)){
        field.forEach((p,i)=>Object.assign(p,trials[i]));
        best=field.sort(ranked)[0];
      }
    }
  }
  // Revisit the actual winner, including the equipped fleet. Keep its
  // dispatch, route and sample prefix, and reject a loss of route stability.
  if(nightFits&&!best.incomplete&&!best.unmatched&&(best.row.profile?.counts?.night?.maximum||
    combat&&best.arrivals>successes(best)&&require('./loadout/night_equipment').bossPursuit(best.row.profile,goal.destination)))
    yield* challenge(nightFits(best),'boss-final');
  // Challenge weak automatic plans before considering a full adaptive pass.
  if(roleFits&&combat&&!proposal&&baseline.paths.length===1&&best.progress&&
    !best.unmatched&&!best.incomplete&&successes(best)<best.arrivals*.5)
    yield* challenge(roleFits(best.row),'boss-final');
  function summarize(p,name){
    const encounterRisk=encounters.summarize(p,goal.rank);
    return {name,...(p.progress?{progress:progress.rates(p)}:{}),winRate:p.wins/(64*p.batches),arrivalRate:p.arrivals/(64*p.batches),
      samples:64*p.batches*p.basis.paths.length,...(p.basis.paths.length===1&&p.basis.probability===1?{wins:p.wins,arrivals:p.arrivals}:{}),
      hulls:p.row.scheme.ships.map(s=>s.id),...(dispatches.length>1?{targets:p.dispatch.bases.map(base=>base.targets)}:{}),
      ...(encounterRisk?{encounterRisk}:{})};
  }
  const comparisons=[];
  for(const {name,row} of comparisonCandidates){
    for(const plan of plansByFit.get(fitKey(row.scheme))||[])
      if(completed.includes(plan))comparisons.push({...summarize(plan,name),ships:plan.row.scheme.ships});
  }
  const {encounterRisk:previousRisk,...objectiveFields}=goal;
  const result=p=>{
    const questPlan={...objectiveFields,...summarize(p,p.name),proposal:p.dispatch,comparisons};
    // Exact plan identity excludes subsequent outfitting or defense changes.
    // Only numerical scores are published or written to the disk cache.
    if(p.entries?.size)supportEntries.set(questPlan,p.entries);
    return {...p.row,questPlan};
  };
  // Keep only verified, fully measured fits. The coordinator owns them
  // until the preset and adaptive searches have both finished.
  if(retainFinalists&&combat&&!proposal)
    retainFinalists(completed.filter(p=>p!==best&&p.batches>=batches&&p.progress&&!p.incomplete&&!p.unmatched).map(result));
  return result(best);
}

const stages=['boss-pilot','boss-final','boss-aircraft','boss-dispatch'];
// Each route keeps its own shortlist, counters and matched seeds. Advance all
// routes at the same stage before scheduling a more expensive dependent pass.
function* finishRoutes(steps){
  const states=steps.map(generator=>({generator,step:generator.next()}));
  const support=states.filter(s=>!s.step.done&&s.step.value.kind==='base-plans');
  if(support.length){
    const proposals=yield {kind:'base-plans',args:support[0].step.value.args,items:support.map(s=>s.step.value.input)};
    for(const [i,state] of support.entries())state.step=state.generator.next(proposals[i]);
  }
  while(states.some(s=>!s.step.done)){
    const kind=stages.find(stage=>states.some(s=>!s.step.done&&s.step.value.kind===stage));
    if(!kind)throw Error('未知的路线模拟阶段');
    const ready=states.filter(s=>!s.step.done&&s.step.value.kind===kind);
    const items=[],inputs=[];
    for(const state of ready){
      const batch=state.step.value,offset=inputs.length;
      state.start=items.length;
      for(const input of batch.inputs)inputs.push({...input,option:input.option??batch.option,goal:input.goal??batch.goal});
      for(const [index,seed] of batch.items)items.push([index+offset,seed]);
    }
    const readings=yield {kind,args:ready[0].step.value.args,items,inputs};
    for(const state of ready){
      const results=readings.slice(state.start,state.start+state.step.value.items.length);
      state.step=state.generator.next(results);
    }
  }
  return states.map(s=>s.step.value);
}

function runVictoryBatch(store,{kind,items,inputs,goal,option},assess,onProgress){
  const interval=Math.max(1,Math.ceil(items.length/100));
  const results=[];
  let prefix,previous,shared;
  for(let start=0;start<items.length;){
    const index=items[start][0],input=inputs[index],seeds=[];
    // Keep work bounded even for a serial 512-batch dispatch review.
    while(start<items.length&&items[start][0]===index&&seeds.length<64)seeds.push(items[start++][1]);
    // A worker chunk may compare several allocations for the same inspected
    // fleet. Never carry per-sample data across jobs or long serial reviews.
    if(input.report!==previous){
      shared=inputs[items[start]?.[0]]?.report===input.report?{}:undefined;
      prefix=items.length<=64&&shared?new Map():undefined;
      previous=input.report;
    }
    const selected=require('../domain/combat/sortie_goal').forGoal(input.option??option,input.goal??goal);
    const request={store,report:input.report,option:selected,landBases:input.landBases,...victorySettings};
    const capture=input.capture?new Map():undefined;
    const readings=assess?seeds.map(seed=>assess({...request,seed,bossSupport:!!input.pairedSupport,routeSupport:!!input.routeSupport})):assessVictorySeeds(request,seeds,
      {prefix,shared,collectHitSources:false,pairedSupport:input.pairedSupport,routeSupport:input.routeSupport,capture,reuse:input.reuse});
    for(const [i,reading] of readings.entries()){
      const outcome=sampleOutcome(reading?.diagnostics,input.basis,input.goal??goal);
      if(outcome&&capture?.has(seeds[i]))outcome.entries=capture.get(seeds[i]);
      // A timed-out refinement may still have usable fallback diagnostics.
      // Carry this distinction through the worker boundary, not into the cache.
      if(outcome&&(reading.refinementTimedOut||reading.status&&reading.status!=='estimated')){outcome.incomplete=true;outcome.combinedS=false;outcome.modelWeights=false;}
      results.push(outcome);
      if(onProgress&&(results.length%interval===0||results.length===items.length))
        onProgress({stage:kind,completed:results.length,total:items.length});
    }
  }
  return results;
}

function choosePlan(store,option,candidates,bases,goal,settings={}){
  const steps=choosePlanSteps(store,option,candidates,bases,goal,settings);
  let step=steps.next();
  while(!step.done)step=steps.next(runVictoryBatch(store,step.value,settings.assess,settings.onProgress));
  return step.value;
}

module.exports={objective,fitKey,strongestSalvo,reserveFits,fleetFits,prepareSupport,routeBasis,sampleOutcome,victorySeeds,chooseAdaptiveSteps,choosePlan,choosePlanSteps,runVictoryBatch,finishRoutes,stages};
