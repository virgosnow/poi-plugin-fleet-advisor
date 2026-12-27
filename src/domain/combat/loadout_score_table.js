'use strict';
// Read-only numeric projection for one immutable search. A row belongs to a
// hull master and an equipment master/star pair, never to an owned instance.
const blue=require('../../../data/combat_bonuses.json'),asw=require('../../../data/asw_bonuses.json');
const {shipAncestors,matchesShip,matchesClass,matchesBase,combatRadars}=require('./equipment_bonuses');
const {aswRadar}=require('./opening_asw');
const {destroyerFitTable}=require('./gun_fit');
const fields=['firePower','torpedo','antiAir','avoid','accuracy','armor','asw'];
const maxShip=Math.min(blue.maxShipId,asw.maxShipId),maxItem=Math.min(blue.maxEquipmentId,asw.maxEquipmentId);
const MAX_GROUPS=4096,MAX_ROWS=262144,MAX_INTERACTIONS=2097152;
const radars=[...Object.values(combatRadars),aswRadar];
const common=['ids','types','shipId','shipClass','shipCountry','shipBase','shipType','remodel','num','requiresId','requiresType','requiresSR'];
function compileRules(){
  const rules=[];
  for(const data of [blue,asw]){
    const allowed=new Set(data===blue?[...common,...fields.slice(0,6),'bomber','scout','requiresIdNum','requiresIdLevel','requiresId2','requiresIdLevel2','requiresAR','requiresAccR']:[...common,'asw']);
    for(const r of data.rules){
      // Unknown conditions must fall back to direct evaluation.
      if(Object.keys(r).some(key=>!allowed.has(key))||!!r.ids===!!r.types)return null;
      const values=fields.map(key=>r[key]??0);
      if(!values.some(Boolean))continue;
      const predicates=Object.keys(combatRadars).filter(key=>r[key]).map(key=>data===asw?aswRadar:combatRadars[key]);
      const required=predicates.length+Number(!!r.requiresType)+Number(!!r.requiresId2);
      if(required>3||values.some(v=>!Number.isInteger(v)||Math.abs(v)>100))return null;
      const dynamic=!!(r.num||r.requiresId||required);
      rules.push({r,values,predicates,required,dynamic});
    }
  }
  return rules.length<=4096?rules:null;
}
const rules=compileRules();

