'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {airPower,projectShip}=require('../../domain/fleet/fleet_metrics');
const {shipLoS}=require('../../domain/fleet/line_of_sight');
const {fullHpTarget}=require('../../domain/combat/combat_projection');
const {nightAircraftKind,nightAviation}=require('../../domain/combat/ship_mechanisms');
const {deriveOwnNight}=require('../../domain/combat/combat_battle');
const {carrierModes}=require('../../domain/combat/jet_aviation');
const {jetCutInAllowed}=require('./carrier_policy');

const roles=['fighter','attacker','bomber'];
const crew=m=>Number(m?.api_type?.[2])===35&&/^夜間作戦航空要員(?:[+＋]熟練甲板員)?$/.test(String(m.api_name).replace(/\s/g,''));
const strike=t=>[7,8,57,58].includes(t);
const value=m=>Number(m.api_raig||0)+Number(m.api_baku||0)+Number(m.api_houg||0);

// One deck per alternative. Inventory is already scoped to the candidate's
// borrowing settings; validated manual holds may have been removed from it.
function nightCarrierFits(store,scheme,inventory,{heldSlots=[]}={}){
  const holds=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h]));
  const decks=scheme.ships.filter(e=>[7,11,18].includes(Number(ownedShipMaster(store,store.info.ships[e.id])?.api_stype)));
  if(!decks.length)return [];
  const stock=new Map(inventory.map(item=>[item.id,item])),used=new Set();
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const type=id=>Number(master(id)?.api_type?.[2]);
  const kind=id=>nightAircraftKind({type:type(id),master:master(id)});
  const legal=(entry,slot,id)=>{
    const source=stock.get(id)?.sourceShipId;
    try{return canEquip(store,entry.id,id,slot)&&(!source||source===entry.id||acceptsOtherSlot(store,entry.id,id,slot));}
    catch(_){return false;}
  };
  for(const entry of scheme.ships){
    const lock=holds.get(entry.id),ex=entry.ex??store.info.ships[entry.id].api_slot_ex;
    for(const [slot,id] of [...entry.slots.entries(),['ex',ex]]){
      const held=lock?.keep?.[slot],fixed=slot==='ex'?lock?.ex:lock?.slots?.[slot];
      if(held&&fixed!=null&&fixed!==id)return [];
      if(!(id>0))continue;
      if(used.has(id)||!held&&!stock.has(id)||!legal(entry,slot,id))return [];
      used.add(id);
    }
  }
  const pool={fighter:[],attacker:[],bomber:[],crew:[]};
  for(const [id,{master:m}] of stock){
    if(used.has(id))continue;
    const type=Number(m?.api_type?.[2]);
    if(![6,7,8,35].includes(type))continue;
    const role=crew(m)?'crew':nightAircraftKind({type,master:m});
    const item=store.info.equips[id];
    if(!pool[role]||!item)continue;
    const score=value(m)+Number(m.api_tyku||0)+Number(m.api_houm||0)+Number(item.api_alv||0)+Math.sqrt(item.api_level||0);
    pool[role].push({id,score});
  }
  for(const group of Object.values(pool))group.sort((a,b)=>b.score-a.score||a.id-b.id);
  const results=[];
  for(const entry of decks){
    const ship=store.info.ships[entry.id],sm=ownedShipMaster(store,ship),keep=holds.get(entry.id)?.keep||{};
    if(!Array.isArray(sm.api_maxeq))continue;
    const ex=entry.ex??ship.api_slot_ex,slots=entry.slots.slice();
    const remaining=slots.map((_,k)=>{
      const max=sm.api_maxeq[k],now=ship.api_onslot?.[k]??max;
      return Number.isInteger(max)&&Number.isInteger(now)?Math.max(0,Math.min(max,now)):0;
    });
    const positions=slots.map((_,k)=>k).filter(k=>!keep[k]&&!crew(master(slots[k]))&&
      (slots[k]<=0||[6,7,8,9,12,13,21,35,56,57,94].includes(type(slots[k]))));
    const live=slots.filter((id,k)=>remaining[k]&&roles.includes(kind(id)));
    const sample=live[0]??roles.map(role=>pool[role][0]?.id).find(Boolean);
    if(!sample)continue;
    // Probe innate eligibility with a real night plane and no crew. Do not
    // duplicate the remodel list or mistake a surface night attack for flight.
    const native=nightAviation(fullHpTarget(projectShip(store,entry.id,{slots:[sample],ex:-1})),store);
    const crews=[];
    if(native||[...slots,ex].some(id=>crew(master(id))))crews.push({});
    else for(const slot of [...positions,'ex']){
      if(slot==='ex'&&(keep.ex||!ship.api_slot_ex||[33,34,87].includes(store.info.equips[ex]?.api_slotitem_id)))continue;
      const item=pool.crew.find(i=>legal(entry,slot,i.id));
      if(item)crews.push({slot,id:item.id});
    }
    if(!crews.length)continue;
    const choices=positions.filter(k=>remaining[k]>0).map(k=>({k,groups:roles.map(role=>{
      const items=[];
      for(const {id} of pool[role])if(legal(entry,k,id)){
        items.push(id);if(items.length===(role==='fighter'?2:1))break;
      }
      return items;
    })}));
    // Cache the actual lower air contribution per instance/destination. Scout
    // and strike values here are preferences, not route or damage predictions.
    const cache=new Map();
    function stats(id,k){
      const key=k+':'+id;if(cache.has(key))return cache.get(key);
      const m=master(id),n=remaining[k],t=n&&Number(m?.api_type?.[0])!==21?type(id):0;
      const after={slots:slots.map((_,j)=>j===k?id:-1)};
      const air=id>0?airPower(store,[{id:entry.id,ship,master:sm,before:{slots:ship.api_slot},after}]).min||0:0;
      const role=kind(id);
      const row={type:t,air,los:Number(m?.api_saku||0),day:strike(t)?value(m)*Math.sqrt(n):0,night:n&&roles.includes(role)?role:null};
      cache.set(key,row);return row;
    }
    const base=slots.map(stats),shortlist=new Map();let safe;
    function consider(extra){
      const empty=slots.indexOf(-1);if(empty>=0&&slots.slice(empty).some(id=>id>0))return;
      const rows=slots.map(stats),types=rows.map(s=>s.type),night=rows.filter(s=>s.night);
      if(!night.length||!types.some(strike))return;
      const pattern=night.map(s=>s.night[0]).sort().join('');
      let edits=Number(extra!==ex),lost=0,delta=0,size=0,scout=0;
      for(const [k,row] of rows.entries()){
        if(row.night)size+=remaining[k];
        if(slots[k]===entry.slots[k])continue;
        edits++;if(strike(base[k].type))lost++;
        delta+=(row.air-base[k].air)*.5+(row.day-base[k].day)*.4;
        scout+=row.los-base[k].los;
      }
      if(!edits)return;
      const fba=carrierModes(types).includes('FBA'),pair=types.includes(7)&&types.includes(8);
      const utility=delta+Number(fba)*45+Number(pair)*20-edits*2;
      const score=size*3+utility+scout*3,conservative=utility+scout*3-edits*12-lost*80;
      const best=shortlist.get(pattern);
      if(score<=(best?.score??-Infinity)&&conservative<=(safe?.conservative??-Infinity))return;
      const fit={...entry,slots:slots.slice(),ex:extra};
      if(!jetCutInAllowed(store,{ships:[fit]},heldSlots))return;
      const row={fit,pattern,score,conservative,utility,scout};
      if(!best||score>best.score)shortlist.set(pattern,row);
      if(!safe||conservative>safe.conservative)safe=row;
    }
    // Only try one representative per role/slot, a second fighter for FFA,
    // and at most three new aircraft. Never displace a sister's gear.
    const picked=new Set();
    function place(start,crewSlot,extra){
      consider(extra);
      if(picked.size===3)return;
      for(let i=start;i<choices.length;i++){
        const {k,groups}=choices[i];if(k===crewSlot)continue;
        const old=slots[k];
        for(const group of groups){
          const id=group.find(id=>!picked.has(id));if(!id)continue;
          picked.add(id);slots[k]=id;place(i+1,crewSlot,extra);slots[k]=old;picked.delete(id);
        }
      }
    }
    for(const {slot,id} of crews){
      if(Number.isInteger(slot))slots[slot]=id;
      place(0,slot,slot==='ex'?id:ex);
      if(Number.isInteger(slot))slots[slot]=entry.slots[slot];
    }
    // Exact launch and CI power only on the bounded shortlist. Without
    // slotRemaining, deriveOwnNight deliberately treats survival as unknown.
    if(!safe)continue;
    const scout=fit=>shipLoS(store,projectShip(store,entry.id,{slots:fit.slots,ex:fit.ex})).equipmentContribution;
    const original=scout(entry);
    for(const row of new Set([...shortlist.values(),safe])){
      const read=deriveOwnNight(store,row.fit,{flagship:entry===scheme.ships[0],slotRemaining:remaining});
      if(read.mode!=='aviation'||read.available!==true||!(read.power>0))continue;
      let power=read.power,miss=1;
      for(const mode of read.modes){power+=miss*mode.rate*(mode.power-read.power);miss*=1-mode.rate;}
      const los=scout(row.fit)-original;
      results.push({...row,score:power+row.utility+3*(Number.isFinite(los)?los:row.scout)});
    }
  }
  results.sort((a,b)=>b.score-a.score);
  if(!results.length)return [];
  const conservative=results.reduce((a,b)=>a.conservative>=b.conservative?a:b);
  const selected=new Set([results[0],conservative]);
  for(const pair of ['af','bf']){
    const row=results.find(r=>r.pattern===pair);if(row)selected.add(row);
  }
  for(const row of results){if(selected.size>=4)break;selected.add(row);}
  return results.filter(row=>selected.has(row)).map(({fit})=>({...scheme,ships:scheme.ships.map(e=>e.id===fit.id?fit:e)}));
}
module.exports={nightCarrierFits};
