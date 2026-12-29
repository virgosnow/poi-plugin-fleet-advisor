'use strict';
const routeData=require('../shared/route_data');
// Bounded, requirement-aware seed generation. The final evaluator remains
// authoritative: approximate partial scores must never approve a fleet.
const {resolveQuestCodes}=require('../domain/quests/quest_requirements');
const {createFleetRequirementEvaluator,createFleetRequirementPrecheck,familyIndex}=require('../domain/quests/fleet_requirements');
const {num,shipFamilyKey,hasDuplicateShipFamily}=require('./context');
const {SHIP_GROUPS}=require('../domain/routes/normal_routes');
const {specialAttackCores}=require('../domain/combat/special_attacks');

// These are diversity hints only. Exact route and equipment checks still run
// after fitting; a negative or unknown rule must not eliminate any candidate.
function routeCoverageAnchors(area,routes,phase,namedPrefixes=new Set(),escortCounts){
  if(!area||!routes?.length)return [];
  const map=routeData.getRoute(area),seen=new Set(),anchors=[];
  const add=(types=[],prefixes=[],minimum=1,flagship=false)=>{
    const sortedTypes=[...new Set(types.map(Number))].sort((a,b)=>a-b),names=[...new Set(prefixes)].sort();
    if(!sortedTypes.length&&!names.length)return;
    const count=Math.max(1,Math.min(6,Number(minimum)||1)),key=JSON.stringify([sortedTypes,names,count,flagship]);
    if(seen.has(key))return;seen.add(key);
    names.forEach(name=>namedPrefixes.add(name));
    const match=row=>sortedTypes.includes(row.stype)||names.some(name=>row.name.startsWith(name));
    if(!flagship)escortCounts?.push({match,count});
    anchors.push(rows=>{
      if(flagship)return !!rows[0]&&match(rows[0]);
      let need=Math.min(count,rows.length);
      for(const row of rows)if(match(row)&&--need===0)return true;
      return false;
    });
  };
  const scan=value=>{
    if(!value||typeof value!=='object'||value.not)return;
    const count=value.count;
    if(count&&(Number(count.min)>0||Number(count.exact)>0))add([...(count.stypes||[]),...(count.groups||[]).flatMap(g=>SHIP_GROUPS[g]||[])],count.prefixes||[],count.min??count.exact);
    if(value.shipName?.prefixes)add([],value.shipName.prefixes);
    if(value.flagshipName?.prefixes)add([],value.flagshipName.prefixes,1,true);
    if(value.flagshipStype)add(value.flagshipStype,[],1,true);
    if(value.allStypes)add(value.allStypes);
    // A pair such as Haguro and Kamikaze need not be the best individual
    // representative of either name. Keep the conjunction as a hint too.
    const together=value.all?.map(rule=>rule.shipName?.prefixes).filter(Boolean);
    if(together?.length>1){
      const key=JSON.stringify(together);
      if(!seen.has(key)){
        seen.add(key);
        anchors.push(rows=>together.every(names=>rows.some(row=>names.some(name=>row.name.startsWith(name)))));
      }
    }
    for(const key of ['all','any'])if(Array.isArray(value[key]))value[key].forEach(scan);
  };
  const paths=require('../domain/routes/route_plans').optionPaths;
  for(const option of routes){
    scan(option.fleetRequirement);
    for(const nodes of paths(option)){
      let from='start';
      for(const to of nodes){
        const rules=map.machineRules?.[`${from}#${phase||option.phase}`]??map.machineRules?.[from]??[];
        for(const rule of rules)if(rule.to===to||rule.assumedTo===to||(rule.choices||[]).some(choice=>choice.to===to))scan(rule.when);
        from=to;
      }
    }
  }
  return anchors;
}

