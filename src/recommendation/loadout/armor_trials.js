'use strict';
const {fullHpTarget}=require('../../domain/combat/combat_projection');
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {fixedTerm,hullStat,surfaceModes,surfacePower}=require('../../domain/combat/night_cutin');
const {sortieMultiplier}=require('../../domain/combat/sortie_bonus');
const {nativeNightCarrier,nightAviation,nightAircraftKind}=require('../../domain/combat/ship_mechanisms');
const {hasDuplicateShipFamily}=require('../context');
const {transfer}=require('../armored_carriers');
const {torpedoFits}=require('./armor_finishers');
const {equipmentForFleet}=require('./equipment_borrowing');
const {nightCarrierFits}=require('./night_carrier');

const carrier=t=>[7,11,18].includes(t);
const cutIn=t=>surfaceModes(t).some(m=>m.id==='torpedoDouble');
const ready=t=>t?.state==='ready'&&t.basePower>0;
function fixedShips(base,{lockedIds,lockedPositions,heldSlots=[]}){
  const fixed=new Set([base.scheme.ships[0].id,...lockedIds,...lockedPositions.values()]);
  for(const h of heldSlots)if(h&&(h.pin||Object.values(h.keep||{}).some(Boolean)))fixed.add(h.id);
  for(const p of base.scores.specialAttack?.participants||[])fixed.add(p.id);
  return fixed;
}

// Candidate generation only. Compare one activation-oriented alternative
// against the bonus-oriented fleet, without inventing an in-battle bonus.
// A term of 60 gives roughly half of the standard torpedo CI threshold.
const minTerm=60;
function cutInHull(row){
  const term=fixedTerm({...row,items:[]},false).term;
  const fire=hullStat(row,'api_houg',0),torpedo=hullStat(row,'api_raig',1);
  if(term==null||fire==null||!torpedo)return null;
  return {term,score:(fire+torpedo)*term};
}
function hullChoices(rows,roster,fixed,hasPlanes){
  const used=new Set(rows.map(r=>r.id)),torpedoes=[],decks=[];
  for(const [i,old] of rows.entries()){
    if(fixed.has(old.id))continue;
    const deck=carrier(old.stype);
    if(deck?(!hasPlanes||nativeNightCarrier(old.master)):![2,3,4,5,6].includes(old.stype))continue;
    const previous=deck?null:cutInHull(old);
    for(const row of roster){
      if(used.has(row.id)||row.available===false||row.sortieRestricted||fixed.has(row.id))continue;
      if(deck){
        if(!carrier(row.stype)||(old.stype===7)!==(row.stype===7)||!nativeNightCarrier(row.master))continue;
        decks.push({i,row,score:row.level||row.ship.api_lv});
      }else{
        if(old.stype!==row.stype&&!(old.stype===6&&row.stype===5))continue;
        const next=cutInHull(row);
        if(!next||next.term<minTerm||next.term<=(previous?.term??0))continue;
        torpedoes.push({i,row,score:next.score-(previous?.score??0)});
      }
    }
  }
  const top=list=>list.sort((a,b)=>b.score-a.score||a.row.id-b.row.id)
    .filter(({i,row})=>!hasDuplicateShipFamily(rows.with(i,row))).slice(0,2);
  return {torpedoes:top(torpedoes),decks:top(decks)};
}

function alternatives(store,base,opts){
  const {roster,inventory,automaticFilters,fit}=opts,{scheme}=base;
  const byId=new Map(roster.map(r=>[r.id,r])),rows=scheme.ships.map(s=>byId.get(s.id));
  if(rows.some(r=>!r))return [];
  const hasPlanes=rows.some(r=>carrier(r.stype))&&inventory.some(e=>
    ['attacker','bomber','fighter'].includes(nightAircraftKind({master:e.master,type:e.master?.api_type?.[2]})));
  const {torpedoes,decks}=hullChoices(rows,roster,fixedShips(base,opts),hasPlanes);
  const out=[];
  for(const [deck,choices] of [[false,torpedoes],[true,decks]]){
    nextHull:for(const {i,row} of choices){
      const stock=equipmentForFleet(inventory,rows.with(i,row),automaticFilters);
      const allowed=new Map(stock.map(e=>[e.id,e]));
      if(scheme.ships.some((s,j)=>i!==j&&s.slots.concat(s.ex).some(id=>id>0&&!allowed.has(id))))continue;
      const {entry}=transfer(store,scheme.ships[i],row,allowed);
      const swapped={...scheme,ships:scheme.ships.with(i,entry)};
      const qualifies=s=>{
        if(s.ships[i]?.id!==row.id)return false;
        const t=projectShip(store,row.id,s.ships[i]);
        return deck?ready(nightAviation(fullHpTarget(t),store)):cutIn(t);
      };
      const fits=deck?nightCarrierFits(store,swapped,stock,opts):torpedoFits(store,swapped,stock,opts).reverse();
      for(const proposal of [...fits,swapped]){
        if(!qualifies(proposal))continue;
        const candidate=fit({name:deck?'native-night':'luck-ci',scheme:proposal});
        if(!candidate||!qualifies(candidate.row.scheme))continue;
        out.push(candidate);
        break nextHull;
      }
    }
  }
  return out;
}

// Try both clearing escorts first and attacking before a finisher is
// disabled. Actual remaining HP and escorts are resolved by the matched
// whole-journey trials, never by an assumed night opening state.
function orders(store,base,opts){
  const {scheme}=base,fixed=fixedShips(base,opts),free=[];
  for(const entry of scheme.ships){
    if(fixed.has(entry.id))continue;
    const t=projectShip(store,entry.id,entry);
    const bonus=sortieMultiplier(opts.area,opts.node,t.master);
    let score=0;
    if(carrier(t.master.api_stype)){
      const night=nightAviation(fullHpTarget(t),store);
      if(ready(night))score=night.basePower;
    }else{
      const power=surfacePower(t,store),modes=surfaceModes(t);
      const mode=modes.find(m=>m.id==='torpedoDouble')||modes[0];
      score=(power.basePower||0)*(mode?.multiplier||1)+(power.fit||0);
    }
    free.push({entry,score:score*bonus});
  }
  if(free.length<2||!free.some(r=>r.score>0))return [];
  const out=[];
  for(const direction of [1,-1]){
    const sorted=free.slice().sort((a,b)=>direction*(a.score-b.score));
    let i=0;
    const ships=scheme.ships.map(s=>fixed.has(s.id)?s:sorted[i++].entry);
    if(ships.every((s,j)=>s===scheme.ships[j]))continue;
    out.push({name:direction===1?'finisher-late':'finisher-early',scheme:{...scheme,ships}});
  }
  return out;
}
module.exports={alternatives,orders,hullChoices};
