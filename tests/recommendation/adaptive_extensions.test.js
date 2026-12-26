'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {context}=require('../../src/recommendation/context');
const {extensions}=require('../../src/recommendation/adaptive_extensions');
const {recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const {recommendedOptions}=require('../../src/domain/routes/route_plans');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const {questRequirements,satisfiesQuests}=require('../../src/recommendation/quest_constraints');

const args={area:'2-2',questCodes:['B169'],fleet:1,automaticFilters:{minLevel:0,excludeUnremodeled:false}};
function fleet(){
  const store=fixture();
  for(const [id,mid,name,type] of [[1,888,'龍鳳改二',7],[2,2,'三隈改二特',16],[3,3,'翔鶴改二甲',18],
    [4,145,'時雨改二',2],[5,5,'稲木改二',1],[6,6,'対馬改',1],[7,7,'北上改二',4],[8,8,'大井改二',4]]){
    store.const.$ships[mid]={...store.const.$ships[id],api_id:mid,api_name:name,api_stype:type,api_yomi:name};
    Object.assign(store.info.ships[id],{api_ship_id:mid,api_lv:type===1?30:90});
  }
  return store;
}
function plans(store,options=args,sizes=[4,5,6]){
  const ctx=context(store,options,1,true);
  const option=recommendedOptions(options.area).find(o=>o.fallback);
  const base={scheme:{fleet:1,ships:[1,2,3,4].map(id=>({id}))},route:{area:options.area}};
  return extensions(ctx,option,[base],new Set(sizes)).map(({rows})=>rows.map(r=>r.id));
}
test('a 2-2 B169 core can take two lower-level escorts without losing its four ships or flagship',()=>{
  const store=fleet(),teams=plans(store);
  assert(teams.some(ids=>ids.includes(7)&&ids.includes(8)));
  assert(teams.every(ids=>ids.slice(0,4).join(',')==='1,2,3,4'));
  const ids=teams.find(ids=>ids.includes(5)&&ids.includes(6));assert(ids);
  const scheme={fleet:1,ships:ids.map(id=>({id,slots:[-1,-1],ex:-1}))};
  assert(satisfiesQuests(store,scheme,questRequirements(args.questCodes)));
  const route=evaluateNormalRoute(store,{area:args.area,scheme});
  assert.equal(require('../../src/domain/routes/route_plans').pathChance(route,['C','E','F','H','K']).probability,1);
});
test('competing fleet sizes cannot exhaust the 24-fit budget before the two-escort route is tried',()=>{
  const roster=[7,16,18,2,3,4,4,18,18,9,9,10,11,11,2,2,2,1,1,20,21,13,13,14].map((stype,i)=>({
    id:i+1,stype,name:'ship'+i,available:true,power:100-i,master:{},ship:{api_ship_id:i+1}
  }));
  const ctx={roster,byId:new Map(roster.map(r=>[r.id,r]))};
  const cores=[[1,2,3,4],[1,2,4,5,6],[1,2,4],[1,4]].map(ids=>({
    scheme:{ships:ids.map(id=>({id}))},route:{area:'2-2'}
  }));
  const option=recommendedOptions('2-2').find(o=>o.fallback);
  const trials=extensions(ctx,option,cores,new Set([1,2,3,4,5,6]));
  assert.equal(trials.length,24);
  assert(trials.some(({base,rows})=>base===cores[0]&&rows.slice(4).map(r=>r.stype).join(',')==='1,1'));
  assert.equal(new Set(trials.map(({base})=>base)).size,4);
});

test('extensions respect allowed sizes, excluded ships and remodel families on other maps',()=>{
  const store=fleet();
  store.const.$ships[8].api_yomi=store.const.$ships[3].api_yomi;
  const options={...args,area:'2-3',excludedShipIds:[7]};
  const teams=plans(store,options,[4,5]);
  assert(teams.length&&teams.every(ids=>ids.length===5&&!ids.includes(7)&&!ids.includes(8)));
  assert.deepEqual(plans(store,options,[4]),[]);
});
test('a high-ranking partial fit cannot hide a full escort pair from the shared pilot',()=>{
  const {extensionChoices}=require('../../src/recommendation/adaptive_extensions');
  const make=(n,path,offset)=>({path,scheme:{ships:Array.from({length:n},(_,i)=>({id:i+offset}))},
    route:{ships:Array.from({length:n},()=>({stype:2}))}});
  const ranked=[make(5,'CEK',0),make(5,'CEFHK',1),make(5,'CEGHK',2),make(6,'CEK',3),make(6,'CEFHK',4)];
  const choices=extensionChoices(ranked,r=>[r.path],()=>true,row=>row.path==='CEFHK');
  assert.deepEqual(choices,[ranked[0],ranked[4],ranked[3]]);
});

test('matched adaptive pilots decide between B169 escorts and a short fleet without moving a pinned hull',async()=>{
  const store=fleet(),before=structuredClone(store);
  for(const preferSmall of [false,true]){
    const sizes=new Set();
    const result=await recommendNormalFleetParallel(store,{...args,fixedShipIds:[1,2,3,4],
      heldSlots:[null,{id:2,pin:true,keep:{}}]},(batch,local)=>{
      if(!batch.kind.startsWith('boss-'))return local();
      return batch.items.map(([i])=>{
        const {report,basis}=batch.inputs[i],ids=report.scheme.ships.map(s=>s.id);
        sizes.add(ids.length);
        const preferred=preferSmall?ids.length===4:ids.includes(5)&&ids.includes(6);
        return {wins:(preferred?61:30)*basis.probability,arrivals:63*basis.probability};
      });
    });
    const row=result.recommendations[0];assert(row,result.reason);
    assert(sizes.has(4)&&sizes.has(6));
    assert.equal(row.scheme.ships[1].id,2);
    assert.equal(row.scheme.ships.length,preferSmall?4:6);
    if(!preferSmall)assert.deepEqual(row.selectedPath,['C','E','F','H','K']);
  }
  assert.deepEqual(store,before);
});
