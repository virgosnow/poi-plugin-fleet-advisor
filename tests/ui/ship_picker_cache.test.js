'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const W=require('../../src/ui/workbench/workbench_model');
const {createShipPickerCache}=require('../../src/ui/workbench/ship_picker_cache');

test('prepared candidates preserve selection rules and rebuild after in-place roster changes',()=>{
  const store=fixture(),cache=createShipPickerCache(),selection={kind:'normal',filters:{minLevel:90,excludeUnremodeled:true}};
  const before=JSON.stringify(store),first=cache.get(store,selection);
  assert.equal(cache.get(store,selection),first,'unchanged roster is reused');
  const slots=[W.entry(store,2),W.entry(store,3)];
  for(const [index,search,scope] of [[0,'','all'],[1,'测试','similar'],[0,'不存在','all']])
    assert.deepEqual(W.replacementCandidates(store,slots,index,search,scope,selection,first),
      W.replacementCandidates(store,slots,index,search,scope,selection));
  assert.equal(JSON.stringify(store),before);
  store.info.ships[2].api_lv=1;store.info.ships[2].api_cond=12;
  const changed=cache.get(store,selection);assert.notEqual(changed,first);
  assert.equal(changed.find(row=>row.id===2).level,1);assert.equal(changed.find(row=>row.id===2).cond,12);
  assert(changed.find(row=>row.id===2).preferenceReasons.some(reason=>reason.includes('等级')));
  store.info.fleets[1].api_ship=[2];store.info.fleets[1].api_mission=[1,1];
  const away=cache.get(store,selection);assert.notEqual(away,changed);assert.equal(away.find(row=>row.id===2).unavailable,'远征中');
  store.info.fleets[1].api_mission=[0,0];store.info.repairs.push({api_ship_id:2});
  const repair=cache.get(store,selection);assert.notEqual(repair,away);assert.equal(repair.find(row=>row.id===2).unavailable,'修理中');
  store.const.$ships[2].api_name='更改舰名';
  assert.notEqual(cache.get(store,selection),repair,'in-place master updates also invalidate the roster');
  const other=cache.get(store,{kind:'expedition',filters:{minLevel:0}});
  assert(!other.find(row=>row.id===2).preferenceReasons.some(reason=>reason.includes('等级')));
});

test('picker removes ordinary and expansion slot stats and their synergies, and tracks live updates',()=>{
  const store=fixture(),cache=createShipPickerCache(),ship=store.info.ships[1];
  Object.assign(ship,{api_ship_id:506,api_nowhp:12,api_maxhp:60,api_slot:[101,102,-1,-1],api_slot_ex:103,
    api_karyoku:[124,81],api_raisou:[94,90],api_taiku:[115,86],api_soukou:[80,78],api_kaihi:[99,77],
    api_taisen:[0,0],api_sakuteki:[89,80],api_lucky:[18,80]});
  store.const.$ships[506]={api_id:506,api_name:'最上改二特',api_ctype:9,api_stype:6,api_aftershipid:'0',api_slot_num:4};
  for(const [instance,id,type,level,values] of [
    [101,50,2,0,{api_houg:10,api_tyku:4}],[102,520,2,2,{api_houg:11,api_tyku:4,api_souk:1}],
    [103,410,13,0,{api_saku:7,api_tyku:7,api_houm:4,api_houk:4}]]){
    store.info.equips[instance]={api_slotitem_id:id,api_level:level};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,0],...values};
  }
  const read=()=>cache.get(store,{kind:'normal'}).find(row=>row.id===1).bare;
  const before=JSON.stringify(store),initial=read();
  assert.deepEqual(initial,{耐久:60,火力:81,雷装:90,对空:86,装甲:78,对潜:0,索敌:80,回避:77,运:18});
  assert.equal(JSON.stringify(store),before);
  store.info.equips[200]={api_slotitem_id:50,api_level:0};assert.equal(read(),initial);
  ship.api_karyoku[0]++;assert.equal(read().火力,82);
  store.const.$equips[50].api_houg++;assert.equal(read().火力,81);
  const updated=read();store.info.equips[102].api_level=0;assert.notEqual(read(),updated);
  ship.api_slot_ex=999;assert.equal(read().火力,null);assert.equal(read().对潜,null);
  ship.api_slot_ex=0;assert.equal(read().索敌,89);
});

