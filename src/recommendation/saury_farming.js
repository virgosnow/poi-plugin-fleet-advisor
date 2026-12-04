'use strict';
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const {applies,northernFishing}=require('../domain/routes/saury');
// Jet steel is a recurring cost, not a fishing bonus. This is a bounded
// preference; route and air checks still take priority.
const jetPenalty=scores=>Math.max(0,Number(scores?.jetAviation?.steelPerSortie)||0)*2e6;
const type=master=>Number(master?.api_type?.[2]);
const name=master=>String(master?.api_name||'').normalize('NFKC').replace(/\s/g,'');
function category(master){
  const n=name(master),t=type(master);
  if(t===14&&(/三式水中探信儀|ASDIC/i.test(n)))return 'sonar';
  if(t===29&&/探照灯/.test(n))return 'light';
  if(t===39&&/熟練見張員/.test(n))return 'lookout';
  if(t===10||t===11)return 'recon';
  if(/夜間作戦航空要員|Swordfish|三式指揮連絡機|カ号観測機|オ号観測機|S-51J|二式大艇|PBY-5A/.test(n))return 'support';
  return null;
}
function score(store,scheme){
  const groups=new Set();let count=0;
  for(const row of scheme.ships)for(const id of [...row.slots,row.ex]){
    const kind=category(store.const.$equips[store.info.equips[id]?.api_slotitem_id]);
    if(kind){groups.add(kind);count++;}
  }
  // A preference only. No numerical fishing effect has been established.
  return Math.min(count,12)+groups.size*2;
}
// The route scorer has already evaluated arrival, LoS, air and ASW. At
// equal fishing utility, prefer lower estimated fuel and ammunition per trip.
function preference(store,scheme,scores){
  return score(store,scheme)*1e7-(scores.sortieCostProxy||0)*1e5-jetPenalty(scores);
}
function variants(store,scheme,inventory,heldSlots=[],limit=24,area){
  const locks=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const items=inventory.filter(item=>['sonar','light','lookout'].includes(category(item.master)));
  const fits=(item,entry,slot)=>{
    try{return canEquip(store,entry.id,item.id,slot)&&
      (!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,slot));}catch(_){return false;}
  };
  const copy=value=>({...value,ships:value.ships.map(row=>({...row,slots:row.slots.slice()}))});
  let current=copy(scheme);const out=[];
  const positions=current.ships.flatMap((row,index)=>[...row.slots.map((id,slot)=>({index,slot,id})),{index,slot:'ex',id:row.ex}]);
  // Empty slots first, then passive sonar (active sonar retains ASW utility),
  // expendable machine guns and a surplus radar. Never replace a locked slot,
  // aircraft, the last radar, midget submarine, ASW weapon, or battle guns.
  const depth=id=>type(master(id))===15&&/^(九五式爆雷|二式爆雷(?:改二)?|Hedgehog\(初期型\)|対潜短魚雷\(試作初期型\))$/.test(name(master(id)));
  const priority=pos=>pos.id<=0?0:type(master(pos.id))===14&&/聴音機/.test(name(master(pos.id)))?1:
    type(master(pos.id))===21?2:[12,13].includes(type(master(pos.id)))?3:depth(pos.id)?4:5;
  positions.sort((a,b)=>priority(a)-priority(b)||(priority(a)===4?b.index-a.index:0));
  let removedDepth=0;
  for(const pos of positions){
    const entry=current.ships[pos.index],old=pos.slot==='ex'?entry.ex:entry.slots[pos.slot],m=master(old);
    if(locks.get(entry.id)?.[pos.slot])continue;
    const passive=type(m)===14&&/聴音機/.test(name(m));
    const radar=[12,13].includes(type(m));
    const radars=current.ships.flatMap(row=>[...row.slots,row.ex]).filter(id=>[12,13].includes(type(master(id)))).length;
    const depthSwap=area==='1-5'&&depth(old)&&removedDepth<2;
    if(old>0&&!passive&&type(m)!==21&&!(radar&&radars>1)&&!depthSwap)continue;
    const used=new Set(current.ships.flatMap(row=>[...row.slots,row.ex]).filter(id=>id>0));
    const present=new Set(current.ships.flatMap(row=>[...row.slots,row.ex]).map(id=>category(master(id))).filter(Boolean));
    const choices=items.filter(item=>!used.has(item.id)&&(!passive||category(item.master)==='sonar'))
      .sort((a,b)=>Number(present.has(category(a.master)))-Number(present.has(category(b.master)))||a.id-b.id);
    const chosen=choices.find(item=>fits(item,entry,pos.slot));
    if(!chosen)continue;
    const next=copy(current),ship=next.ships[pos.index];
    if(pos.slot==='ex')ship.ex=chosen.id;else ship.slots[pos.slot]=chosen.id;
    if(depthSwap)removedDepth++;
    current=next;out.push(copy(next));if(out.length>=limit)break;
  }
  if(area==='3-3'){
    const sonars=items.filter(item=>category(item.master)==='sonar');
    const swap=(base,index,slot)=>{
      const entry=base.ships[index],used=new Set(base.ships.flatMap(row=>[...row.slots,row.ex]));
      const item=sonars.find(item=>!used.has(item.id)&&fits(item,entry,slot));
      if(!item)return null;
      const next=copy(base);next.ships[index].slots[slot]=item.id;return next;
    };
    // Try either destroyer independently, and both together. Retain at least
    // one main gun per DD and test the loss of a double attack in combat.
    for(const base of out.length?[current,scheme]:[scheme]){
      let combined=base,swaps=0;
      for(const [index,entry] of base.ships.entries()){
        if(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype!==2)continue;
        const guns=entry.slots.flatMap((id,slot)=>type(master(id))===1?[slot]:[]);
        if(guns.length<2)continue;
        const unlocked=guns.filter(slot=>!locks.get(entry.id)?.[slot])
          .sort((a,b)=>(master(entry.slots[a]).api_houg||0)-(master(entry.slots[b]).api_houg||0));
        let first;
        for(const slot of unlocked){
          const trial=swap(base,index,slot);if(!trial)continue;
          first??=slot;out.push(trial);
        }
        if(first!==undefined){const trial=swap(combined,index,first);if(trial){combined=trial;swaps++;}}
      }
      if(swaps>1)out.push(combined);
    }
  }
  return out.slice(0,limit);
}
// Do not trade away more than one fifth of known opening-ASW power while
// fitting lookouts. Unknown attacks cannot authorize an ASW-weapon trade.
function preservesAsw(store,before,after,area){
  if(area!=='1-5')return true;
  const depthCount=scheme=>scheme.ships.flatMap(row=>row.slots).filter(id=>{
    const item=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
    return type(item)===15&&/^(九五式爆雷|二式爆雷(?:改二)?|Hedgehog\(初期型\)|対潜短魚雷\(試作初期型\))$/.test(name(item));
  }).length;
  if(depthCount(after)>=depthCount(before))return true;
  const {reading}=require('../domain/combat/asw_combat');let base=0,next=0;
  for(const row of before.ships){
    const candidate=after.ships.find(item=>item.id===row.id);if(!candidate)return false;
    const a=reading(store,row),b=reading(store,candidate);
    if(a.status!=='known'||b.status!=='known'||!Number.isFinite(a.power)||!Number.isFinite(b.power))return false;
    base+=a.power;next+=b.power;
  }
  return next+1e-9>=base*.8;
}
const escortType=row=>row.route.ships.some(ship=>ship.stype===16)?16:4;
function byEscort(rows){
  return [4,16].map(type=>rows.filter(row=>escortType(row)===type));
}
function representatives(rows,scoresFor){
  if(!rows.length)return [];
  const tier=Math.max(...rows.map(row=>scoresFor(row).airRankingTier));
  const group=rows.filter(row=>scoresFor(row).airRankingTier===tier);
  const strongest=group.reduce((best,row)=>scoresFor(row).rank>scoresFor(best).rank?row:best);
  const cheapest=group.reduce((best,row)=>scoresFor(row).sortieCostProxy<scoresFor(best).sortieCostProxy?row:best);
  const conventional=group.filter(row=>!scoresFor(row).jetAviation);
  const strongestConventional=conventional.length?conventional.reduce((best,row)=>scoresFor(row).rank>scoresFor(best).rank?row:best):null;
  return [...new Set([group[0],strongest,cheapest,strongestConventional].filter(Boolean))];
}
// Keep gun-heavy and fishing-heavy fits from each family in the same seeded
// comparison. A G victory still counts when heavy damage stops the run at G.
function compareNorthern(store,rows,option,scoresFor,landBases){
  if(!rows.length)return null;
  const tier=Math.max(...rows.map(row=>scoresFor(row).airRankingTier));
  const finalists=new Map();
  for(const group of byEscort(rows.filter(row=>scoresFor(row).airRankingTier===tier))){
    const buckets=new Map();
    for(const row of group){
      const sonars=row.scheme.ships.reduce((n,entry)=>n+entry.slots.filter(id=>
        category(store.const.$equips[store.info.equips[id]?.api_slotitem_id])==='sonar').length,0);
      if(!buckets.has(sonars))buckets.set(sonars,[]);
      buckets.get(sonars).push(row);
    }
    // The initial ranking includes a fishing preference. Also represent its
    // strongest combat outfit and its cheapest hulls at this air tier.
    for(const bucket of buckets.values())for(const row of representatives(bucket,scoresFor))
      finalists.set(JSON.stringify(row.scheme.ships),row);
  }
  const {evaluateRoute}=require('../domain/combat/route_estimate');
  const {profileForRoute}=require('../domain/routes/sortie_profile');
  const {pathCost}=require('./resource_routes');
  const readings=[];
  for(const row of finalists.values()){
    const profile=profileForRoute('3-3',row.route,[option.nodes]);
    const result=evaluateRoute(store,row.scheme,{...profile,selectedPathsVerified:true},{
      route:row.route,airPower:row.route.airControl?.fleetAirPower,landBases,recordNodeVictories:true,timeBudgetMs:400
    });
    const {nodes,journeys}=result.diagnostics||{};
    const g=nodes?.find(node=>node.id==='G'),m=nodes?.find(node=>node.id==='M');
    const cost=pathCost(store,row.scheme,'3-3',option.nodes);
    if(!journeys?.samples||!Number.isInteger(g?.sVictories)||!Number.isInteger(m?.sVictories)||
      !Number.isFinite(cost.fuel)||!Number.isFinite(cost.ammo))continue;
    const scores=scoresFor(row),gear=score(store,row.scheme),jet=scores.jetAviation;
    const steel=jet?(jet.steelPerSortie??(Number.isFinite(jet.steelPenalty)?jet.steelPenalty*10:null)):0;
    if(steel===null)continue;
    // Ranking units, not a drop-rate formula: one point for each S per
    // departure, a modest gear/diversity preference and full-trip supply cost.
    const {bauxite,airReference}=require('./transport_farming').aircraftSortieCost(row.route,scores);
    const utility=(g.sVictories+m.sVictories)/journeys.samples+.025*gear-.001*(cost.fuel+cost.ammo+steel+airReference);
    readings.push({row,utility,escort:escortType(row),gear,cost:{...cost,steel,bauxite},samples:journeys.samples,
      G:{visits:g.visits,s:g.sVictories},M:{visits:m.visits,s:m.sVictories}});
  }
  readings.sort((a,b)=>b.utility-a.utility);
  if(!readings.length)return null;
  const families=new Set(),comparison=[];
  for(const {row,utility,...reading} of readings){
    if(!families.has(reading.escort)){families.add(reading.escort);comparison.push(reading);}
  }
  return {winner:readings[0].row,comparison};
}
module.exports={applies,northernFishing,byEscort,representatives,compareNorthern,category,score,preference,variants,preservesAsw,jetPenalty};
