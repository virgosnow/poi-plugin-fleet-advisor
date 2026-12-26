'use strict';
const {FIELDS,improvement,AIR,createStatReader}=require('../../domain/expeditions/expedition_stats');
const {fits,automaticSlotLimit,isCargo}=require('../../domain/expeditions/expedition_loadout');
const EPS=1e-9;
const bonusRules=[...require('../../../data/combat_bonuses.json').rules,...require('../../../data/asw_bonuses.json').rules];
function blueCandidates(needs){
  const ids=new Set(),types=new Set();
  for(const rule of bonusRules){
    if(!needs.some(([key])=>Number(rule[FIELDS[key][2]||key])>0))continue;
    for(const field of ['ids','requiresId','requiresId2'])for(const id of rule[field]||[])ids.add(id);
    for(const field of ['types','requiresType'])for(const type of rule[field]||[])types.add(type);
    if(rule.requiresSR||rule.requiresAR||rule.requiresAccR)for(const type of [12,13,93])types.add(type);
  }
  return item=>ids.has(item.master.api_id??item.instance.api_slotitem_id)||types.has(item.type);
}
// One immutable mission search. The catalogue includes every possible lender;
// actual owners, permitted loans and duplicate stock are resolved on each fit.
function createStatFitIndex(store,inventory,spec){
  const needs=Object.entries(spec.totals),maySupplyBlue=blueCandidates(needs);
  const groups=new Map(),effects=new Map(),slots=new Map(),ceilings=new Map();
  for(const item of inventory){
    const instance=store.info.equips[item.id],type=Number(item.master.api_type?.[2]);
    if(AIR.has(type))continue;
    const key=[instance.api_slotitem_id,instance.api_level||0,instance.api_alv||0].join(':');
    if(!groups.has(key)){
      const gear={...item,type,instance},values={};
      let useful=maySupplyBlue(gear);
      for(const [stat] of needs){
        const raw=Number(item.master[FIELDS[stat][1]]||0),extra=improvement(gear,stat).value;
        values[stat]=raw+extra;
        if(raw>0||extra>0)useful=true;
      }
      const rules=useful&&bonusRules.filter(r=>r.ids?r.ids.includes(Number(instance.api_slotitem_id)):r.types?.includes(type));
      groups.set(key,useful?{values,rows:[],rules}:null);
    }
    const group=groups.get(key);
    if(group){group.rows.push(item);effects.set(item.id,group);}
  }
  function allowed(id,k){
    const key=id+':'+k;
    if(!slots.has(key)){
      const ids=new Set();
      for(const group of groups.values())if(group)for(const item of group.rows)
        if(fits(store,item,id,k))ids.add(item.id);
      slots.set(key,ids);
    }
    return slots.get(key);
  }
  // Deliberately overestimate. Each slot may reuse the best item for each
  // stat, including all positive synergies, ignoring triggers and stock limits.
  function ceiling(id,count,readStats){
    if(ceilings.has(id))return ceilings.get(id);
    const ship=store.info.ships[id],master=store.const.$ships[ship.api_ship_id];
    const bare=readStats(id,{slots:[],ex:-1}),worn=readStats(id),upper={};
    const possible=[...Array(count).keys(),...(ship.api_slot_ex!==0?['ex']:[])].map(k=>allowed(id,k));
    for(const [stat] of needs){
      if(bare[stat].upper===null){upper[stat]=Infinity;continue;}
      const best=possible.map(()=>0),field=FIELDS[stat][2]||stat;
      for(const group of groups.values())if(group){
        let value=group.values[stat];
        for(const rule of group.rules){
          if(rule.shipId&&!rule.shipId.includes(Number(ship.api_ship_id))||rule.shipType&&!rule.shipType.includes(Number(master.api_stype)))continue;
          value+=Math.max(0,Number(rule[field]||0));
        }
        for(let i=0;i<possible.length;i++)if(value>best[i]&&group.rows.some(item=>possible[i].has(item.id)))best[i]=value;
      }
      upper[stat]=Math.max(worn[stat].lower,bare[stat].lower+best.reduce((a,b)=>a+b,0));
    }
    ceilings.set(id,upper);return upper;
  }
  // A one-slot change on an unchanged ship has the same layout and stats
  // across fleet replacements. Never memoize its availability or fleet score.
  const layouts=new Map();
  function trials(ship,k){
    const key=ship.id+':'+ship.slots.join(',')+':'+ship.ex;
    let bySlot=layouts.get(key);
    if(!bySlot){
      if(layouts.size>=384)layouts.delete(layouts.keys().next().value);
      layouts.set(key,bySlot=new Map());
    }
    if(!bySlot.has(k))bySlot.set(k,new Map());
    return bySlot.get(k);
  }
  return {effects,allowed,ceiling,trials};
}
// A bounded, inventory-aware coordinate search. Attribute trials use the same
// conservative dispatch model as evaluation; they never edit the API snapshot.
function fitStatEquipment(store,entries,inventory,held,spec,readStats=createStatReader(store),index){
  const needs=Object.entries(spec.totals||{});if(!needs.length)return;
  index||=createStatFitIndex(store,inventory,spec);
  const used=new Set(entries.flatMap(s=>s.slots.concat(s.ex)).filter(id=>id>0));
  const selected=new Set(entries.map(s=>s.id)),groups=new Map(),positions=[];
  const owners=new Map(inventory.map(item=>[item.id,item.sourceShipId]));
  const borrowed=id=>Number(!!owners.get(id)&&!selected.has(owners.get(id)));
  for(const item of inventory){
    const key=index.effects.get(item.id);if(!key)continue;
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);
  }
  const priority=item=>selected.has(item.sourceShipId)?0:!item.sourceShipId?1:2;
  for(const rows of groups.values())rows.sort((a,b)=>priority(a)-priority(b)||a.id-b.id);
  for(const ship of entries)for(const k of [...ship.slots.keys(),...(store.info.ships[ship.id].api_slot_ex!==0?['ex']:[])]){
    const get=()=>k==='ex'?ship.ex:ship.slots[k],set=id=>{if(k==='ex')ship.ex=id;else ship.slots[k]=id;};
    if(k!=='ex'&&k>=automaticSlotLimit(ship,held)||held.get(ship.id)?.keep?.[k]||store.info.equips[get()]?.api_slotitem_id===75)continue;
    const allowed=index.allowed(ship.id,k);
    const choices=[...groups.values()].map(rows=>rows.filter(item=>allowed.has(item.id))).filter(rows=>rows.length);
    if(choices.length||get()>0)positions.push({ship,k,get,set,choices,allChoices:choices});
  }
  const readings=new Map(entries.map(s=>[s.id,readStats(s.id,s)]));
  let totals=Object.fromEntries(needs.map(([key])=>[key,entries.reduce((n,s)=>n+readings.get(s.id)[key].lower,0)]));
  const cost=()=>entries.reduce((out,s)=>{
    for(const id of s.slots.concat(s.ex).filter(id=>id>0)){
      out.count++;out.borrowed+=borrowed(id);
    }return out;
  },{count:0,borrowed:0});
  const score=(values,usage)=>({gap:needs.reduce((n,[key,need])=>n+Math.max(0,need-values[key])/Math.max(1,need),0),...usage});
  const better=(a,b)=>a.gap<b.gap-EPS||Math.abs(a.gap-b.gap)<EPS&&(a.count<b.count||a.count===b.count&&a.borrowed<b.borrowed);
  let current=score(totals,cost());
  const layoutPossible=s=>{
    const empty=s.slots.findIndex(id=>!(id>0));
    return empty<0||s.slots.slice(empty+1).every((id,i)=>!(id>0)||
      !AIR.has(Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]))&&!held.get(s.id)?.keep?.[empty+1+i]);
  };
  const trial=(p,id)=>{
    p.trials??=index.trials(p.ship,p.k);
    const cached=p.trials.get(id);
    if(cached!==undefined)return cached;
    const original=p.get();p.set(id);
    const reading=layoutPossible(p.ship)?readStats(p.ship.id,p.ship):null;
    p.set(original);p.trials.set(id,reading);return reading;
  };
  const update=(ship,reading)=>{
    readings.set(ship.id,reading);
    for(const p of positions)if(p.ship===ship)p.trials=null;
  };
  // Reuse a scratch vector for rejected trials. Keep the original operation
  // order for decimal improvements and resolve ties in inventory order.
  const values={};
  function gradeChange(previous,reading,previousB,readingB,pair,count,loans,best){
    let gap=0;
    for(const [key,need] of needs){
      let value;
      if(pair){
        let delta=reading[key].lower-previous[key].lower;
        if(readingB)delta=delta+readingB[key].lower-previousB[key].lower;
        value=totals[key]+delta;
      }else value=totals[key]-previous[key].lower+reading[key].lower;
      values[key]=value;gap+=Math.max(0,need-value)/Math.max(1,need);
      if(gap>best.gap+EPS)return null;
    }
    const grade={gap,count,borrowed:loans};
    return better(grade,best)?grade:null;
  }
  // Cheap raw-effect shortlists keep duplicates/stock counts, all four stat
  // directions, and an existing item. Exact blue bonuses are evaluated below.
  for(const position of positions){
    const keep=new Set();
    for(const [key]of needs){
      const ranked=position.choices.map(rows=>({rows,value:index.effects.get(rows[0].id).values[key]}))
        .sort((a,b)=>b.value-a.value||a.rows[0].id-b.rows[0].id);
      let stock=0,count=0;
      for(const row of ranked){if(row.value<=0)break;keep.add(row.rows);stock+=row.rows.length;count++;
        if(count>=8&&stock>=positions.length)break;
      }
    }
    for(const rows of position.choices)if(rows.some(i=>i.id===position.get()))keep.add(rows);
    position.choices=[...keep];
  }
  let exchanges=0,widened=false;
  for(let pass=0;pass<positions.length*2;pass++){
    let best=null;
    for(const position of positions){
      const old=position.get(),previous=readings.get(position.ship.id);
      const choices=[-1];
      for(const rows of position.choices){
        const item=rows.find(item=>!used.has(item.id)||item.id===old);
        if(item)choices.push(item.id);
      }
      for(const id of choices){
        if(id===old)continue;
        const reading=trial(position,id);if(!reading)continue;
        const grade=gradeChange(previous,reading,null,null,false,current.count+Number(id>0)-Number(old>0),
          current.borrowed+borrowed(id)-borrowed(old),best?.grade||current);
        if(grade)best={position,id,old,reading,values:{...values},grade};
      }
    }
    if(!best&&current.gap>EPS&&!widened){
      widened=true;
      // Low-raw equipment can be essential through blue/synergy bonuses.
      // Expand only after the cheap effect shortlist actually stalls.
      if(positions.some(p=>p.choices.length<p.allChoices.length)){
        for(const p of positions)p.choices=p.allChoices;
        continue;
      }
    }
    if(!best&&current.gap>EPS&&exchanges<2){
      // A scarce item can be on a hull that also accepts alternatives. Move it
      // to the restricted hull while replacing its old position in one trial;
      // neither individual move need improve the deficit on its own.
      const accepts=(p,id)=>id<=0||index.allowed(p.ship.id,p.k).has(id);
      let pair=null;
      for(let i=0;i<positions.length;i++)for(let j=i+1;j<positions.length;j++){
        const a=positions[i],b=positions[j],oldA=a.get(),oldB=b.get();
        const trials=[];
        if(accepts(a,oldB)&&accepts(b,oldA))trials.push([oldB,oldA]);
        for(const [p,q,old,reverse]of [[a,b,oldA,false],[b,a,oldB,true]])if(old>0&&accepts(q,old)){
          for(const id of [-1,...p.choices.map(rows=>rows.find(item=>!used.has(item.id))?.id).filter(id=>id>0)])
            trials.push(reverse?[old,id]:[id,old]);
        }
        for(const [idA,idB]of trials){
          if(idA===oldA&&idB===oldB)continue;
          let left,right;
          if(a.ship===b.ship){
            // One item stays on this hull. Its slot does not affect stats,
            // but the final physical layout still has to be legal.
            if(oldA===idB&&oldB===idA)continue;
            a.set(idA);b.set(idB);
            const legal=layoutPossible(a.ship);
            a.set(oldA);b.set(oldB);
            if(!legal)continue;
            left=oldA===idB?trial(b,idA):trial(a,idB);
            if(!left){
              a.set(idA);b.set(idB);
              left=readStats(a.ship.id,a.ship);
              a.set(oldA);b.set(oldB);
            }
          }else{
            left=trial(a,idA);right=trial(b,idB);
            if(!right)continue;
          }
          if(!left)continue;
          const grade=gradeChange(readings.get(a.ship.id),left,readings.get(b.ship.id),right,true,
            current.count+Number(idA>0)+Number(idB>0)-Number(oldA>0)-Number(oldB>0),
            current.borrowed+borrowed(idA)+borrowed(idB)-borrowed(oldA)-borrowed(oldB),pair?.grade||current);
          if(grade)pair={a,b,idA,idB,oldA,oldB,left,right,values:{...values},grade};
        }
      }
      if(pair){
        for(const id of [pair.oldA,pair.oldB])used.delete(id);
        for(const id of [pair.idA,pair.idB])if(id>0)used.add(id);
        pair.a.set(pair.idA);pair.b.set(pair.idB);
        update(pair.a.ship,pair.left);if(pair.right)update(pair.b.ship,pair.right);
        totals=pair.values;current=pair.grade;exchanges++;continue;
      }
    }
    if(!best)break;
    used.delete(best.old);if(best.id>0)used.add(best.id);best.position.set(best.id);
    update(best.position.ship,best.reading);totals=best.values;current=best.grade;
  }
  return {totals,gap:current.gap};
}
// Only refit finalists. Fill the entire fleet from low rarity upwards, so a
// single scarce item can be replaced by several items even on other hulls.
// Keep the proven outfit as a fallback when the bounded search stalls.
function economicalStatFit(store,scheme,inventory,heldSlots,spec){
  if(!spec.totals)return;
  const held=new Map(heldSlots.filter(Boolean).map(s=>[s.id,{...s,keep:{...s.keep}}]));
  const rarity=id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_rare)||0;
  const equipment=ships=>ships.flatMap(s=>s.slots.concat(s.ex)).filter(id=>id>0);
  const entries=scheme.ships.map(ship=>{
    const lock=held.get(ship.id)||{slots:ship.slots,keep:{}};
    held.set(ship.id,lock);
    const clear=(id,k)=>{
      if(isCargo(store,id)||store.info.equips[id]?.api_slotitem_id===75)lock.keep[k]=true;
      return lock.keep[k]?id:-1;
    };
    return {...ship,slots:ship.slots.map(clear),ex:clear(ship.ex,'ex')};
  });
  const original=equipment(scheme.ships),fixed=new Set(equipment(entries));
  const highest=Math.max(0,...original.filter(id=>!fixed.has(id)).map(rarity));
  if(!highest)return;
  const stock=inventory.filter(item=>!fixed.has(item.id)&&!isCargo(store,item.id)&&rarity(item.id)<=highest);
  if(!stock.some(item=>rarity(item.id)<highest))return;
  const index=createStatFitIndex(store,stock,spec),readStats=createStatReader(store);
  const useful=stock.filter(item=>index.effects.has(item.id));
  const tiers=[...new Set(useful.map(item=>rarity(item.id)))].sort((a,b)=>a-b);
  for(const tier of tiers){
    const allowed=useful.filter(item=>rarity(item.id)<=tier);
    const fit=fitStatEquipment(store,entries,allowed,held,spec,readStats,index);
    if(fit.gap>EPS)continue;
    // Minimize the number used at the rarest differing tier first.
    const profile=ids=>ids.map(rarity).sort((a,b)=>b-a);
    const before=profile(original),after=profile(equipment(entries));
    for(let i=0;i<before.length;i++){
      if(before[i]===after[i])continue;
      if((after[i]??-1)<before[i])return {...scheme,ships:entries};
      break;
    }
    return;
  }
}
module.exports={createStatFitIndex,fitStatEquipment,economicalStatFit};
