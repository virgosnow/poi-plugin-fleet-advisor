'use strict';
const {normalizeName}=require('../../shared/name_matching');

// Only compare conventional remodel stages within the same name. Conversion
// branches, renames and exact-ID rules require a separate quest permission.
const form=/^(.+)改([二三四]?)([甲乙丙丁戊重特侦补哨袭护战]|护\(六式\))?$/;
const rank={'':1,二:2,三:3,四:4};
function ordinaryForm(wanted,name){
  if(!wanted||!name)return false;
  if(name===wanted||name.startsWith(wanted)&&/^[甲乙丙丁戊重特]$/.test(name.slice(wanted.length)))return true;
  const current=name.match(form);
  if(!current)return false;
  if(current[1]===wanted)return true;
  const requested=wanted.match(form);
  return !!requested&&!requested[3]&&requested[1]===current[1]&&rank[current[2]]>=rank[requested[2]];
}

// Some practice and limited tasks supply only names. Index the public master
// table once, never scan it per candidate or keep an owned fleet in a cache.
const nameIndexes=new WeakMap();
function masterIdsForName(masters,name){
  let index=nameIndexes.get(masters);
  if(!index){
    index=new Map();
    for(const [id,master] of Object.entries(masters)){
      if(!master?.api_name?.includes('改'))continue;
      const key=normalizeName(master.api_name);
      if(!index.has(key))index.set(key,[]);
      index.get(key).push(Number(id));
    }
    nameIndexes.set(masters,index);
  }
  return index.get(name)||[];
}

// The exact rules and their IDs stay intact for evaluation and API callers.
// Follow the live master chain for display only, stopping at a conversion loop.
function shipFormLabel(selector,masters){
  const {name,masterIds}=selector;
  if(!name||selector.exactMasterIds||!masters)return name;
  if(!name.includes('改')&&!(masterIds?.length>1))return name;
  const wanted=normalizeName(name),minimum=form.test(wanted),names=new Set([name]),seen=new Set();
  for(const id of masterIds||masterIdsForName(masters,wanted)){
    const label=masters[id]?.api_name;
    if(label&&(minimum||!ordinaryForm(wanted,normalizeName(label))))names.add(label);
    if(!minimum)continue;
    for(let next=Number(masters[id]?.api_aftershipid);next&&!seen.has(next);next=Number(masters[next]?.api_aftershipid)){
      seen.add(next);
      const later=masters[next]?.api_name;
      if(later&&ordinaryForm(wanted,normalizeName(later)))names.add(later);
    }
  }
  return [...names].join('／');
}
function alternativeLabels(options,render,masters){
  const labels=options.map(s=>render(s,masters));
  // Deduplicate explicit alternatives already covered by a minimum stage.
  // Composite conditions and negations must remain intact.
  return options.every(s=>s.kind==='ship')?[...new Set(labels.flatMap(label=>label.split('／')))].join('／'):labels.join('／');
}

// Imported factory conditions repeat secretary IDs in both the fleet and
// equipped-slot predicates. Extend only the reviewed minimum forms, never
// the reverse direction of a conversion or an equipment master ID.
const factoryUpgrades=new Map([
  [88,[554]],       // 日向改
  [145,[961]],      // 時雨改二
  [158,[751]],      // 川内改二
  [426,[1035,1040]], // 吹雪改二
  [488,[750]],      // 由良改二
  [578,[744]]       // 朝霜改二
]);
function factoryShipIds(ids){
  if(!ids?.some(id=>factoryUpgrades.has(id)))return ids;
  return [...new Set(ids.flatMap(id=>[id,...(factoryUpgrades.get(id)||[])]))];
}
module.exports={ordinaryForm,shipFormLabel,alternativeLabels,factoryShipIds};
