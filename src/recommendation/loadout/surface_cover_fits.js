'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {airPower}=require('../../domain/fleet/fleet_metrics');
const {standardSurfaceMode}=require('../../domain/combat/night_cutin');

const main=t=>[1,2,3,38].includes(t);
const limit=5;

// Match instances to at most five destinations. Only the best N legal copies
// per slot can matter for N destinations. A copy may be best in several slots.
function fighters(positions,used){
  const n=positions.length,choices=new Map();
  for(const [i,p] of positions.entries()){
    let count=0;
    for(const {id,power} of p.fighters){
      if(used.has(id))continue;
      if(!choices.has(id))choices.set(id,[]);
      choices.get(id).push({i,power});
      if(++count===n)break;
    }
  }
  const best=[{power:0,ids:[]}];
  for(const [id,slots] of choices)for(let mask=best.length-1;mask>=0;mask--){
    const from=best[mask];if(!from)continue;
    for(const {i,power} of slots){
      const next=mask|1<<i,total=from.power+power;
      if(next===mask||best[next]?.power>=total)continue;
      const ids=from.ids.slice();ids[i]=id;best[next]={power:total,ids};
    }
  }
  return best[(1<<n)-1];
}

// The caller supplies fleet-scoped stock and rechecks route, losses and combat.
// Rebuild by role, not by adding fighters to a potentially fighter-heavy seed.
function surfaceCoverFits(store,scheme,inventory,heldSlots=[],risk){
  const holds=new Map(heldSlots.filter(Boolean).map(e=>[e.id,e.keep||{}]));
  const gear=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const type=id=>Number(gear(id)?.api_type?.[2]);
  const scout=id=>type(id)===10&&Number(gear(id).api_type[3])!==50;
  const bomber=id=>type(id)===11&&Number(gear(id).api_type[3])!==51&&!/夜間/.test(gear(id).api_name||'');
  const stock=new Map(inventory.map(item=>[item.id,item])),reserved=new Set(),hulls=[];
  const pool=(...types)=>inventory.filter(item=>types.includes(Number(item.master.api_type[2])));
  const water=pool(45);if(!water.length)return [];
  const guns=pool(1,2,3,38),secondary=pool(4),recon=pool(10).filter(item=>scout(item.id)),torps=pool(22);
  const highGuns=guns.filter(item=>Number(item.master.api_type[3])===16);
  const power=m=>3*(m.api_houg||0)+2*(m.api_houm||0)+(m.api_raig||0);
  const extra=entry=>entry.ex??store.info.ships[entry.id].api_slot_ex;
  const count=(ids,t)=>ids.filter(id=>type(id)===t).length;
  let existing=0;
  for(const entry of scheme.ships){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship),keep=holds.get(entry.id)||{};
    const legal=(item,k)=>{
      try{return canEquip(store,entry.id,item.id,k)&&(!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,k));}
      catch(_){return false;}
    };
    for(const [k,id] of [...entry.slots.entries(),['ex',extra(entry)]])if(id>0){
      const item=stock.get(id)??(keep[k]?{id}:null);
      if(reserved.has(id)||!item||!legal(item,k))return [];
      reserved.add(id);
    }
    existing+=count(entry.slots,45);
    if(![3,4,5,6,16,21].includes(Number(master?.api_stype)))continue;
    const stars=id=>Number(store.info.equips[id]?.api_level||0);
    const rank=(items,k,score=power)=>items.filter(item=>legal(item,k)).sort((a,b)=>
      Number(entry.slots.includes(b.id))-Number(entry.slots.includes(a.id))||score(b.master)-score(a.master)||
      stars(b.id)-stars(a.id)||Number(b.id===entry.slots[k])-Number(a.id===entry.slots[k])||a.id-b.id).map(item=>item.id);
    const open=[];
    for(const [k,id] of entry.slots.entries()){
      if(keep[k]||id>0&&!main(type(id))&&![22,45].includes(type(id))&&!scout(id)&&!bomber(id))continue;
      const size=Number(master.api_maxeq?.[k]??ship.api_onslot?.[k]??0),options=[];
      if(size>0)for(const item of water)if(legal(item,k)){
        const after={slots:entry.slots.map((_,i)=>i===k?item.id:-1)};
        const air=airPower(store,[{id:entry.id,ship,master,before:{slots:ship.api_slot},after}]);
        if(air.min>0)options.push({id:item.id,power:air.min});
      }
      options.sort((a,b)=>b.power-a.power||a.id-b.id);
      const fragile=risk?.slots?.find(s=>s.shipId===entry.id&&s.slot===k&&s.type===11)?.risk;
      open.push({k,id,size,fighters:options,fragile:bomber(id)&&(fragile>=.35||size<=3),
        guns:rank(guns,k),torps:rank(torps,k),recon:size>0?rank(recon,k,m=>m.api_saku||0):[]});
    }
    if(!open.length)continue;
    const ex=extra(entry),unlocked=ship.api_slot_ex===-1||ship.api_slot_ex>0;
    const aux=!keep.ex&&unlocked&&(ex===-1||type(ex)===39)?rank(highGuns,'ex').concat(rank(secondary,'ex')):[];
    const air=open.filter(p=>p.fighters.length).sort((a,b)=>b.size-a.size||Number(main(type(a.id)))-Number(main(type(b.id)))||b.k-a.k);
    const plans=[],fixed=entry.slots.filter((_,k)=>!open.some(p=>p.k===k)).concat(ex);
    for(let n=0;n<=Math.min(limit,air.length);n++){
      const positions=air.slice(0,n),free=open.filter(p=>!positions.includes(p));
      const canOpen=!count(fixed,22)&&free.some(p=>p.torps.length);
      for(const opening of canOpen?[true,false]:[false]){
        const plan={entry,open,free,fixed,positions,opening,aux};
        plans.push(plan);
        // A main and an expansion gun leave the last aircraft slot for
        // observation, even with both a water fighter and a midget sub.
        if(aux.length&&n&&free.length===2+Number(opening)&&free.some(p=>p.recon.length))
          plans.push({...plan,observe:true});
      }
    }
    const original=open.reduce((sum,p)=>sum+(p.fighters.find(f=>f.id===p.id)?.power||0),0);
    hulls.push({entry,open,plans,original});
  }

  const results=new Map(),minimum=Math.max(0,hulls.filter(h=>count(h.entry.slots,22)).length-1);
  function tryFit(plans){
    const positions=plans.flatMap(p=>p.positions),used=new Set(reserved);
    let total=existing+positions.length;
    for(const {open} of plans)for(const p of open)if(type(p.id)===45){used.delete(p.id);total--;}
    if(total<1||total>limit)return;
    const match=fighters(positions,used);if(!match)return;
    for(const id of match.ids)used.add(id);
    const replacements=new Map();
    let openings=0,doubles=0,spotters=0,unsafe=0,changes=0;
    for(const {entry,open,free,fixed,positions:dest,opening,aux,observe} of plans){
      const slots=entry.slots.slice(),row={...entry,slots,ex:extra(entry)};
      for(const p of open){if(type(p.id)!==45)used.delete(p.id);slots[p.k]=-1;}
      for(const p of dest)slots[p.k]=match.ids[positions.indexOf(p)];
      function assign(role){
        const available=free.filter(p=>slots[p.k]<0&&p[role].some(id=>!used.has(id)));
        const p=available.find(p=>p[role].includes(p.id)&&!used.has(p.id))||available[0];
        if(!p)return false;
        const id=p[role].find(id=>!used.has(id));
        slots[p.k]=id;used.add(id);return true;
      }
      if(opening&&!assign('torps'))return;
      let mains=fixed.filter(id=>main(type(id))).length;
      while(mains<(observe||count(fixed,4)?1:2)&&assign('guns'))mains++;
      if(mains===1&&aux.length)row.ex=aux.find(id=>!used.has(id))??row.ex;
      if(observe&&(!aux.includes(row.ex)||!assign('recon')))return;
      if(row.ex>0)used.add(row.ex);
      for(const p of free)if(slots[p.k]<0){
        const id=bomber(p.id)&&!p.fragile?p.id:p.recon.find(id=>!used.has(id));
        if(id){slots[p.k]=id;used.add(id);}
        else if(bomber(p.id))slots[p.k]=p.id;
        else if(p.id>0)return;
      }
      if(slots.some((id,k)=>id>0&&k&&slots[k-1]<=0))return;
      replacements.set(entry,row);
    }
    for(const {entry,open} of hulls){
      const row=replacements.get(entry)||entry,ids=row.slots.concat(extra(row));
      const mains=ids.filter(id=>main(type(id))).length;
      openings+=Number(ids.some(id=>type(id)===22));
      doubles+=Number(standardSurfaceMode(mains,count(ids,4),count(ids,5)+count(ids,32))?.id==='doubleAttack');
      if(row.slots.some((id,k)=>[10,11].includes(type(id))&&store.info.ships[row.id].api_onslot?.[k]>0))
        spotters+=mains>=2?2:mains===1&&count(ids,4)?1:0;
      unsafe+=open.filter(p=>p.fragile&&row.slots[p.k]===p.id).length;
      changes+=row.slots.filter((id,k)=>id!==entry.slots[k]).length+Number(extra(row)!==extra(entry));
    }
    if(!changes||openings<minimum)return;
    const fit={...scheme,ships:scheme.ships.map(e=>replacements.get(e)||e)};
    const air=hulls.reduce((sum,h)=>sum+(replacements.has(h.entry)?0:h.original),match.power);
    // Keep contrasting representatives rather than forwarding all combinations.
    for(const [mode,score] of [[openings,doubles,-unsafe,spotters,air,-changes],
      [doubles,openings,-unsafe,air,spotters,-changes],[air,doubles,openings,-unsafe,spotters,-changes]].entries()){
      const key=total*3+mode,old=results.get(key),i=score.findIndex((v,j)=>v!==old?.score[j]);
      if(!old||i>=0&&score[i]>old.score[i])results.set(key,{fit,score});
    }
  }
  for(const [i,left] of hulls.entries())for(const a of left.plans){
    tryFit([a]);
    for(const right of hulls.slice(i+1))for(const b of right.plans)
      tryFit(a.positions.length>=b.positions.length?[a,b]:[b,a]);
  }
  return [...new Map([...results.values()].map(({fit})=>[JSON.stringify(fit.ships),fit])).values()];
}
module.exports={surfaceCoverFits};
