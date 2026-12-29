'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/land_base_economy_fixture');
const land=require('../../src/recommendation/land_base');
const {createLandBaseProposalCache}=require('../../src/application/land_base_proposal_cache');
const {model,strips}=require('../../src/ui/workbench/airbase_view');

function setup(){
  const {store}=fixture(),area='6-4';
  store.info.resources={steel:500};
  const b=store.info.airbase[0];
  store.info.airbase=[b];store.info.equips={};
  for(const s of b.api_plane_info)Object.assign(s,{api_slotid:0,api_count:0,api_state:0});
  for(const [id,distance,bomb] of [[199,3,15],[561,4,16],[200,2,11],[169],[180],[186],[187]]){
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:0};
    if(bomb)store.const.$equips[id]={api_id:id,api_name:'jet'+id,api_type:[0,0,57],api_distance:distance,api_baku:bomb,api_tyku:8};
  }
  const bases=land.sourceBases(store,area);
  bases[0].targets=['N','N'];bases[0].targetsLocked=true;
  return {store,input:{area,routeNodes:['N'],bases,scheme:{ships:[]}}};
}
test('automatic fitting compares mixed and conventional strikes without granting Ho229 a short route',()=>{
  const {store,input}=setup(),before=structuredClone(store);
  const candidates=land.aircraftAlternatives(store,input);
  const ids=candidates.map(bases=>bases[0].slots.map(s=>s.itemId));
  assert(ids.some(items=>items.includes(561)&&items.includes(199)));
  assert(ids.some(items=>items.includes(199)&&items.filter(id=>[169,180,186,187].includes(id)).length===3));
  assert(ids.some(items=>items.every(id=>[169,180,186,187].includes(id))));
  assert(candidates.every(bases=>land.validatePlan(store,{...input,bases}).valid));
  const held=land.aircraftAlternatives(store,{...input,scheme:{ships:[{slots:[199],ex:200}]}});
  assert(held.length&&held.every(bases=>bases[0].slots.every(s=>![199,200,561].includes(s.itemId))));
  assert.deepEqual(store,before);
});
test('template jets check both waves and cannot use Ho229 alone as a radius exemption',()=>{
  const {store,input}=setup();
  const alternatives=()=>land.aircraftAlternatives(store,{...input,useTemplates:true});
  const uses=id=>bases=>bases[0].slots.some(s=>s.itemId===id);
  const fits=alternatives();
  assert(fits.some(b=>uses(199)(b)&&uses(561)(b)));
  assert(fits.every(b=>!uses(561)(b)||uses(199)(b)||uses(200)(b)));
  assert(fits.every(bases=>land.validatePlan(store,{...input,bases}).valid));
  input.routeNodes=['J','N'];input.bases[0].targets=['J','N'];
  assert(alternatives().every(b=>![561,199,200].some(id=>uses(id)(b))));
  input.area='6-5';input.routeNodes=['M'];input.bases[0].targets=['M','M'];
  store.info.equips[311]={api_id:311,api_slotitem_id:311,api_level:0,api_alv:0};
  store.const.$equips[311]={api_id:311,api_type:[0,0,49],api_distance:8,api_saku:8,api_tyku:1};
  assert(alternatives().some(b=>uses(561)(b)&&uses(311)(b)));
});
test('a scout extends Ho229 when the target has no range exemption',()=>{
  const {store,input}=setup();
  input.area='6-5';input.routeNodes=['M'];input.bases[0].targets=['M','M'];
  const usesJet=b=>b[0].slots.some(s=>s.itemId===561);
  assert(!land.aircraftAlternatives(store,input).some(usesJet));
  store.info.equips[311]={api_id:311,api_slotitem_id:311,api_level:0,api_alv:0};
  store.const.$equips[311]={api_id:311,api_type:[0,0,49],api_distance:8,api_saku:8,api_tyku:1};
  const extended=land.aircraftAlternatives(store,input).find(usesJet);
  assert(extended&&extended[0].slots.some(s=>s.itemId===311));
  assert(land.validatePlan(store,{...input,bases:extended}).valid);
});
test('jet cost and the selected target radius are visible for a planned squadron',()=>{
  const {store,input}=setup();
  const candidate=land.aircraftAlternatives(store,input).find(bases=>bases[0].slots.some(s=>s.itemId===561));
  const view=model(store,input.area,candidate),team=view.bases[0];
  assert.equal(team.radii.N,2);
  assert.equal(team.air.jetSteel,110);
  const h=(type,props,...children)=>({type,props,children});
  const bar=strips(h,'icon',view,{});
  assert.match(JSON.stringify(bar),/110/);
});
test('changing steel invalidates the base proposal cache in the same live store',()=>{
  const {store,input}=setup();
  let reads=0;
  const cached=createLandBaseProposalCache(()=>({reads:++reads}));
  const {key}=require('../../src/application/workbench_combat_cache');
  const read=()=>key({store,landBases:input.bases,report:{valid:true,scheme:{ships:[{id:1}]},route:{area:input.area}},option:{nodes:['N']}});
  const original=read();assert(original);
  assert.equal(cached(store,input).reads,1);
  assert.equal(cached(store,input).reads,1);
  store.info.resources.steel=0;
  assert.notEqual(read(),original);
  assert.equal(cached(store,input).reads,2);
  assert.equal(land.nodesFor('6-4',['N'],store)[0].jetAssault,false);
});