// An item contributes one bit per condition. Six flags fit in Uint16;
// accumulated counts use three bits each for up to five slots plus expansion.
// Each radar property is independent and one item may satisfy several.
const FITTED=1,PARTNER=8,IMPROVED=64,REQUIRED=[512,4096,32768];
function multiplier({r,required},counts){
  const n=counts&7;
  if(!n||n<(r.num||1))return 0;
  if(r.requiresId&&(((counts>>3)&7)<(r.requiresIdNum||1)||!(counts&(7*IMPROVED))))return 0;
  for(let i=0;i<required;i++)if(!(counts&(7*REQUIRED[i])))return 0;
  return r.num?1:n;
}
function groupKey(item){
  const id=item?.api_slotitem_id,star=item?.api_level;
  return Number.isInteger(id)&&id>0&&id<=maxItem&&Number.isInteger(star)&&star>=0&&star<=10?id*11+star:null;
}
function traits(master,id){
  const type=master?.api_type?.[2],icon=master?.api_type?.[3];
  if(master?.api_id!==id||!Number.isInteger(type)||type<=0||type>255||!Number.isInteger(icon)||
    master.api_tais!=null&&(!Number.isFinite(master.api_tais)||master.api_tais<0))return null;
  if([12,13,93].includes(type)&&![master.api_saku,master.api_houm,master.api_tyku].every(Number.isFinite)||
    icon===11&&!Number.isFinite(master.api_saku))return null;
  const mask=radars.reduce((bits,test,i)=>test({type,master})?bits|1<<i:bits,0);
  return {type,mask};
}
function hullFor(ships,id){
  const m=ships[id];
  if(!Number.isInteger(id)||id<=0||id>maxShip||m?.api_id!==id||!Number.isInteger(m.api_stype)||m.api_stype<=0||
    !Number.isInteger(m.api_ctype)||m.api_ctype<0||m.api_aftershipid==null||!Number.isInteger(Number(m.api_aftershipid)))return null;
  const ancestors=shipAncestors(ships,id);
  if(ancestors.size>256)return null;
  return {id,type:m.api_stype,ctype:m.api_ctype,ancestors};
}
function shared(ArrayType,length){return new ArrayType(new SharedArrayBuffer(length*ArrayType.BYTES_PER_ELEMENT));}
function catalog(store){
  const keys=new Set();
  for(const item of Object.values(store.info.equips)){
    const key=groupKey(item);
    if(key===null||keys.has(key)||!traits(store.const.$equips[item.api_slotitem_id],item.api_slotitem_id))continue;
    keys.add(key);
    if(keys.size>MAX_GROUPS)return null;
  }
  if(!keys.size)return null;
  const groups=shared(Uint16Array,keys.size),types=shared(Uint8Array,keys.size),masks=shared(Uint8Array,keys.size);
  groups.set([...keys]);
  const byId=new Map(),byType=new Map(),byRadar=new Map();
  function add(index,key,i){if(!index.has(key))index.set(key,[]);index.get(key).push(i);}
  for(const [i,key] of groups.entries()){
    const id=Math.floor(key/11),{type,mask}=traits(store.const.$equips[id],id);
    types[i]=type;masks[i]=mask;
    add(byId,id,i);add(byType,type,i);
    for(const [bit,test] of radars.entries())if(mask&1<<bit)add(byRadar,test,i);
  }
  // Join equipment to rules only once, even when later seeds add more hulls.
  const joined=[],matches=(index,list)=>list?.flatMap(k=>index.get(k)||[])||[];
  for(const [index,rule] of rules.entries()){
    const {r,predicates}=rule,features=new Map();
    const mark=(i,flag)=>features.set(i,(features.get(i)||0)|flag);
    for(const i of r.ids?matches(byId,r.ids):matches(byType,r.types))if(groups[i]%11>=(r.remodel||0))mark(i,FITTED);
    if(!features.size)continue;
    for(const i of matches(byId,r.requiresId))mark(i,PARTNER|(groups[i]%11>=(r.requiresIdLevel||0)?IMPROVED:0));
    let condition=0;
    for(const test of predicates){
      const flag=REQUIRED[condition++];
      for(const i of byRadar.get(test)||[])mark(i,flag);
    }
    if(r.requiresType){
      const flag=REQUIRED[condition++];
      for(const i of matches(byType,r.requiresType))mark(i,flag);
    }
    if(r.requiresId2)for(const i of matches(byId,r.requiresId2)){
      if(groups[i]%11>=(r.requiresIdLevel2||0))mark(i,REQUIRED[condition]);
    }
    joined.push({index,rule,features});
  }
  return {columns:{groups,types,masks},joined};
}
function generate({columns,joined},hulls,remaining){
  const width=columns.groups.length,rows=width*hulls.length;
  const totals=shared(Int32Array,rows*fields.length),offsets=shared(Uint32Array,rows+1);
  const sparse=new Array(rows);
  let size=0;
  for(const {index,rule,features} of joined){
    const {r,values,dynamic}=rule;
    for(const [h,{id,type,ctype,ancestors}] of hulls.entries()){
      if(!matchesShip(r,id,type)||!matchesClass(r,ctype)||!matchesBase(r,ancestors))continue;
      for(const [i,flags] of features){
        const row=h*width+i;
        if(dynamic){
          if(++size>remaining)return null;
          (sparse[row]??=[]).push(index,flags);
        }
        if(multiplier(rule,flags))for(let k=0;k<fields.length;k++)totals[row*fields.length+k]+=values[k];
      }
    }
  }
  const interactions=shared(Uint16Array,size*2);
  for(let i=0;i<rows;i++){
    if(sparse[i])interactions.set(sparse[i],offsets[i]);
    offsets[i+1]=offsets[i]+(sparse[i]?.length||0);
  }
  const forms=hulls.map(({id,type,ctype,ancestors})=>Object.freeze([id,type,ctype,...ancestors]));
  return Object.freeze({forms:Object.freeze(forms),totals,offsets,interactions});
}
function createScoreTable(store){
  let c,descriptor=null,remaining=MAX_INTERACTIONS;
  const seen=new Set();
  function prepare(items){
    if(!rules||typeof SharedArrayBuffer==='undefined'||!store?.info?.ships||!store.info.equips||!store.const?.$ships||!store.const.$equips||!Array.isArray(items))return null;
    try{
      const hulls=[];
      for(const ids of items)for(const instance of ids){
        const id=store.info.ships[instance]?.api_ship_id;
        if(seen.has(id))continue;
        const hull=hullFor(store.const.$ships,id);
        if(hull){seen.add(id);hulls.push(hull);}
      }
      if(!hulls.length)return descriptor;
      if(c===undefined)c=catalog(store);
      if(!c||seen.size*c.columns.groups.length>MAX_ROWS)return descriptor;
      const block=generate(c,hulls,remaining);
      if(!block)return descriptor;
      remaining-=block.interactions.length/2;
      const blocks=Object.freeze([...(descriptor?.blocks||[]),block]);
      descriptor=Object.freeze({...c.columns,blocks});
      return descriptor;
    }catch(_){return null;}
  }
  return {prepare};
}

