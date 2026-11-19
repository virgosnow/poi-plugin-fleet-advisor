'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {stats,draftStats}=require('../../src/application/models/ship_stats');
const asObject=rows=>Object.fromEntries(rows.map(row=>[row.label,row.value]));
function mogami(){
  const store=fixture(),ship=store.info.ships[1];
  Object.assign(ship,{api_ship_id:506,api_slot:[-1,-1,-1,-1],api_slot_ex:0,api_karyoku:[81,81],api_raisou:[90,90],
    api_taiku:[86,86],api_soukou:[78,78],api_kaihi:[77,77],api_taisen:[0,0],api_sakuteki:[80,80],api_lucky:[18,80]});
  store.const.$ships[506]={api_id:506,api_name:'最上改二特',api_ctype:9,api_stype:6,api_aftershipid:'0',api_slot_num:4};
  for(const [instance,id,name,type,level,values] of [
    [101,50,'20.3cm(3号)連装砲',2,0,{api_houg:10,api_tyku:4,api_houm:1}],
    [102,520,'試製20.3cm(4号)連装砲',2,2,{api_houg:11,api_tyku:4,api_houm:2,api_souk:1}],
    [103,410,'21号対空電探改二',13,0,{api_saku:7,api_tyku:7,api_houm:4,api_houk:4}]
  ]){
    store.info.equips[instance]={api_slotitem_id:id,api_level:level};
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,0],...values};
  }
  return store;
}
test('draft panels include raw equipment and actual Mogami gun-radar synergies without changing the game snapshot',()=>{
  const store=mogami(),original=JSON.stringify(store),empty={id:1,slots:[-1,-1,-1,-1],ex:-1};
  assert.deepEqual(draftStats(store,empty),stats(store.info.ships[1]));
  const withGun={...empty,slots:[101,-1,103,-1]},withBoth={...empty,slots:[101,102,103,-1]};
  assert.deepEqual(asObject(draftStats(store,withGun)),{火力:102,雷装:92,对空:105,装甲:79,对潜:0,索敌:89,回避:91,运:18});
  assert.deepEqual(asObject(draftStats(store,withBoth)),{火力:124,雷装:94,对空:115,装甲:80,对潜:0,索敌:89,回避:99,运:18});
  assert.equal(JSON.stringify(store),original);
});
test('draft removes the old equipment and blue bonuses before adding the new set, including extra slots',()=>{
  const store=mogami(),ship=store.info.ships[1],worn={id:1,slots:[101,102,103,-1],ex:-1};
  const displayed=asObject(draftStats(store,worn));
  for(const [label,key] of [['火力','api_karyoku'],['雷装','api_raisou'],['对空','api_taiku'],['装甲','api_soukou'],
    ['对潜','api_taisen'],['索敌','api_sakuteki'],['回避','api_kaihi']])ship[key]=[displayed[label],displayed[label]];
  ship.api_slot=worn.slots.slice();
  assert.deepEqual(draftStats(store,worn),stats(ship),'unchanged equipment keeps the game-observed values');
  assert.deepEqual(asObject(draftStats(store,{...worn,slots:[-1,-1,-1,-1]})),
    {火力:81,雷装:90,对空:86,装甲:78,对潜:0,索敌:80,回避:77,运:18});
  assert.deepEqual(asObject(draftStats(store,{...worn,slots:[101,102,-1,-1],ex:103})),displayed,
    'moving the same equipment to an expansion slot does not double count it');
});
test('missing equipment or uncovered bonuses do not invent projected values; observed luck stays available',()=>{
  const store=mogami(),ship=store.info.ships[1];
  const unknown=asObject(draftStats(store,{id:1,slots:[999,-1,-1,-1],ex:-1}));
  assert.equal(unknown.火力,null);assert.equal(unknown.对潜,null);assert.equal(unknown.运,18);
  store.info.equips[999]={api_slotitem_id:9999,api_level:0};
  store.const.$equips[9999]={api_id:9999,api_name:'未收录装备',api_type:[0,0,2,0],api_houg:5};
  assert.equal(asObject(draftStats(store,{id:1,slots:[999,-1,-1,-1],ex:-1})).火力,null);
  ship.api_slot=[999,-1,-1,-1];
  assert.deepEqual(draftStats(store,{id:1,slots:ship.api_slot.slice(),ex:-1}),stats(ship),
    'the observed panel remains usable even if bonus coverage is incomplete');
});
test('draft ASW includes raw sonar and its ship-specific bonus',()=>{
  const store=fixture(),ship=store.info.ships[1];ship.api_ship_id=894;ship.api_taisen=[40,40];
  store.const.$ships[894]={api_id:894,api_name:'test',api_ctype:1,api_stype:2,api_aftershipid:'0',api_slot_num:2};
  store.info.equips[101]={api_slotitem_id:19,api_level:0};store.const.$equips[19]={api_id:19,api_name:'sonar',api_type:[0,0,14,14],api_tais:4};
  assert.equal(asObject(draftStats(store,{id:1,slots:[101,-1],ex:-1})).对潜,45);
});