function questRequirements(codes=[]){return codes.length?resolveQuestCodes(codes):[];}
function createQuestChecker(store,quests){
  if(!quests.length)return ()=>true;
  const evaluate=createFleetRequirementEvaluator(store);
  return scheme=>quests.every(quest=>evaluate(quest.fleet,scheme.ships,scheme.fleet).status==='met');
}
function createQuestPrecheck(store,quests){
  if(!quests.length)return ()=>true;
  const evaluate=createFleetRequirementPrecheck(store);
  // Unknown can become valid after fitting. Only definite failures may be
  // pruned; the full post-fitting checker remains authoritative.
  return scheme=>quests.every(quest=>evaluate(quest.fleet,scheme.ships,scheme.fleet)!=='unmet');
}
function satisfiesQuests(store,scheme,quests){return createQuestChecker(store,quests)(scheme);}
// Positions with the same membership in every rule are interchangeable for
// the static check. For seed identity the flagship is always distinguished.
function positionGroups(positions){
  const masks=Array.from({length:6},(_,i)=>positions.map(p=>Number(p.includes(i+1))).join(''));
  return masks.map(mask=>masks.indexOf(mask));
}
// Cache the domain's distinct-role/alternative check by the multiset of
// selector readings in each position group. Family conflicts depend on the
// actual hulls, so check these separately before sharing a result.
function staticSeedCheck(store,ctx,quests,readings,positions,evaluate){
  const groups=positionGroups(positions),classes=new Map(),profiles=new Map(),checks=new Map();
  const family=quests.some(q=>q.fleet.uniqueShipFamilies)&&familyIndex(store.const.$ships);
  const families=new Map();
  for(const row of ctx.roster){
    const signature=readings.get(row.id).join(',');
    if(!classes.has(signature))classes.set(signature,classes.size);
    profiles.set(row.id,classes.get(signature));
    if(family)families.set(row.id,family(Number(row.ship.api_ship_id)));
  }
  return rows=>{
    const keys=[];
    for(let i=0;i<rows.length;i++){
      const id=rows[i].id;
      if(family)for(let j=0;j<i;j++)if(families.get(id)===families.get(rows[j].id))return false;
      keys.push(profiles.get(id)*6+groups[i]);
    }
    const key=keys.sort().join(',');
    if(!checks.has(key))checks.set(key,quests.every(q=>evaluate(q.fleet,rows,ctx.fleet)!=='unmet'));
    return checks.get(key);
  };
}
const SEEDS_PER_SIZE=24;
function normalSeedSelection(ctx,positions,named,possible,branches,questCores){
  const slots=positionGroups([[1],...positions]),roles=new Map(),seen=new Set();
  const distinctSlots=slots.map((group,i)=>slots.indexOf(group)===i&&slots.lastIndexOf(group)===i);
  // Distinguish a real special-attack core from an arbitrary escort order.
  const cores=new Map();
  for(const core of specialAttackCores(ctx.roster).sort((a,b)=>b.length-a.length)){
    const flag=core[0].id;
    if(!cores.has(flag))cores.set(flag,[]);
    cores.get(flag).push(core);
  }
  for(const {id,ship,master} of ctx.roster){
    roles.set(id,[Number(named.has(id)),Number(master.api_soku>=10),
      (master.api_maxeq||[]).reduce((sum,n)=>sum+Math.sqrt(n||0),0),
      num(ship.api_taisen),num(ship.api_raisou),num(ship.api_karyoku)]);
  }
  return (next,coverage,result)=>{
    const eligible=[],leaders=[],values=[],local=new Set();
    for(const item of next){
      const {rows}=item;
      if(!item.complete||!possible(rows))continue;
      const core=cores.get(rows[0].id)?.find(group=>group.every((row,i)=>rows[i]?.id===row.id));
      const key=rows.map((row,i)=>`${slots[i]}:${row.id}`).sort().join(',')+'|'+(core?.map(row=>row.id).join(',')||'');
      if(seen.has(key)||local.has(key))continue;
      item.identity=key;local.add(key);eligible.push(item);
      // Compare cheap hull potential, never equipment fits, inside the beam.
      const totals=roles.get(rows[0].id).slice();
      for(let i=1;i<rows.length;i++){
        const role=roles.get(rows[i].id);
        for(let j=0;j<role.length;j++)totals[j]+=role[j];
      }
      totals.push(core?.length||0);
      for(let j=0;j<totals.length;j++)if(totals[j]>(values[j]||0)){
        values[j]=totals[j];leaders[j]=item;
      }
    }
    if(!eligible.length)return;
    // Keep the top distinct hull sets, then the best in each role, meaningful
    // position and type mix. Fill unused places in the original ranked order.
    const selected=new Set();
    const take=(key,until=SEEDS_PER_SIZE)=>{
      const used=new Set([...selected].map(item=>key(item.rows)));
      for(const item of eligible){
        if(selected.size>=until)break;
        const value=key(item.rows);if(used.has(value))continue;
        used.add(value);selected.add(item);
      }
    };
    const hulls=rows=>rows.map(row=>row.id).sort().join(',');
    take(hulls,4);
    // Keep a complete representative of each alternative even when all
    // stronger fleets share the same hull types or task companions.
    for(const branch of branches){
      const item=eligible.find(item=>branch.score(item.rows)>=branch.weight*100);
      if(!item)continue;
      selected.add(item);
      if(questCores&&item.rows.length<6&&!questCores.has(branch))questCores.set(branch,item.rows);
    }
    for(const item of leaders)if(item)selected.add(item);
    take(rows=>rows[0].id,selected.size+3);
    if(distinctSlots.slice(1).some(Boolean))take(rows=>rows.filter((_,i)=>distinctSlots[i]).map(row=>row.id).join(','),selected.size+3);
    take(rows=>rows.map(row=>row.stype).sort().join(','));
    take(hulls);
    for(const item of eligible){if(selected.size>=SEEDS_PER_SIZE)break;selected.add(item);}
    for(const item of coverage)if(item.identity)selected.add(item);
    for(const item of eligible)if(selected.has(item)){
      seen.add(item.identity);result.push(item.rows);
    }
  };
}
// Fill the free positions of short task fleets with the escorts from actual
// routing candidates. Preserve the core order (including any locked slots)
// and consume each hull role once. Final checks still use the fitted fleet.
function questRouteSeeds(cores,routeRows,limit=24){
  const groups=[];
  for(const core of new Set(cores)){
    const shapes=new Set(),choices=[];
    for(const rows of routeRows){
      if(rows.length<=core.length)continue;
      const spare=rows.slice();
      for(const ship of core){
        const exact=spare.findIndex(s=>s.id===ship.id);
        const index=exact>=0?exact:spare.findLastIndex(s=>s.stype===ship.stype&&!core.includes(s));
        if(index<0)break;
        spare.splice(index,1);
      }
      if(spare.length+core.length!==rows.length)continue;
      const key=spare.map(s=>s.stype).sort().join(',');
      if(shapes.has(key))continue;
      const fleet=core.concat(spare);
      if(hasDuplicateShipFamily(fleet))continue;
      shapes.add(key);choices.push(fleet);
      if(choices.length>=limit)break;
    }
    groups.push(choices);
  }
  const result=[];
  for(let i=0;groups.some(g=>g[i])&&result.length<limit;i++)
    for(const group of groups)if(group[i]&&result.length<limit)result.push(group[i]);
  return result;
}
function questSeeds(store,ctx,args,quests,{limit=128,templates=[],rankPower,routes=[],cores}={}){
  if(!quests.length)return [];
  const normal=routes.length>0,positions=[],selectors=new Map(),alternativeTypes=new Set();
  function visit(node){
    if(!node||typeof node!=='object')return;
    if(node.kind==='count'||node.kind==='forbiddenCount'){
      selectors.set(JSON.stringify(node.selector),node.selector);
      if(node.positions)positions.push(node.positions);
    }
    if(node.kind==='count'&&Number(node.min)>=2&&node.selector?.kind==='shipType'&&node.selector.stypeIds?.length>1)
      node.selector.stypeIds.forEach(type=>alternativeTypes.add(Number(type)));
    if(node.allOf)node.allOf.forEach(visit);if(node.anyOf)node.anyOf.forEach(visit);
  }
  quests.forEach(q=>visit(q.fleet));
  if(!selectors.size&&quests.every(q=>!q.fleet.anyOf&&!q.fleet.allOf?.length&&q.fleet.fleetIndex===undefined&&q.fleet.sizeMin===undefined&&q.fleet.sizeMax===undefined&&q.fleet.sizeExact===undefined))return [];
  const evaluate=normal?createFleetRequirementPrecheck(store):createFleetRequirementEvaluator(store);
  const keys=[...selectors.keys()],readings=new Map(),prefixes=new Set(),named=new Set();
  const anchors=routeCoverageAnchors(args.area,routes,args.phase,prefixes);
  const probes=keys.map(key=>({allOf:[{kind:'count',selector:selectors.get(key),min:1}]}));
  for(const row of ctx.roster){
    const values=probes.map(probe=>{
      const reading=evaluate(probe,[{id:row.id}],ctx.fleet);
      return normal?reading:reading.status;
    });
    readings.set(row.id,values);
    for(const prefix of prefixes)if(row.name.startsWith(prefix)){named.add(row.id);break;}
  }
  const branches=[];
  const select=normal&&normalSeedSelection(ctx,positions,named,staticSeedCheck(store,ctx,quests,readings,positions,evaluate),branches,cores);
  const keyIndex=new Map(keys.map((key,index)=>[key,index]));
  // Keep multiple distinct families for each role/type signature. This is a
  // bounded search, not a guarantee that every possible fleet is examined.
  const buckets=new Map(),rankPowerValue=typeof rankPower==='function'?rankPower:row=>row.power;
  for(const row of ctx.roster.slice().sort((a,b)=>rankPowerValue(b)-rankPowerValue(a)||a.id-b.id)){
    const signature=JSON.stringify([row.stype,readings.get(row.id)]),bucket=buckets.get(signature)||[];
    if(bucket.length<6&&!bucket.some(item=>shipFamilyKey(item)===shipFamilyKey(row)))bucket.push(row);
    buckets.set(signature,bucket);
  }
  // Routing names can fall below the six strongest ships of the same type.
  // Keep their strongest instance even when the ordinary bucket is full.
  const routingShips=new Map();
  for(const id of named){
    const row=ctx.byId.get(id),key=shipFamilyKey(row),best=routingShips.get(key);
    if(!best||rankPowerValue(row)>rankPowerValue(best))routingShips.set(key,row);
  }
  const pool=[...new Map([...ctx.fixed.map(id=>ctx.byId.get(id)),...[...buckets.values()].flat(),...routingShips.values()].filter(Boolean).map(row=>[row.id,row])).values()];
  const locks=new Map();
  (args.heldSlots||[]).forEach((held,index)=>{if(held&&held.holdPosition!==false&&(held.pin||Object.keys(held.keep||{}).length))locks.set(index,held.id);});
  if(args.fixedFlagshipId!==undefined)locks.set(0,args.fixedFlagshipId);
  const fixed=new Set(ctx.fixed),result=[],seen=new Set(),lastLock=Math.max(-1,...locks.keys());
  const reserved=new Set(locks.values());
  // When a task accepts several ship types for the same role, powerful ships
  // of one type can crowd out every combination of the others. Give each
  // available alternative a bounded search without that type; route scoring
  // still decides which fleet is best, and fixed ships remain mandatory.
  const pools=[pool];
  if(routes.some(route=>route.fallback))for(const type of alternativeTypes){
    if(pool.some(row=>row.stype===type&&!fixed.has(row.id)))
      pools.push(pool.filter(row=>row.stype!==type||fixed.has(row.id)));
  }
  // Resolve the static selector keys and expression tree once per search,
  // not once per partially assembled fleet in the beam.
  // A completed alternative is worth one unit, regardless of how many
  // ships it requires. Nested alternatives already contribute one unit.
  function units(rule){
    if(rule.anyOf)return 1;
    if(rule.allOf)return rule.allOf.reduce((total,child)=>total+units(child),0);
    return rule.kind==='count'?Number(rule.min||0):0;
  }
  function compileRule(rule){
    if(rule.anyOf){
      const options=rule.anyOf.map(child=>({score:compileRule(child),weight:units(child)||1}));
      if(normal)branches.push(...options);
      return rows=>{
        let best=-Infinity;
        for(const option of options)best=Math.max(best,option.score(rows)/option.weight);
        return best;
      };
    }
    if(rule.allOf){const children=rule.allOf.map(compileRule);return rows=>{let sum=0;for(const child of children){const value=child(rows);if(!Number.isFinite(value))return -Infinity;sum+=value;}return sum;};}
    if(rule.kind==='fleetSize'){const max=rule.exact??rule.max??6;return rows=>rows.length>max?-Infinity:0;}
    if(rule.kind!=='count')return ()=>0;
    const index=keyIndex.get(JSON.stringify(rule.selector)),positions=rule.positions;
    const min=Number(rule.min||0),max=rule.max??6;
    // A later locked ship is already guaranteed. Count it once, at its
    // actual position, even while the beam is choosing earlier escorts.
    const end=positions?Math.max(0,...positions.filter(p=>!locks.has(p-1))):Infinity;
    return rows=>{
      let yes=0,unknown=0;
      for(let i=0;i<rows.length||i<=lastLock;i++){
        if(positions&&!positions.includes(i+1))continue;
        const value=readings.get(rows[i]?.id??locks.get(i))?.[index];
        if(value==='met')yes++;else if(value==='unknown')unknown++;
      }
      if(yes>max||rows.length>=end&&yes+unknown<min)return -Infinity;
      return Math.min(yes,min)*100+Math.min(unknown,Math.max(0,min-yes))*10;
    };
  }
  const compiled=quests.map(({fleet})=>({fleet,score:compileRule(fleet.anyOf?{anyOf:fleet.anyOf}:{allOf:fleet.allOf||[]})}));
  function score(rows){
    let value=rows.filter(row=>fixed.has(row.id)).length*200;
    for(const {fleet,score:scoreFleet} of compiled){
      if(fleet.fleetIndex!==undefined&&fleet.fleetIndex!==ctx.fleet)return -Infinity;
      if(rows.length>(fleet.sizeExact??fleet.sizeMax??6))return -Infinity;
      const part=scoreFleet(rows);
      if(!Number.isFinite(part))return -Infinity;value+=part;
    }
    return value;
  }
  // Route templates describe a multiset of hull types, not fixed positions.
  // Match partial fleets against distinct template slots so task-relevant
  // escorts survive even when higher-level ships of another type dominate.
  function templateMatcher(template){
    if(!template)return ()=>true;
    const cache=new Map();
    return rows=>{
      if(rows.length>template.length)return false;
      const types=rows.map(row=>row.stype).sort((a,b)=>a-b),key=types.join(',');
      if(cache.has(key))return cache.get(key);
      const choices=types.map(type=>template.flatMap((slots,index)=>slots.includes(type)?[index]:[])).sort((a,b)=>a.length-b.length);
      const assign=(index,used)=>index===choices.length||choices[index].some(slot=>!(used&(1<<slot))&&assign(index+1,used|(1<<slot)));
      const fits=assign(0,0);cache.set(key,fits);return fits;
    };
  }
  const patterns=[null,...new Map(templates.filter(t=>Array.isArray(t)&&t.length&&t.length<=6&&t.every(Array.isArray)).map(t=>[JSON.stringify(t),t])).values()];
  for(const template of patterns)for(const candidatePool of pools){
  const templateFits=templateMatcher(template);
  const counts=new Map();let beam=[[]];
  for(let position=0;position<(template?.length||6)&&beam.length;position++){
    const next=[];
    for(const rows of beam){
      const families=new Set(rows.map(shipFamilyKey)),locked=locks.get(position);
      for(const row of locked?[ctx.byId.get(locked)]:candidatePool){
        if(!row||!row.available||families.has(shipFamilyKey(row))||rows.some(other=>other.id===row.id))continue;
        // A position-locked ship cannot be consumed in an earlier slot.
        if(reserved.has(row.id)&&locked!==row.id)continue;
        const candidate=rows.concat(row),missing=[...fixed].filter(id=>!candidate.some(item=>item.id===id));
        if(!templateFits(candidate)||missing.length>(template?.length||6)-candidate.length)continue;
        const rank=score(candidate);if(!Number.isFinite(rank))continue;
        const complete=(!template||candidate.length===template.length)&&!missing.length&&lastLock<candidate.length;
        const key=candidate.map(item=>item.id).join(',');
        // Practice and expedition consumers depend on the original order.
        if(!normal&&complete&&(counts.get(candidate.length)||0)<24&&quests.every(quest=>evaluate(quest.fleet,candidate.map(item=>({id:item.id})),ctx.fleet).status==='met')){
          if(!seen.has(key)){seen.add(key);result.push(candidate);counts.set(candidate.length,(counts.get(candidate.length)||0)+1);}
        }
        next.push({rows:candidate,rank,power:candidate.reduce((sum,item)=>sum+rankPowerValue(item),0),key,complete});
      }
    }
    next.sort((a,b)=>b.rank-a.rank||b.power-a.power||a.key.localeCompare(b.key));
    // Retain the original beam and add one best representative for each
    // routing feature. This prevents high-level task hulls from crowding out
    // a weaker but route-critical tender or named ship before route scoring.
    const coverage=[];
    // A half-filled two-ship branch can lose to a complete one-ship
    // branch before its second companion is even considered.
    for(const branch of branches){
      let best=0,leader;
      for(const item of next){
        const value=branch.score(item.rows);
        if(value>best){best=value;leader=item;}
        if(best>=branch.weight*100)break;
      }
      if(leader)coverage.push(leader);
    }
    for(const anchor of anchors){
      const candidate=next.find(item=>anchor(item.rows));
      if(candidate)coverage.push(candidate);
    }
    if(normal&&(!template||position+1===template.length))select(next,coverage,result);
    beam=[...new Map([...next.slice(0,limit),...coverage].map(item=>[item.key,item.rows])).values()];
  }
  }
  return result;
}
module.exports={questRequirements,createQuestChecker,createQuestPrecheck,satisfiesQuests,questSeeds,questRouteSeeds,routeCoverageAnchors};