// Workers receive cloned views of the same immutable buffers. Check only the
// local facts needed by the rows; no inventory ownership crosses this boundary.
function bindScoreTable(store,{groups,types,masks,blocks}){
  if(!rules||!(groups instanceof Uint16Array)||!Array.isArray(blocks)||!blocks.length)return null;
  const width=groups.length,index=new Map(),hulls=new Map();
  for(const [i,key] of groups.entries()){
    const id=Math.floor(key/11),local=traits(store.const.$equips[id],id);
    if(local&&local.type===types[i]&&local.mask===masks[i])index.set(key,i);
  }
  for(const {forms,totals,offsets,interactions} of blocks){
    const rows=forms.length*width;
    if(totals.length!==rows*fields.length||offsets.length!==rows+1||offsets[rows]!==interactions.length)return null;
    for(const [h,[id,type,ctype,...bases]] of forms.entries()){
      const local=hullFor(store.const.$ships,id);
      if(local&&local.type===type&&local.ctype===ctype&&local.ancestors.size===bases.length&&bases.every(b=>local.ancestors.has(b)))
        hulls.set(id,{base:h*width,totals,offsets,interactions});
    }
  }
  const fit=destroyerFitTable(store),group=id=>index.get(groupKey(store.info.equips[id]));
  return (entry,slot,dayFit)=>{
    const ship=store.info.ships[entry.id],hull=hulls.get(ship?.api_ship_id);
    if(!hull||!Array.isArray(entry.slots)||entry.slots.length>5||
      slot!=='ex'&&(!Number.isInteger(slot)||slot<0||slot>=entry.slots.length))return null;
    const {base,totals,offsets,interactions}=hull,counts=new Map();
    for(let i=0;i<=entry.slots.length;i++){
      const ex=i===entry.slots.length;
      if((ex?'ex':i)===slot)continue;
      const id=ex?entry.ex??ship.api_slot_ex:entry.slots[i];
      if(!(id>0))continue;
      const g=group(id);if(g===undefined)return null;
      const row=base+g;
      for(let j=offsets[row];j<offsets[row+1];j+=2){
        const rule=interactions[j];counts.set(rule,(counts.get(rule)||0)+interactions[j+1]);
      }
    }
    const changes=new Int32Array(fields.length);
    function bonuses(id){
      const g=group(id);if(g===undefined)return null;
      const row=base+g;
      for(let k=0;k<fields.length;k++)changes[k]=totals[row*fields.length+k];
      if(counts.size)for(let j=offsets[row];j<offsets[row+1];j+=2){
        const index=interactions[j],before=counts.get(index);
        if(!before)continue;
        const rule=rules[index],flags=interactions[j+1];
        // The single-item row already includes any standalone contribution.
        const delta=multiplier(rule,before+flags)-multiplier(rule,before)-multiplier(rule,flags);
        if(delta)for(let k=0;k<fields.length;k++)changes[k]+=delta*rule.values[k];
      }
      return changes;
    }
    return {bonuses,fit:dayFit?fit(entry,slot):null};
  };
}
module.exports={createScoreTable,bindScoreTable};
