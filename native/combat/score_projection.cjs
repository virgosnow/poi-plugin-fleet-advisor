'use strict';
const {check}=require('./score_rules.cjs');
const attack=require('../../src/domain/combat/attack_power');
const night=require('../../src/domain/combat/night_cutin');
const {nightFit}=require('../../src/domain/combat/equipment_bonuses');
const {projectShip}=require('../../src/domain/fleet/fleet_metrics');

// Only public master stats and numeric exception classes cross the pipe. Use
// the original classifiers at one star so alias lists stay in the domain.
function equipmentStats(master,type){
  const raw=['api_houg','api_raig','api_houk','api_souk'].map(k=>k in master?master[k]:0);
  if('api_baku' in master&&(!Number.isInteger(master.api_baku)||Math.abs(master.api_baku)>1024))return null;
  if(!raw.every(x=>Number.isInteger(x)&&Math.abs(x)<=1024))return null;
  const probe={master,type,instance:{api_level:1}},day=attack.dayImprovement(probe),dark=night.nightImprovement(probe);
  const flags=(day===1.5&&type!==3&&type!==38?1:0)|(type===4&&dark===.2?2:0)|(type===4&&dark===.3?4:0)|
    (type===7&&day===0?8:0)|(type===17&&/缶/.test(master.api_name||'')?16:0);
  return [...raw,flags];
}
function qualifySlots(store,c,words){
  check(words.length===c.groups.length*8);
  const values=new Float64Array(words.slice().buffer);
  for(const [i,[id,star,type]] of c.groups.entries()){
    if(!c.stats[i])continue; // Invalid raw stats: no projection for this group.
    const master=store.const.$equips[id],item={master,type,instance:{api_level:star}};
    const expected=[attack.dayImprovement(item),night.nightImprovement(item),
      type===14||type===40||type===17&&/缶/.test(master.api_name||'')?1.5*Math.sqrt(star):0,
      type===5||type===21?1.2*Math.sqrt(star):type===32?.2*star:0];
    for(let k=0;k<4;k++)check(Object.is(values[i*4+k],expected[k]));
  }
  return values;
}
const validSlot=id=>Number.isSafeInteger(id)&&id>=-1;
const first=a=>Array.isArray(a)?a[0]:a;
const scalar=a=>Number.isSafeInteger(first(a))&&Math.abs(first(a))<=65535;
function baseStats(target){
  const {ship}=target,fire=night.hullStat(target,'api_houg',0),torpedo=night.hullStat(target,'api_raig',1);
  if(!scalar(ship.api_maxhp)||first(ship.api_maxhp)<=0||!scalar(fire)||!scalar(torpedo)||!scalar(ship.api_karyoku)||!scalar(ship.api_raisou)||
    !scalar(ship.api_soukou)||ship.api_kaihi!=null&&!scalar(ship.api_kaihi))return null;
  let fp=fire,tp=torpedo;
  const permanent=ship.api_sp_effect_items||[];
  if(!Array.isArray(permanent)||permanent.length>32)return null;
  for(const item of permanent){
    if(!item)return null;
    const a=item.api_houg??0,b=item.api_raig??0;
    if(!Number.isInteger(a)||!scalar(a)||!Number.isInteger(b)||!scalar(b))return null;
    fp+=a;tp+=b;
  }
  return {fp,tp};
}

