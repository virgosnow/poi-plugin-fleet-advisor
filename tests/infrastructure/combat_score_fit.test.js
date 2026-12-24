'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {destroyerFitTable,fitChange}=require('../../src/domain/combat/gun_fit');
function table(){
  const rows=[];
  for(const coefficient of [0,3,4,5])for(let i=0;i<=6;i++){
    const total=coefficient*Math.sqrt(i);
    rows.push(total,total-coefficient*Math.sqrt(Math.max(0,i-1)));
  }
  return new Int32Array(Float64Array.from(rows).buffer);
}
function loadout(name,ctype,stype){
  const store=fixture();
  Object.assign(store.const.$ships[1],{api_name:name,api_ctype:ctype,api_stype:stype});
  const names=['5inch単装砲 Mk.30','5inch単装砲 Mk.30改','5inch単装砲 Mk.30改+GFCS Mk.37',
    '130mm B-13連装砲','QF 4.7inch砲 Mk.XII改','12cm単装砲改二','Other','Radar'];
  const ids=names.map((api_name,i)=>{
    const id=500+i;
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
    store.const.$equips[id]={api_id:id,api_name,api_type:[0,0,i===7?12:1,1]};
    return id;
  });
  return {store,ids};
}
test('offline fit increments match JS for mixed guns, ordinary and expansion positions',()=>{
  for(const [name,ctype,stype] of [['Fletcher改',91,2],['Samuel B. Roberts',91,2],['Janus',82,2],
    ['Ташкент改',10,2],['睦月改二',1,2],['Other',11,1]]){
    const {store,ids}=loadout(name,ctype,stype),context=destroyerFitTable(store,table());
    for(const old of ids)for(const next of ids)for(const slot of [0,'ex']){
      const entry={id:1,slots:[old,old,501,504,507],ex:old};
      const delta=context(entry,slot)(next);
      if(next===507||old===500)assert.equal(delta,null);
      else assert.equal(delta,fitChange(store,entry.id,entry,slot,next).delta);
    }
  }
});
test('unverified tables, unknown items and non-DD fits do not supply native increments',()=>{
  const {store}=loadout('Other',2,2),words=table(),entry={id:1,slots:[-1,999999],ex:-1};
  assert.equal(destroyerFitTable(store,words)(entry,0),null);
  assert.equal(destroyerFitTable(store,words.slice(1)),null);
  const bad=words.slice();bad[100]^=1;assert.equal(destroyerFitTable(store,bad),null);
  store.const.$ships[1].api_stype=3;assert.equal(destroyerFitTable(store,words)({...entry,slots:[-1]},0),null);
});