test('bare stats prefer hull plus modernization and permanent gains even with unrecognized gear',()=>{
  const store=fixture(),cache=createShipPickerCache(),ship=store.info.ships[1],master=store.const.$ships[1];
  Object.assign(master,{api_houg:[10,30],api_raig:[36,84],api_tyku:[3,14],api_souk:[4,18]});
  Object.assign(ship,{api_slot:[999,-1],api_raisou:[114,84],api_kyouka:[9,48,0,14],api_sp_effect_items:[{api_houg:2}]});
  const read=()=>cache.get(store,{kind:'normal'}).find(row=>row.id===1).bare;
  assert.deepEqual([read().火力,read().雷装,read().对空,read().装甲,read().索敌],[21,84,3,18,null]);
  ship.api_kyouka[0]++;assert.equal(read().火力,22);
  master.api_raig[0]--;assert.equal(read().雷装,83);
  ship.api_sp_effect_items[0].api_houg++;assert.equal(read().火力,23);
});

test('ship name sorting follows game master order, remodels, level and owned id',()=>{
  const store=fixture(),cache=createShipPickerCache(),selection={kind:'normal'};
  const {compareShipRows}=require('../../src/ui/components/ship_picker');
  for(const [id,name,sortId,level] of [[1,'榛名改二',1036,99],[2,'比叡改二',1026,80],[3,'霧島改二',1046,90],
    [4,'金剛改二丙',1017,98],[5,'金剛改二',1016,50],[6,'金剛改二',1016,60],[7,'金剛改二',1016,60],[8,'未知',null,120]]){
    Object.assign(store.const.$ships[id],{api_name:name,api_sort_id:sortId,api_sortno:id});
    store.info.ships[id].api_lv=level;
  }
  const ids=sort=>cache.get(store,selection).slice().sort((a,b)=>compareShipRows(a,b,sort)).map(r=>r.id);
  assert.deepEqual(ids('name'),[6,7,5,4,2,1,3,8]);
  assert.deepEqual(ids('name-desc'),[3,1,2,4,6,7,5,8]);
  store.const.$ships[8].api_sort_id=1011;
  assert.deepEqual(ids('name'),[8,6,7,5,4,2,1,3]);
});

test('prepared roster responds to draft duplicates without rebuilding the roster',()=>{
  const store=fixture(),cache=createShipPickerCache(),selection={kind:'normal'},rows=cache.get(store,selection);
  store.const.$ships[3].api_yomi=store.const.$ships[2].api_yomi='same-family';
  const updated=cache.get(store,selection),slots=[W.entry(store,2),null];assert.notEqual(updated,rows);
  const blocked=W.replacementCandidates(store,slots,1,'','all',selection,updated).find(row=>row.id===3);
  const replace=W.replacementCandidates(store,slots,0,'','all',selection,updated).find(row=>row.id===3);
  assert.equal(blocked.unavailable,'同舰已编入');assert.notEqual(replace.unavailable,'同舰已编入');
  assert.equal(cache.get(store,selection),updated);
});

test('cached candidates defer portrait resolution until a card is rendered',()=>{
  const store=fixture(),view=require('../../src/ui/models/presentation_model'),original=view.portraitUrl;let calls=0;
  try{view.portraitUrl=()=>{calls++;return 'portrait';};
    const rows=createShipPickerCache().get(store,{kind:'normal'});
    assert(rows.length>0);assert.equal(calls,0);assert(rows.every(row=>row.portrait===null));
    W.roster(store);assert(calls>0,'other roster callers keep their normal portrait behavior');
  }finally{view.portraitUrl=original;}
});

test('ship picker entry animation respects reduced motion and defers offscreen rendering',()=>{
  const styles=require('../../src/ui/workbench/workbench_styles');
  assert.match(styles,/@media\(prefers-reduced-motion:no-preference\)\{\.paa-wb-popup-shade\[data-picker=ship\]/);
  assert.match(styles,/\.paa-wb-popup\[data-picker=ship\] \.paa-wb-popup-list>button\{content-visibility:auto/);
});