// Per-lane, per-immutable-recommendation memo. Hull type x equipment rows can
// be shared across copies; panel baselines and aircraft retention cannot.
function projectionProvider(store,c,hulls,group,values,multiplier,count,{cache,baselines,slots}){
  function row(h,g){
    const key=h.base+g;
    let rows=slots.get(h.data);
    if(!rows){rows=new Map();slots.set(h.data,rows);}
    let slot=rows.get(key);
    if(slot){count('slotHits');return slot;}
    const at=h.offsets[key],d=h.data;
    slot={fire:d[at+8],torpedo:d[at+9],avoid:d[at+10],armor:d[at+11],blueTorpedo:d[at+1],
      bomber:d[at+7],accuracy:d[at+4],day:values[g*4],night:values[g*4+1],evasion:values[g*4+2],
      torpedoImprovement:values[g*4+3],features:d.subarray(at+13,d[at+12])};
    count('slotBuilds');rows.set(key,slot);return slot;
  }
  // Accumulate in slot order for exact JS floating-point addition. Never
  // subtract a rounded improvement when replacing or moving a piece of gear.
  function outfit(h,groups){
    let fire=0,torpedo=0,avoid=0,armor=0,day=0,dark=0,evasion=0,torpedoImprovement=0,blueTorpedo=0,bomber=0,accuracy=0;
    const features=new Map();
    for(const g of groups){
      if(g<0)continue;
      const slot=row(h,g);
      fire+=slot.fire;torpedo+=slot.torpedo;avoid+=slot.avoid;armor+=slot.armor;
      day+=slot.day;dark+=slot.night;evasion+=slot.evasion;torpedoImprovement+=slot.torpedoImprovement;
      blueTorpedo+=slot.blueTorpedo;bomber+=slot.bomber;accuracy+=slot.accuracy;
      for(const packed of slot.features){
        const j=packed>>15,f=packed&32767,rule=c.rules[j],before=features.get(j)||0;
        features.set(j,before+f);
        if(!before)continue;
        const n=multiplier(rule,before+f)-multiplier(rule,before)-multiplier(rule,f);
        if(!n)continue;
        const v=rule.values;
        fire+=n*v[0];torpedo+=n*v[1];avoid+=n*v[3];armor+=n*v[5];
        blueTorpedo+=n*v[1];bomber+=n*v[7];accuracy+=n*v[4];
      }
    }
    return {fire,torpedo,avoid,armor,day,dark,evasion,torpedoImprovement,blue:{known:true,torpedo:blueTorpedo,bomber,accuracy}};
  }
  function groupsFor(ids){
    const groups=[];
    for(const id of ids){
      if(!validSlot(id))return null;
      const g=id>0?group(id):-1;
      if(g!==-1&&!c.stats[g])return null;
      groups.push(g);
    }
    return groups;
  }
  const miss=()=>{count('projectionMisses');return null;};
  return (entry,build)=>{
    const ship=store.info.ships[entry.id],h=hulls.get(ship?.api_ship_id);
    if(!h||!Number.isSafeInteger(entry.id)||!Array.isArray(entry.slots)||entry.slots.length>5||!validSlot(entry.ex))return miss();
    const ids=[...entry.slots,entry.ex],groups=groupsFor(ids);
    if(!groups)return miss();
    let base=baselines.get(entry.id);
    if(!base){
      const target=projectShip(store,entry.id),old=[...target.before.slots,target.before.ex],stats=baseStats(target);
      const current=old.filter(i=>i>0);
      if(!stats||old.length>6||new Set(current).size!==current.length)return miss();
      const worn=groupsFor(old);if(!worn)return miss();
      base={...stats,old,identity:current.sort((a,b)=>a-b).join(','),worn:outfit(h,worn)};
      baselines.set(entry.id,base);
    }
    const occupied=ids.filter(i=>i>0);
    if(new Set(occupied).size!==occupied.length)return miss();
    const same=base.identity===occupied.sort((a,b)=>a-b).join(',');
    let retained=0;
    for(let i=0;i<entry.slots.length;i++)if(ids[i]===base.old[i])retained|=1<<i;
    // The search snapshot is immutable; distinguish edited departure readings
    // too, as route preflight may re-evaluate HP, morale and depleted planes.
    const key=`${entry.id}:${groups.join(',')}:${+same}:${retained}:${ship.api_nowhp}:${ship.api_cond}:${ship.api_onslot}`;
    const cached=cache.get(key);
    if(cached){count('projectionHits');return cached;}
    const target=projectShip(store,entry.id,{slots:entry.slots,ex:entry.ex});
    const fitted=outfit(h,groups),fp=same?first(ship.api_karyoku):base.fp+fitted.fire,
      tp=same?first(ship.api_raisou):base.tp+fitted.torpedo;
    const result=build(store,entry,{target,armor:Math.max(0,first(ship.api_soukou)-base.worn.armor+fitted.armor),
      evasion:Math.max(0,first(ship.api_kaihi)-base.worn.avoid+fitted.avoid),torpedoEvasionBonus:fitted.evasion,
      fire:{value:fp+fitted.day,fit:nightFit(target)},torpedo:{value:tp},torpedoImprovement:fitted.torpedoImprovement,
      nightBase:{basePower:fp+tp+fitted.dark,blue:fitted.blue}});
    count('projectionBuilds');
    if(cache.size>=4096)cache.delete(cache.keys().next().value);
    cache.set(key,result);return result;
  };
}
module.exports={equipmentStats,qualifySlots,projectionProvider};
